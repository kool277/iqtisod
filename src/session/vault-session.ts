import { auditHead, type AuditHead } from '../db/audit-chain'
import { readVault, readVaultRaw, stampOf, stripArchivedGrantsOnce, writeVault, type LoadedVault, type VaultRecord } from '../db/storage'
import { KEYS_RECORD_VERSION, RECORD_VERSION, SCHEMA_VERSION } from '../db/versions'
import type { OpenVault, SessionUser } from '../domain/types'
import { AppError, AuthError, ConflictError, ForbiddenError, KeysBlockedError, OlderBackupError, ValidationError, VaultInUseError } from '../domain/errors'
import { keysEnabled } from '../lib/flags'
import { observeClock } from '../lib/device-clock'
import { readIdleMinutes, storeIdleMinutes, watchIdle, type IdleMinutes } from '../lib/idle'
import { advanceAuditMark, readAuditMark, resetAuditMark } from '../lib/audit-mark'
import { LIMITS } from '../lib/limits'
import { clearLockNotice, lockUrl, peekLockNotice, rememberLockNotice } from '../lib/lock-reload'
import { passwordProblem } from '../lib/password-policy'
import { requestPersistenceBriefly } from '../lib/persistence'
import { acquireSessionLock } from '../lib/session-lock'
import { ThrottledError, createThrottle, indexedDbThrottleMirror, type ThrottleScope } from '../lib/throttle'
import { Permission, canUser } from '../rbac'
import { acknowledgeAuditWarning, checkAuditLog, writeAudit, type AuditWarning } from '../services/audit.service'
import type { ParsedBackup } from '../services/backup.service'
import { createVault, sealVault, unlockVault, verifyOwnPassword, type SetupInput } from '../services/auth.service'
import { redeemGrant, type RedeemInput } from '../services/grant.service'
import { pruneExpiredGrants } from '../services/grant-store'
import { noteSignIn } from '../services/user-profile'
import { completeTotpChallenge, openTotpChallenge, type TotpChallenge } from '../services/totp.service'

/** `trust`: a first sign-in to a per-person-keys vault in this browser, waiting for the person to compare the founder key. */
export type Status = 'checking' | 'setup' | 'locked' | 'trust' | 'challenge' | 'ready' | 'error'
export type SaveState = 'saved' | 'saving' | 'dirty' | 'error' | 'conflict'
export type VaultLockReason = 'manual' | 'idle'

export type ReplaceInput = {
  password: string
  confirmName: string
  /** For a backup with per-person keys: the person's password in it, when it was not the one they use now. */
  backupPassword?: string
  /** Restore a backup older than this browser has seen, taking out again the people removed since (design 4.10). */
  acceptOlder?: boolean
}

/** What the screens show about an open per-person-keys vault. */
export type KeysInfo = {
  vaultId: string
  memberId: string
  /** The founder key's fingerprint (32 hex characters), compared out loud between members. */
  fingerprint: string
  founder: boolean
  rosterVersion: number
}

export type LoginOptions = {
  /** An admin opens a copy whose signed member list is older than this browser has seen (design 4.10). */
  acceptRollback?: boolean
}

/** What the screens render. Replaced on every change, so a reference comparison tells whether anything did. */
export type VaultState = {
  status: Status
  bootError: string | null
  user: SessionUser | null
  currency: string
  vaultName: string
  lastBackupAt: string | null
  revision: number
  saveState: SaveState
  weakPassword: boolean
  /** Recovery codes left after one was used at this sign-in; null when none was used. */
  recoveryLeft: number | null
  /** Failed sign-ins for this account in this browser since its last successful one. */
  failuresSeen: number
  /** Sign-ins for this account in this browser where the password was right but the sign-in check was not passed. */
  checkFailuresSeen: number
  storageNearLimit: boolean
  idleMinutes: IdleMinutes
  /** Why the vault last locked in this tab; null until it has been locked, and again once it is open. */
  lockReason: VaultLockReason | null
  /** For people who can read the audit log: a broken chain, or a log shorter than or different from what this browser saw. */
  auditWarning: AuditWarning | null
  /** Set for a per-person-keys vault (record 3). */
  keysInfo: KeysInfo | null
  /** The founder fingerprint to compare while `status` is `trust`. */
  trustFingerprint: string | null
  /** Shown once after a vault is created, upgraded, or joined in this browser: the founder fingerprint to write down. */
  fingerprintNotice: string | null
  /** An admin of a 1.x vault in a build with per-person keys: the upgrade is offered until they upgrade or postpone it. */
  upgradeOffered: boolean
}

export type VaultActions = {
  confirmTrust: () => Promise<void>
  cancelTrust: () => void
  dismissFingerprintNotice: () => void
  upgradeKeys: (password: string) => Promise<void>
  postponeUpgrade: () => void
  setup: (input: SetupInput) => Promise<void>
  login: (email: string, password: string, options?: LoginOptions) => Promise<void>
  verifySignInCheck: (code: string) => Promise<{ usedRecovery: boolean; recoveryLeft: number }>
  cancelSignInCheck: () => void
  redeem: (input: RedeemInput) => Promise<void>
  guardWait: (scope: ThrottleScope, email: string) => number
  lock: (reason?: VaultLockReason) => Promise<void>
  importBackup: (backup: ParsedBackup) => Promise<void>
  replaceWithBackup: (backup: ParsedBackup, input: ReplaceInput) => Promise<void>
  exportBackup: () => Promise<VaultRecord>
  clearWeakPassword: () => void
  clearRecoveryNotice: () => void
  clearFailuresSeen: () => void
  dismissAuditWarning: () => void
  /** Accepts a shortened or changed log as it is now, writing that into the log. */
  acceptAuditLog: () => Promise<void>
  setIdleMinutes: (minutes: IdleMinutes) => void
  run: <T>(fn: (vault: OpenVault) => Promise<T> | T, options?: { dirty?: boolean }) => Promise<T>
  query: <T>(fn: (vault: OpenVault) => T) => T
}

export type VaultApi = VaultState & VaultActions

type Unlocked = {
  vault: OpenVault
  loaded: LoadedVault
  release: () => void
  /** The sign-in went through the sign-in check. */
  checked: boolean
  weak: boolean
}

type PendingCheck = Unlocked & { challenge: TotpChallenge; timer: number }

type PendingTrust = Unlocked & { challenge: TotpChallenge | null; timer: number }

const SIGN_IN_CHECK_MS = 5 * 60_000

function snapshotUser(user: SessionUser): SessionUser {
  return { ...user, permissions: [...user.permissions] }
}

function bootErrorCode(error: unknown): string {
  if (error instanceof AppError) return error.code
  return error instanceof Error ? error.message : 'sqlite'
}

function keysInfoOf(vault: OpenVault): KeysInfo | null {
  const keys = vault.keys
  if (!keys) return null
  return { vaultId: keys.vaultId, memberId: keys.memberId, fingerprint: keys.founder.fingerprint, founder: keys.founder.memberId === keys.memberId, rosterVersion: keys.roster.version }
}

function offersUpgrade(vault: OpenVault): boolean {
  return keysEnabled() && !vault.keys && vault.user.roleName === 'Admin' && canUser(vault.user, Permission.MANAGE_USERS)
}

/** Refusals that happen before the founder upgrade changes anything, so the open session is still the 1.x one. */
function upgradeRefusedEarly(error: unknown): boolean {
  return error instanceof AuthError || error instanceof ForbiddenError || (error instanceof ValidationError && ['V2_UNSUPPORTED_BROWSER', 'ALREADY_UPGRADED', 'SCHEMA_UNKNOWN', 'KDF_MEMORY'].includes(error.code))
}

/** The session helpers of a per-person-keys vault, loaded only for such a vault. */
function keysSession(): Promise<typeof import('../services/v2/session')> {
  return import('../services/v2/session')
}

/** The audit checkpoint of a per-person-keys vault, loaded only for such a vault. */
function auditSeen(): Promise<typeof import('../services/v2/audit-seen')> {
  return import('../services/v2/audit-seen')
}

/** Keeps the checkpoint at `seq`; the entries up to it no longer change, so it may run after the save returned. */
function keepCheckpoint(vault: OpenVault, seq: number, options: { reset?: boolean } = {}): void {
  const keys = vault.keys
  if (!keys) return
  void auditSeen()
    .then(({ keepAuditSeen }) => keepAuditSeen(vault.db, keys.vaultId, seq, options))
    .catch(() => undefined)
}

function isCodeFailure(error: unknown): boolean {
  return error instanceof AppError && (error.code === 'INVITE_INVALID' || error.code === 'INVITE_CODE')
}

/** Reads the record, records the clock, and removes codes whose plain-text expiry has passed before anything uses them. */
async function readFreshVault(): Promise<LoadedVault | null> {
  const loaded = await readVault()
  if (!loaded) return null
  const now = Math.max(Date.now(), observeClock())
  const pruned = pruneExpiredGrants(loaded.record, now)
  if (!pruned) return loaded
  try {
    await writeVault(pruned, { expectedStamp: stampOf(loaded.raw) })
  } catch {
    return loaded
  }
  return (await readVault()) ?? loaded
}

export type VaultSession = VaultActions & {
  getState: () => VaultState
  /** Calls `listener` after every change; returns the function that stops it. */
  subscribe: (listener: () => void) => () => void
  /** Looks for a stored vault and starts the autosave, idle and visibility watchers. Returns the function that stops them. */
  start: () => () => void
}

/**
 * The unlocked vault and everything that happens to it, free of any UI framework: the React app reads it through
 * `VaultContext`, the Angular app (`mobile/`) through a signal. The `OpenVault` stays inside this closure and never
 * becomes part of the state.
 */
export function createVaultSession(): VaultSession {
  const throttle = createThrottle({ mirror: indexedDbThrottleMirror() })
  const live = {
    vault: null as OpenVault | null,
    dirty: false,
    conflict: false,
    stamp: null as string | null,
    archive: null as unknown,
    release: null as (() => void) | null,
    chain: Promise.resolve(),
    debounce: null as number | null,
    pending: null as PendingCheck | null,
    trust: null as PendingTrust | null,
    // While a log warning is open, this browser's mark stays where it was; an accepted warning moves it back to the log.
    auditHeld: false,
    auditReset: null as AuditWarning['kind'] | null,
    // The signature check of a per-person-keys vault: until it passed, a save does not move this browser's checkpoint,
    // and an accepted warning moves it only over entries that were checked (`warned`: problems were shown).
    signatures: 'idle' as 'idle' | 'checking' | 'ok' | 'warned' | 'failed',
    // Signature problems found while another warning was showing, shown once that one is accepted.
    signatureWarning: null as AuditWarning | null,
    capacity: null as (() => void) | null,
    vaultBytes: 0,
    warnBytes: LIMITS.databaseWarnBytes as number,
  }
  let state: VaultState = {
    status: 'checking',
    bootError: null,
    user: null,
    currency: 'USD',
    vaultName: 'Jaybi',
    lastBackupAt: null,
    revision: 0,
    saveState: 'saved',
    weakPassword: false,
    recoveryLeft: null,
    failuresSeen: 0,
    checkFailuresSeen: 0,
    storageNearLimit: false,
    idleMinutes: readIdleMinutes(),
    lockReason: peekLockNotice(),
    auditWarning: null,
    keysInfo: null,
    trustFingerprint: null,
    fingerprintNotice: null,
    upgradeOffered: false,
  }
  const listeners = new Set<() => void>()
  let started = false
  let stopReady: (() => void) | null = null

  const put = <Key extends keyof VaultState>(key: Key, value: VaultState[Key]) => {
    if (Object.is(state[key], value)) return
    state = { ...state, [key]: value }
    if (key === 'status' || key === 'idleMinutes') watchReady()
    for (const listener of [...listeners]) listener()
  }

  const putSize = (bytes: number, warnAt: number) => {
    live.vaultBytes = bytes
    live.warnBytes = warnAt
    put('storageNearLimit', bytes >= warnAt)
  }

  const observeAuditLog = (vault: OpenVault, recorded: AuditHead | undefined) => {
    const reader = canUser(vault.user, Permission.READ_AUDIT)
    const warning = checkAuditLog(vault.db, { device: readAuditMark(), record: recorded }, reader)
    live.auditHeld = warning !== null
    live.auditReset = null
    live.signatureWarning = null
    put('auditWarning', reader ? warning : null)
    if (!warning) advanceAuditMark(auditHead(vault.db))
  }

  const markSaved = (head: AuditHead | undefined) => {
    if (!head) return
    const vault = live.vault
    const accepted = live.auditReset
    if (accepted) {
      resetAuditMark(head)
      live.auditReset = null
      live.auditHeld = false
      if (vault?.keys && (live.signatures === 'ok' || (live.signatures === 'warned' && accepted === 'SIGNATURES'))) {
        live.signatures = 'ok'
        keepCheckpoint(vault, head.seq, { reset: true })
      }
      return
    }
    if (!live.auditHeld) advanceAuditMark(head)
    // Everything up to a saved head was checked since sign-in or signed by this session.
    if (vault?.keys && live.signatures === 'ok') keepCheckpoint(vault, head.seq)
  }

  /** A log this session wrote from its first entry, or signed from its bridge on: this browser's checkpoint starts at it. */
  const trustOwnLog = (vault: OpenVault, head: AuditHead | undefined) => {
    if (!vault.keys || !head || !canUser(vault.user, Permission.READ_AUDIT)) return
    live.signatures = 'ok'
    keepCheckpoint(vault, head.seq, { reset: true })
  }

  /**
   * For people who can read the audit log of a vault with per-person keys: checks the signatures of the entries since
   * this browser's last check, once the session is open. It warns and blocks nothing (design 3.8 step 6).
   */
  const checkSignatures = (vault: OpenVault) => {
    live.signatures = 'idle'
    const keys = vault.keys
    if (!keys || !canUser(vault.user, Permission.READ_AUDIT)) return
    live.signatures = 'checking'
    void import('../services/v2/audit-check')
      .then(({ checkVaultAudit }) => checkVaultAudit(vault as OpenVault & { keys: typeof keys }))
      .then((report) => {
        if (live.vault !== vault) return
        if (report && report.problems.size === 0) {
          live.signatures = 'ok'
          keepCheckpoint(vault, report.checkpoint.seq)
          return
        }
        if (!report) {
          live.signatures = 'failed'
          return
        }
        live.signatures = 'warned'
        let firstSeq = Number.MAX_SAFE_INTEGER
        for (const seq of report.problems.keys()) if (seq < firstSeq) firstSeq = seq
        const warning: AuditWarning = { kind: 'SIGNATURES', count: report.problems.size, firstSeq }
        if (state.auditWarning === null) put('auditWarning', warning)
        else live.signatureWarning = warning
      })
      .catch(() => {
        if (live.vault === vault) live.signatures = 'failed'
      })
  }

  const syncState = (vault: OpenVault) => {
    put('user', snapshotUser(vault.user))
    put('currency', vault.currency)
    put('vaultName', vault.vaultName)
    put('lastBackupAt', vault.lastBackupAt)
    put('keysInfo', keysInfoOf(vault))
  }

  const releaseSession = () => {
    live.release?.()
    live.release = null
  }

  const publish = (vault: OpenVault, stamp: string | null) => {
    live.vault = vault
    live.dirty = false
    live.conflict = false
    live.stamp = stamp
    syncState(vault)
    putSize(vault.db.sizeBytes(), live.warnBytes)
    put('saveState', 'saved')
    put('lockReason', null)
    put('status', 'ready')
    put('upgradeOffered', false)
    // Offered only where it can work: a browser without the suite could only fail at the last step.
    if (offersUpgrade(vault)) {
      void import('../crypto/suite')
        .then(({ suiteSupported }) => suiteSupported())
        .then((supported) => {
          if (supported && live.vault === vault) put('upgradeOffered', true)
        })
    }
    void requestPersistenceBriefly()
      .then(() => import('../lib/capacity'))
      .then(async ({ growthBudget, measureCapacity, onCapacity, setChunkedVault }) => {
        // A per-person-keys vault is stored in chunks, so Chromium's single-value limit does not cap it.
        setChunkedVault(vault.keys !== undefined)
        // Every measurement moves the receipt limit (finance.service reads the latest), so the warning follows it.
        live.capacity ??= onCapacity((capacity) => putSize(live.vaultBytes, growthBudget(capacity).warnBytes))
        await measureCapacity()
      })
      .catch(() => undefined)
  }

  const persistNow = async () => {
    const vault = live.vault
    if (!vault || !live.dirty || live.conflict) return
    live.dirty = false
    put('saveState', 'saving')
    try {
      const record = await sealVault(vault)
      const archive = live.archive
      const session = vault.keys ? await keysSession() : null
      await writeVault(record, {
        expectedStamp: live.stamp,
        archive: archive === null ? undefined : { reason: 'upgrade', raw: archive },
        rotation: session?.rotationOf(vault, record),
      })
      session?.commitSealed(vault, record)
      live.archive = null
      live.stamp = record.updatedAt
      markSaved(record.audit)
      putSize(vault.db.sizeBytes(), live.warnBytes)
      put('saveState', live.dirty ? 'dirty' : 'saved')
    } catch (error) {
      live.dirty = true
      if (error instanceof ConflictError) {
        live.conflict = true
        put('saveState', 'conflict')
      } else {
        put('saveState', 'error')
      }
    }
  }

  const enqueuePersist = () => {
    live.chain = live.chain.then(() => persistNow()).catch(() => undefined)
    return live.chain
  }

  /** Runs `task` in the save queue, so no autosave runs while it seals or writes. Its result or error is returned. */
  const inChain = <T>(task: () => Promise<T>): Promise<T> => {
    const result = live.chain.then(task)
    live.chain = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  const markDirty = () => {
    live.dirty = true
    if (!live.conflict) put('saveState', 'dirty')
    put('revision', state.revision + 1)
    if (live.debounce != null) window.clearTimeout(live.debounce)
    live.debounce = window.setTimeout(() => {
      void enqueuePersist()
    }, 800)
  }

  const run = async <T>(fn: (vault: OpenVault) => Promise<T> | T, options?: { dirty?: boolean }): Promise<T> => {
    const vault = live.vault
    if (!vault) throw new Error('LOCKED')
    const result = await fn(vault)
    syncState(vault)
    if (options?.dirty) markDirty()
    return result
  }

  const query = <T>(fn: (vault: OpenVault) => T): T => {
    const vault = live.vault
    if (!vault) throw new Error('LOCKED')
    return fn(vault)
  }

  const guardWait = (scope: ThrottleScope, email: string) => throttle.wait(scope, email)

  const setup = async (input: SetupInput) => {
    const release = await acquireSessionLock()
    if (!release) throw new VaultInUseError()
    try {
      const created = keysEnabled() ? await (await import('../services/v2/vault')).createKeysVault(input) : await createVault(input)
      try {
        await writeVault(created.record, { expectedStamp: null })
      } catch (error) {
        created.vault.db.close()
        throw error
      }
      if (created.vault.keys) {
        const session = await keysSession()
        session.commitSealed(created.vault, created.record)
        session.confirmKeysSession(created.vault)
      }
      if (created.vault.keys) put('fingerprintNotice', created.vault.keys.founder.fingerprint)
      resetAuditMark(created.record.audit ?? null)
      live.release = release
      publish(created.vault, created.record.updatedAt)
      trustOwnLog(created.vault, created.record.audit)
    } catch (error) {
      release()
      throw error
    }
  }

  /** Counters are cleared only here, once the whole sign-in has succeeded, so a correct password alone hides nothing. */
  const finishLogin = async ({ vault, loaded, release, checked, weak }: Unlocked) => {
    const email = vault.user.email
    const login = throttle.peek('login', email)
    const totp = throttle.peek('totp', email)
    // This sign-in's own pending check was counted when it opened.
    const checkFailures = Math.max(0, throttle.peek('check', email).failures - (checked ? 1 : 0))
    const failures = login.failures + totp.failures
    const since = [login.since, totp.since].filter((value): value is string => value !== null).sort()[0] ?? null
    if (failures > 0 || checkFailures > 0) {
      writeAudit(vault.db, vault.user.id, 'SIGNIN_FAILURES_SEEN', 'user', vault.user.id, { failures, since, signInCheckFailures: checkFailures })
      vault.needsSave = true
    }
    if (noteSignIn(vault.db, vault.user.id)) vault.needsSave = true
    // Only now, with everything passed: pin the founder on a first sign-in and raise this browser's roster mark.
    if (vault.keys) (await keysSession()).confirmKeysSession(vault)
    observeAuditLog(vault, loaded.record.audit)
    live.release = release
    publish(vault, stampOf(loaded.raw))
    checkSignatures(vault)
    put('weakPassword', weak)
    put('failuresSeen', failures)
    put('checkFailuresSeen', checkFailures)
    if (vault.needsSave) {
      const upgraded = loaded.sourceVersion < RECORD_VERSION || loaded.record.schemaVersion < SCHEMA_VERSION
      live.archive = upgraded ? loaded.raw : null
      vault.needsSave = false
      live.dirty = true
      put('saveState', 'dirty')
      await enqueuePersist()
    }
    for (const scope of ['login', 'totp', 'check'] as const) throttle.succeed(scope, email)
  }

  const cancelSignInCheck = () => {
    const pending = live.pending
    if (!pending) return
    live.pending = null
    window.clearTimeout(pending.timer)
    pending.vault.db.close()
    pending.release()
    put('status', 'locked')
  }

  const cancelTrust = () => {
    const pending = live.trust
    if (!pending) return
    live.trust = null
    window.clearTimeout(pending.timer)
    pending.vault.db.close()
    pending.release()
    put('trustFingerprint', null)
    put('status', 'locked')
  }

  /** The sign-in after the password (and, on a first sign-in to a per-person-keys vault, the founder comparison). */
  const continueSignIn = async (unlocked: Unlocked, challenge: TotpChallenge | null) => {
    if (challenge) {
      // Counted now and cleared only by a full sign-in, so cancelling, timing out or closing the tab all leave a trace.
      throttle.note('check', unlocked.vault.user.email)
      const timer = window.setTimeout(() => cancelSignInCheck(), SIGN_IN_CHECK_MS)
      live.pending = { ...unlocked, challenge, timer }
      put('status', 'challenge')
      return
    }
    await finishLogin(unlocked)
  }

  const login = async (email: string, password: string, options: LoginOptions = {}) => {
    await throttle.ready
    const wait = throttle.wait('login', email)
    if (wait > 0) throw new ThrottledError(wait)
    const loaded = await readFreshVault()
    if (!loaded) {
      put('status', 'setup')
      throw new AuthError()
    }
    const release = await acquireSessionLock()
    if (!release) throw new VaultInUseError()
    let vault: OpenVault
    const acceptRollback = options.acceptRollback === true && loaded.record.version === KEYS_RECORD_VERSION
    try {
      vault =
        acceptRollback && loaded.record.version === KEYS_RECORD_VERSION
          ? await (await import('../services/v2/vault')).unlockKeysVault(loaded.record, email, password, { acceptRollback: true })
          : await unlockVault(loaded.record, email, password)
    } catch (error) {
      release()
      if (error instanceof AuthError) {
        const next = throttle.fail('login', email)
        if (next > 0) throw new ThrottledError(next)
      }
      throw error
    }
    try {
      const weak = (await passwordProblem(password, { email: vault.user.email, vaultName: vault.vaultName })) !== null
      const challenge = await openTotpChallenge(vault, password)
      const unlocked: Unlocked = { vault, loaded, release, checked: challenge !== null, weak }
      if (vault.keys?.firstSeen) {
        // First sign-in to this household in this browser: compare the founder key before anything else (TOFU).
        const timer = window.setTimeout(() => cancelTrust(), SIGN_IN_CHECK_MS)
        live.trust = { ...unlocked, challenge, timer }
        put('trustFingerprint', vault.keys.founder.fingerprint)
        put('status', 'trust')
        return
      }
      await continueSignIn(unlocked, challenge)
    } catch (error) {
      if (live.release !== release && live.pending?.vault !== vault && live.trust?.vault !== vault) {
        vault.db.close()
        release()
      }
      throw error
    }
  }

  const confirmTrust = async () => {
    const pending = live.trust
    if (!pending) throw new AuthError()
    live.trust = null
    window.clearTimeout(pending.timer)
    put('trustFingerprint', null)
    try {
      await continueSignIn(pending, pending.challenge)
    } catch (error) {
      if (live.release !== pending.release && live.pending?.vault !== pending.vault) {
        pending.vault.db.close()
        pending.release()
        put('status', 'locked')
      }
      throw error
    }
  }

  const verifySignInCheck = async (code: string) => {
    const pending = live.pending
    if (!pending) throw new AuthError()
    const email = pending.vault.user.email
    const wait = throttle.wait('totp', email)
    if (wait > 0) throw new ThrottledError(wait)
    let result: { usedRecovery: boolean; recoveryLeft: number }
    try {
      result = await completeTotpChallenge(pending.vault, pending.challenge, code)
    } catch (error) {
      if (error instanceof ValidationError && error.code === 'TOTP_INVALID') {
        const next = throttle.fail('totp', email)
        if (next > 0) throw new ThrottledError(next)
      }
      throw error
    }
    live.pending = null
    window.clearTimeout(pending.timer)
    pending.vault.needsSave = true
    await finishLogin(pending)
    put('recoveryLeft', result.usedRecovery ? result.recoveryLeft : null)
    return result
  }

  const redeem = async (input: RedeemInput) => {
    await throttle.ready
    const wait = throttle.wait('code', input.email)
    if (wait > 0) throw new ThrottledError(wait)
    // Not pruned first: an expired code should say so. It is pruned right after, and at every load.
    const loaded = await readVault()
    if (!loaded) throw new ValidationError('NO_VAULT')
    const release = await acquireSessionLock()
    if (!release) throw new VaultInUseError()
    let vault: OpenVault
    try {
      vault = await redeemGrant(loaded.record, input)
    } catch (error) {
      release()
      if (error instanceof AppError && error.code === 'INVITE_EXPIRED') await readFreshVault().catch(() => null)
      if (isCodeFailure(error)) {
        const next = throttle.fail('code', input.email)
        if (next > 0) throw new ThrottledError(next)
      }
      throw error
    }
    try {
      // Save before publishing so the used code is gone from storage before anything else happens.
      observeAuditLog(vault, loaded.record.audit)
      noteSignIn(vault.db, vault.user.id)
      const record = await sealVault(vault)
      await writeVault(record, { expectedStamp: stampOf(loaded.raw) })
      const session = vault.keys ? await keysSession() : null
      session?.commitSealed(vault, record)
      // The code has been used up and saved, so there is nothing to cancel: the founder key is shown to compare.
      if (vault.keys?.firstSeen) put('fingerprintNotice', vault.keys.founder.fingerprint)
      session?.confirmKeysSession(vault)
      markSaved(record.audit)
      vault.needsSave = false
      throttle.succeed('code', input.email)
      live.release = release
      publish(vault, record.updatedAt)
      checkSignatures(vault)
      put('weakPassword', false)
    } catch (error) {
      vault.db.close()
      release()
      throw error
    }
  }

  const lock = async (reason: VaultLockReason = 'manual') => {
    cancelSignInCheck()
    cancelTrust()
    if (live.dirty) enqueuePersist()
    await live.chain
    const vault = live.vault
    live.vault = null
    vault?.db.close()
    live.dirty = false
    live.archive = null
    live.signatures = 'idle'
    releaseSession()
    put('user', null)
    put('weakPassword', false)
    put('recoveryLeft', null)
    put('failuresSeen', 0)
    put('checkFailuresSeen', 0)
    if (vault) {
      // A reload drops the JavaScript heap and the SQLite WASM memory, so no decrypted data outlives the session.
      rememberLockNotice(reason)
      put('status', 'checking')
      window.history.replaceState(null, '', lockUrl(window.location, reason))
      window.location.reload()
      return
    }
    put('lockReason', null)
    put('status', 'locked')
  }

  const closeAfterReplace = () => {
    const current = live.vault
    live.vault = null
    current?.db.close()
    live.dirty = false
    live.conflict = false
    live.archive = null
    releaseSession()
    put('user', null)
    put('weakPassword', false)
    put('recoveryLeft', null)
    put('failuresSeen', 0)
    put('checkFailuresSeen', 0)
    put('saveState', 'saved')
    put('lockReason', null)
    put('auditWarning', null)
    // A different log now lives here; the next sign-in starts from the head its record carries.
    resetAuditMark(null)
    live.auditHeld = false
    live.signatures = 'idle'
    live.signatureWarning = null
    put('status', 'locked')
  }

  /** First-run import only: an existing vault is replaced through {@link replaceWithBackup}. */
  const importBackup = async (backup: ParsedBackup) => {
    if ((await readVaultRaw()) !== undefined) throw new ValidationError('VAULT_EXISTS')
    await writeVault(backup.record, { expectedStamp: null })
    if (backup.record.version === KEYS_RECORD_VERSION) (await auditSeen()).forgetAuditSeen(backup.record.keys.vaultId)
    closeAfterReplace()
  }

  const replaceWithBackup = async (backup: ParsedBackup, input: ReplaceInput) => {
    const vault = live.vault
    if (!vault) throw new Error('LOCKED')
    if (!canUser(vault.user, Permission.IMPORT_VAULT)) throw new ForbiddenError()
    if (input.confirmName.trim().toLocaleLowerCase() !== vault.vaultName.trim().toLocaleLowerCase()) throw new ValidationError('CONFIRM_NAME')
    await verifyOwnPassword(vault, input.password)
    if (live.dirty) enqueuePersist()
    await live.chain
    if (live.conflict) throw new ConflictError()
    let replacement: VaultRecord = backup.record
    let adopt: (() => void) | null = null
    if (backup.record.version === KEYS_RECORD_VERSION) {
      // It must come from the household this browser knows, if it knows one by that id: there is no override, since
      // a vault id is random and the same id with another founder is a forgery or damage.
      const pinned = (await keysSession()).pinnedFounder(backup.record.keys.vaultId)
      if (pinned !== null && pinned !== backup.record.keys.founder.sigPub) throw new KeysBlockedError('KEYS_FOUNDER_MISMATCH')
      // Every check of a sign-in, as the person restoring it (design 4.9).
      const restore = await import('../services/v2/restore')
      const check = await restore.checkKeysBackup(backup.record, vault.user.email, input.backupPassword || input.password)
      try {
        if (check.older) {
          if (!input.acceptOlder) throw new OlderBackupError(check.older)
          // An older copy goes in only as its admin chose: with everyone whose access ended since taken out again,
          // sealed anew.
          restore.takeOutAgain(check.vault, check.older.removals ?? [])
          const sealed = (await sealVault(check.vault)) as Extract<VaultRecord, { version: typeof KEYS_RECORD_VERSION }>
          adopt = restore.adoptionOf(check.vault, sealed)
          replacement = sealed
        }
      } finally {
        // Closed before the open vault is sealed for its archive, so two decrypted vaults are not held at once longer
        // than the checks need.
        check.vault.db.close()
      }
    } else if (vault.keys && !input.acceptOlder) {
      // A 1.x backup over a vault with per-person keys brings back every password it holds, removed people's too.
      throw new OlderBackupError({ seen: vault.keys.roster.version, version: 0, removals: null, legacy: true })
    }
    await inChain(async () => {
      writeAudit(vault.db, vault.user.id, 'VAULT_REPLACED_BY_IMPORT', 'vault', 'primary', {
        backupAppVersion: backup.appVersion,
        backupSchemaVersion: backup.record.schemaVersion,
        backupExportedAt: backup.exportedAt,
        people: replacement.version === KEYS_RECORD_VERSION ? Object.keys(replacement.keys.identities).length : replacement.wraps.length,
      })
      const sealed = await sealVault(vault)
      await writeVault(replacement, {
        expectedStamp: live.stamp,
        archive: { reason: 'import', record: sealed },
      })
    })
    adopt?.()
    // The next sign-in checks every signature of the log that now lives here.
    if (vault.keys || replacement.version === KEYS_RECORD_VERSION) {
      const { forgetAuditSeen } = await auditSeen()
      if (vault.keys) forgetAuditSeen(vault.keys.vaultId)
      if (replacement.version === KEYS_RECORD_VERSION) forgetAuditSeen(replacement.keys.vaultId)
    }
    closeAfterReplace()
  }

  const exportBackup = async () => {
    const vault = live.vault
    if (!vault) throw new Error('LOCKED')
    if (live.dirty) enqueuePersist()
    await live.chain
    if (live.conflict) throw new ConflictError()
    // The save failed (the browser refused to store the vault, or ran out of room): the stored copy is behind, so the
    // backup is sealed from the open vault, the only place the latest changes are. In the queue, so no autosave
    // changes the session while it seals.
    if (live.dirty) return inChain(() => sealVault(vault, { full: true }))
    const loaded = await readVault()
    if (!loaded) throw new Error('MISSING')
    return loaded.record
  }

  const upgradeKeys = async (password: string) => {
    const vault = live.vault
    if (!vault) throw new Error('LOCKED')
    if (vault.keys) throw new ValidationError('ALREADY_UPGRADED')
    // Nothing of this session may be saved after the database in memory was upgraded unless the 1.x record is
    // archived in the same write: a failure from then on drops the session, which the reload after the lock clears.
    let discarded = false
    const discard = () => {
      discarded = true
      live.conflict = true
      live.dirty = false
    }
    let upgraded: Awaited<ReturnType<typeof import('../services/v2/upgrade').upgradeToKeys>>
    try {
      upgraded = await inChain(async () => {
        if (live.dirty) await persistNow()
        if (live.conflict || live.dirty) throw new ConflictError()
        // The 1.x record as stored is kept as the rollback path; it must be the one this session last saved.
        const raw = await readVaultRaw()
        if (raw === undefined || stampOf(raw) !== live.stamp) throw new ConflictError()
        const { upgradeToKeys } = await import('../services/v2/upgrade')
        let result: Awaited<ReturnType<typeof upgradeToKeys>>
        try {
          result = await upgradeToKeys(vault, password)
        } catch (error) {
          if (!upgradeRefusedEarly(error)) discard()
          throw error
        }
        try {
          await writeVault(result.record, { expectedStamp: live.stamp, archive: { reason: 'upgrade', raw } })
        } catch (error) {
          discard()
          throw error
        }
        return result
      })
    } catch (error) {
      if (discarded) void lock()
      throw error
    }
    const session = await keysSession()
    session.commitSealed(vault, upgraded.record)
    session.confirmKeysSession(vault)
    live.stamp = upgraded.record.updatedAt
    markSaved(upgraded.record.audit)
    trustOwnLog(vault, upgraded.record.audit)
    syncState(vault)
    put('upgradeOffered', false)
    put('fingerprintNotice', upgraded.vault.keys.founder.fingerprint)
    put('revision', state.revision + 1)
    void import('../lib/capacity').then(({ setChunkedVault, measureCapacity }) => {
      setChunkedVault(true)
      return measureCapacity()
    })
  }

  const postponeUpgrade = () => put('upgradeOffered', false)
  const dismissFingerprintNotice = () => put('fingerprintNotice', null)

  const clearWeakPassword = () => put('weakPassword', false)
  const clearRecoveryNotice = () => put('recoveryLeft', null)
  // Signature problems found while another warning showed come next.
  const dismissAuditWarning = () => {
    const next = state.auditWarning?.kind === 'SIGNATURES' ? null : live.signatureWarning
    live.signatureWarning = null
    put('auditWarning', next)
  }

  const acceptAuditLog = async () => {
    const warning = state.auditWarning
    if (!warning || warning.kind === 'BROKEN') return
    await run((vault) => acknowledgeAuditWarning(vault, warning), { dirty: true })
    live.auditReset = warning.kind
    // Signature problems found meanwhile come next; accepting them is a choice of its own.
    const next = warning.kind === 'SIGNATURES' ? null : live.signatureWarning
    live.signatureWarning = null
    put('auditWarning', next)
  }

  const clearFailuresSeen = () => {
    put('failuresSeen', 0)
    put('checkFailuresSeen', 0)
  }

  const setIdleMinutes = (minutes: IdleMinutes) => {
    storeIdleMinutes(minutes)
    put('idleMinutes', minutes)
  }

  /** While the vault is open: a save every few seconds and on leaving, and the idle lock. */
  const watchReady = () => {
    stopReady?.()
    stopReady = null
    if (!started || state.status !== 'ready') return
    const flush = () => {
      if (live.dirty) void enqueuePersist()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    const interval = window.setInterval(flush, 5000)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    const stopIdle = watchIdle({ idleMs: state.idleMinutes * 60_000, onIdle: () => void lock('idle') })
    stopReady = () => {
      window.clearInterval(interval)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
      stopIdle()
    }
  }

  const start = () => {
    let cancelled = false
    started = true
    clearLockNotice()
    watchReady()
    void (async () => {
      try {
        const existing = await readFreshVault()
        if (cancelled) return
        put('status', existing ? 'locked' : 'setup')
      } catch (error) {
        if (cancelled) return
        put('bootError', bootErrorCode(error))
        put('status', 'error')
      }
    })()
    void stripArchivedGrantsOnce().catch(() => undefined)
    const onVisible = () => {
      if (document.visibilityState === 'visible') observeClock()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      started = false
      watchReady()
      document.removeEventListener('visibilitychange', onVisible)
      if (live.debounce != null) window.clearTimeout(live.debounce)
      live.capacity?.()
      live.capacity = null
    }
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    start,
    confirmTrust,
    cancelTrust,
    dismissFingerprintNotice,
    upgradeKeys,
    postponeUpgrade,
    setup,
    login,
    verifySignInCheck,
    cancelSignInCheck,
    redeem,
    guardWait,
    lock,
    importBackup,
    replaceWithBackup,
    exportBackup,
    clearWeakPassword,
    clearRecoveryNotice,
    clearFailuresSeen,
    dismissAuditWarning,
    acceptAuditLog,
    setIdleMinutes,
    run,
    query,
  }
}
