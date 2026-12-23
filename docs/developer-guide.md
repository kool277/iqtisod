# Developer guide

This guide explains how Jaybi is built and how to continue it safely. Read the [README](../README.md) first for the product overview.

## Setup

- Node.js 22.12+ (`.nvmrc` pins the major version CI uses). npm comes with it.
- `npm ci --ignore-scripts` installs exactly what `package-lock.json` pins, as CI does (use `npm install` only to change dependencies).
- `npm run dev` starts Vite on port 5173 with the cross-origin isolation headers.
- `npm run typecheck` runs `tsc --noEmit`. `npm test` runs unit tests in Node (no browser needed).
- `npx playwright install chromium` once, then `npm run test:e2e` (against the dev server) or `npm run test:e2e:preview` (builds, then tests the production bundle on port 4173 with the Content Security Policy active, as CI does).
- `npm run build` runs `tsc --noEmit` and then `vite build` into `dist/`. `npm run preview` serves `dist/`.
- `npm run decrypt -- <file.moliya> --list` runs the standalone recovery tool.

## Architecture

Everything runs in the browser. There is no backend.

```mermaid
flowchart TD
  ui[ReactComponents] -->|"query(fn)"| ctx[VaultContext]
  ui -->|"run(fn, dirty)"| ctx
  ctx --> services[Services]
  services --> rbac[canUser]
  services --> sql[SqlDatabase]
  ctx -->|debounced save| seal[sealVault]
  seal --> crypto[CryptoService]
  seal --> idb[IndexedDB]
```

### Encryption

Implemented in `src/crypto/crypto.service.ts`, orchestrated in `src/services/auth.service.ts`. The byte-level format is specified in [data-format.md](data-format.md).

Since 2.0 a vault set up with per-person keys (record 3, and a 1.x vault once an admin upgrades it) follows [the 2.0 design](design/v2.0-key-redesign.md) instead: each person's password goes through Argon2id (`src/crypto/kdf.ts`, `argon2*.ts`, in a Worker) to seal their X25519 and Ed25519 identity (`identity.ts`); the DEK is ECIES-wrapped to each person (`ecies.ts`); an admin signs the roster, chained from the founder's key (`roster.ts`, `sign.ts`, `canonical.ts`); and the body is stored in sealed chunks (`src/db/chunks.ts`). The services are in `src/services/v2/`, reached from the 1.x services through dynamic imports. The rest of this section describes the 1.x track, which every vault created before 2.0 keeps until it is upgraded.

- **DEK (vault key)**: `generateDek()` creates a random, extractable AES-GCM-256 key. It exists only in memory while unlocked.
- **Vault KEK (key-encryption key)**: `deriveKeyAndVerifier(password, salt, kdf)` runs PBKDF2 (`derivePbkdf2Bits`) with the wrap's own parameters and imports the 256 bits as a non-extractable AES-GCM key that wraps the DEK. New wraps use `CURRENT_KDF` (PBKDF2-SHA-256, 600,000 iterations, the OWASP 2023+ figure). `isKdfParams` accepts any hash in `KDF_HASHES` and iterations within `KDF_ITERATION_BOUNDS`, so every parameter set ever written still opens. The raw bits are zero-filled after use. Do not call this the "personal key": that name belongs to the private safes key below.
- **Verifier**: `verifierFromBits(raw)` returns `hex(HKDF-SHA-256(raw, salt = empty, info = VERIFIER_INFO))` with `VERIFIER_INFO = 'moliya/verifier/v1'`, and that is what `users.password_hash` stores. It is not key material: nothing derives or unwraps anything from it, and login does **not** compare it; login succeeds only if unwrapping and GCM decryption succeed. Up to 1.1.0 the column held the raw PBKDF2 hex, which *was* the vault KEK. Migration 3 blanks it, and whenever the stored value differs from the HKDF form `unlockVault` re-wraps the DEK under a fresh salt and stores the new verifier, so a leaked pre-1.2.0 value stops matching any live wrap. `verifyOwnPassword(vault, password)` checks a password by unwrapping the person's own vault wrap.
- **Re-wrap on login**: when `kdfNeedsUpgrade(wrap.kdf)` or the stored verifier differs, `unlockVault` wraps the same DEK with a fresh salt and `CURRENT_KDF` and verifies the new wrap. It writes `CREDENTIALS_UPGRADED` only when the KDF parameters change. The session is marked `needsSave` and saved immediately.
- **Wraps**: `wrapDek` and `unwrapDek` use AES-GCM `wrapKey('raw')` with a fresh 12-byte IV.
- **Snapshot**: `sqlite3_js_db_export` gives the database bytes, which are encrypted with `encryptDatabase` (fresh 12-byte IV per save).
- **Bounds**: `KDF_ITERATION_BOUNDS` is 100,000 to 2,000,000 from 1.3.0 (it was 10,000,000), so a crafted file cannot make the importer's own browser run PBKDF2 for minutes. The recovery CLI uses the same 2,000,000 bound from 1.4.2 (10,000,000 before).
- **Equal timing**: `unlockVault` (unknown email) and `redeemGrant` (no matching grant) call `spendPasswordWork`, one real PBKDF2 derivation with a random salt, so an unknown address fails as slowly as a wrong password. Emails are plaintext in the envelope anyway; this only removes the obvious timing difference.

### One-time codes and the sign-in check

Both are in 1.3.0. The byte-level formats are in [data-format.md](data-format.md#one-time-codes).

- **Codes** (`src/lib/access-code.ts`): `generateAccessCode` returns 135 random bits as 27 Crockford base32 characters plus a mod-37 check character, displayed as seven groups of four. `normalizeAccessCode` applies the usual Crockford look-alike rules and rejects a bad length, character, or check symbol before any key derivation (`INVITE_CODE`).
- **Crypto** (`src/crypto/access-crypto.ts`): `deriveGrantKeys` runs PBKDF2 over the canonical code and splits the output with HKDF into the grant KEK (`moliya/grant-kek/v1`) and a hex verifier (`moliya/grant-verifier/v1`). `wrapDekForGrant` and `unwrapGrantDek` wrap the DEK with AAD from `grantAad(id, kind, email)`. `deriveTotpKek` (`moliya/totp-kek/v1`) and `recoveryCodeHash` (HMAC-SHA-256 with `moliya/totp-recovery/v1`) serve the sign-in check.
- **Grant service** (`src/services/grant.service.ts`): `createInvite` and `issueReset` check `MANAGE_USERS`, the email, one open code per email (`GRANT_OPEN`; a new reset for the same person replaces the old one instead), at most `LIMITS.openInvites` (20) open invites and `LIMITS.grants` (64) envelope grants (`INVITE_LIMIT`), and the clock floor (`CLOCK_BEHIND`). They then mint the code, push the `GrantWrap` into `vault.grants`, insert the `access_grants` row with the verifier, and audit without the code. The code is returned once as `IssuedGrant` and is never stored or logged. `issueReset` with `stopOldPassword` removes the person's entry from `vault.wraps`. `revokeGrant` and `listGrants` are straightforward. `redeemGrant(record, input)` works on a locked `VaultRecord`: it finds the grant by kind and email, unwraps, opens the database through `openRecordDatabase`, checks the row (open, same kind and email, verifier compared in constant time, clock, expiry), checks the password policy, then creates the user (`INVITE`) or replaces their password and drops their sign-in check (`RESET`) in one transaction, and returns an `OpenVault` whose wrap has replaced the grant. The caller must save at once.
- **Grant store** (`src/services/grant-store.ts`): row mapping, `endGrant`, `dropEnvelopeGrant`, `grantAuditAction`, the `clock_high_water` key with its 5-minute tolerance, and `sweepGrants`, which ends expired rows (`INVITE_EXPIRED`, system actor) and drops envelope grants whose row is ended, missing, or mismatched. `buildOpenVault` runs the sweep on every unlock and redemption.
- **Clock floor**: `seal` stores `max(clock_high_water, now)` on every save of a schema 4 database. Creating, issuing, and redeeming refuse a clock more than 5 minutes behind it.
- **Sign-in check** (`src/services/totp.service.ts`, `src/lib/totp.ts`): RFC 6238 with SHA-1, 6 digits, 30-second steps, a window of one step, and a 20-byte secret. `beginTotpSetup` makes the secret and `otpauth://` URI; `enableTotp` needs the password and a current code, seals the secret under a KEK derived only from that password, and returns ten recovery codes (80 bits each) whose HMAC hashes are stored. `openTotpChallenge` decrypts the secret with the password just used to sign in; `completeTotpChallenge` accepts a code newer than `last_step`, or an unused recovery code. `prepareTotpRewrap` re-seals the secret during `changeOwnPassword`. `dropTotp` removes the row inside the caller's transaction (Admin reset, reset code, `clearUserTotp`). The QR code is drawn locally by `src/lib/qr.ts` (adapted from Project Nayuki's MIT generator) as an SVG path.
- **What the sign-in check is not**: it runs after the password has already decrypted the vault into memory. It adds no encryption, and anyone with a copy of the vault and the password can open it with the recovery CLI or a modified client. Keep this wording in the UI (`signInCheck.honest`) and in every guide.

### Private safes

Private safes are owner-only containers for cards, subscriptions, and notes, stored as encrypted rows in four tables inside the (already encrypted) database. The byte-level scheme, AAD labels, and payload shapes are in [data-format.md](data-format.md#private-safes); this section is about the code.

- **Crypto** (`src/crypto/safe-crypto.ts`): `derivePersonalKek` runs its own PBKDF2 (`user_keys.kdf`, a separate 32-byte `kdf_salt`) and then HKDF with `PERSONAL_KEK_INFO = 'moliya/personal-kek/v1'`, so it never reuses the vault KEK or the verifier. `deriveRecoveryKek` uses HKDF over the 15 recovery code bytes with `RECOVERY_KEK_INFO`. `aad(label, ...parts)` builds `JSON.stringify([label, ENC_VERSION, ...parts])`. `wrapWithAad`/`unwrapWithAad` wrap keys and `sealJson`/`openJson` encrypt payloads, always with AAD and a fresh IV, padding plaintext to `PAD_BLOCK` (256 bytes) with a `MAX_PLAINTEXT_BYTES` (32 KiB) limit and zero-filling buffers. Every failure is a bare `DecryptError`. `generateRecoveryCode`, `formatRecoveryCode`, and `parseRecoveryCode` implement the Crockford base32 code with a mod-37 check symbol.
- **Key hierarchy**: password or recovery code → personal KEK or recovery KEK → **personal key** (one per person, `user_keys`) → **safe key** per safe and `key_version` (`safes`) → safe meta and items. The personal key also encrypts the person's `UserSafeMeta` (order, default safe, preferences) and activity events.
- **Service** (`src/services/safe.service.ts`): every function takes the `OpenVault` and the in-memory `SafeKeyring`, checks `keyring.userId === vault.user.id` (`SAFES_LOCKED` otherwise), and filters every query by `owner_user_id`. There is deliberately no `canUser` check, so no role can ever reach someone else's safes. Functions do all crypto first, then one synchronous `withTransaction` that writes the rows and an encrypted `safe_events` row. Item writes check `rev` and `key_version` and throw `ITEM_CONFLICT` if another write got there first.
- **Status and unlock**: `getSafeStatus` reports `initialized`, `mustChangePassword`, `stale` (`rewrapped_at < password_changed_at`), and `hasRecovery`. `initializeSafes` and `resetSafes` refuse while `must_change_password = 1`. `unlockSafes` takes an `UnlockSecret`: `password`, or `previousPassword`/`recoveryCode` plus `current`. The latter two verify the current password, unwrap the personal key as extractable inside the function, rewrap it under the current password, and write `PASSWORD_REWRAPPED`. A password that fails on a stale wrap gives `SAFES_STALE` so the UI can switch to the stale form. The personal key is never unwrapped with an Admin-set password. Unlock also rewraps weaker KDF parameters, purges trash older than `TRASH_DAYS` (30), and returns `previousUnlockAt`.
- **Recent authentication**: `confirmRecentAuth` re-derives the personal KEK and sets `keyring.lastAuthAt`; `assertRecentAuth` throws `REAUTH_REQUIRED` after `RECENT_AUTH_MS` (2 minutes). `purgeSafe`, `purgeItems`, `rotateSafeKey`, and `openSafe` without a password call it. `createRecoveryCode` and `resetSafes` take the password directly. The UI must also confirm recent authentication before revealing or copying a card number or CVV.
- **Password changes**: `changeOwnPassword` (`src/services/account.service.ts`) verifies the current password, rewraps the DEK under the new one with a fresh salt, stores the verifier, clears `must_change_password`, sets `password_changed_at`, writes `PASSWORD_CHANGED`, and, through `preparePasswordRewrap`, rewraps the personal key in the same transaction when the current password opens it and the person was not in the must-change state. `resetUserPassword` and `createUser` set `must_change_password = 1` and `password_changed_at`; `resetUserPassword` refuses the caller's own id with `USE_ACCOUNT`. `deleteUser` deletes the person's `safe_events`, `secure_items`, `safes`, and `user_keys` explicitly in the same transaction (the `ON DELETE CASCADE` foreign keys are a backstop).
- **Domain** (`src/domain/`): `safes.ts` holds the payload types, colours, icons, preference choices, event types, `SAFE_LIMITS`, `TRASH_DAYS`, `RECENT_AUTH_MS`, and `validateSafeInput`. `cards.ts` has Luhn, brand detection (longest prefix wins), `checkCardNumber` (strict Luhn for Visa, Mastercard, Amex, and Mir; a warning only for UzCard, Humo, UnionPay, and Other), masking, and `expiryStatus` (`SOON` within `EXPIRY_SOON_DAYS`, 60). `subscriptions.ts` has `nextRenewal` (month steps clamped to the month end), `monthlyMinor` and `yearlyMinor` (BigInt, half-even, custom cycles at 365.2425 days a year), `subscriptionSummary` (per-currency totals of active subscriptions and the next 30 days), and `validateSubscription`. `items.ts` dispatches validation by `kind`.
- **Exports**: the export SQLite builder (`src/services/export/sqlite.ts`) never copies the four safe tables, and `tools/moliya-decrypt.mjs` (without `--keep-keys`) deletes every row of them. No export format contains safes.
- **Out of scope**: a compromised device or modified JavaScript, an Admin who resets a password and also plants a forged key (only secrets stored after the reset are exposed), metadata such as counts, size buckets, `deleted_at`, and write timing, and undetected deletion or rollback of rows. See [What the safe layer does not protect](data-format.md#what-the-safe-layer-does-not-protect) before changing anything in this area.

### Storage record and backups

- `src/db/versions.ts` holds `SCHEMA_VERSION`, `RECORD_VERSION`, and `BACKUP_VERSION`.
- `src/db/envelope.ts` is the only place that reads or writes record and backup layouts. `decodeStoredRecord` and `parseBackupJson` accept every released version (1 and 2), validate lengths and KDF bounds, and throw `FormatTooNewError` for anything newer. They also read the optional `grants` array and enforce the caps from `src/lib/limits.ts` (at most 256 wraps and 64 grants, ciphertext at most 640 MiB plus the tag). `parseBackupText` parses the file with `parseJsonSafely` (`src/lib/safe-json.ts`: size cap, a linear depth pre-scan to 8 levels, and a reviver that rejects `__proto__`, `constructor`, and `prototype`). `toBackupJson` writes the current version and includes `grants` only when non-empty; `storedToBackupJson` re-emits an archived version 1 record as the exact version 1 backup. Both accept a stand-in for the ciphertext, and `parseBackupJson` accepts a `CiphertextSlot`, so a large body never has to be a JavaScript string.
- `src/db/backup-reader.ts` (`readBackupFile`, loaded only when a file is chosen) reads a backup in 4 MiB `Blob.slice` reads. The first pass copies everything except the single string longer than 64 KiB into a JSON skeleton of at most 1 MiB, with a placeholder in its place, and checks that string's alphabet and padding; the second decodes it straight into an exact-size buffer (`Base64Decoder` in `src/crypto/base64-stream.ts`). The skeleton then goes through `parseJsonSafely` and `parseBackupJson`, which accepts the placeholder only as the ciphertext. Every failure is `ValidationError('BACKUP')`.
- `src/db/storage.ts` is the IndexedDB layer. `recordFromSession` carries grants into the record, and `grantsFromRecord` reads them back. `writeVault(record, { expectedStamp, archive })` does a compare-and-swap on `updatedAt` and, when asked, stores the replaced record under `archive:<time>:<reason>` in the same transaction (at most `MAX_ARCHIVES`).
- `src/services/backup.service.ts` builds file names, text, and download Blobs (`backupFileBlob`, `archiveFileBlob`: the JSON around a stand-in, with the ciphertext encoded in 3 MiB pieces by `base64Blob`), records `last_backup_at`, and computes the stale-backup reminder (`BACKUP_STALE_DAYS`).

### SQLite

`src/db/sqlite.ts` wraps `@sqlite.org/sqlite-wasm` OO1 API in `SqlDatabase`:

- `openEmpty()` and `openBytes(bytes)` (copies the bytes into one WebAssembly allocation with an eighth more room, at most 64 MiB, and hands it to `sqlite3_deserialize` with `FREEONCLOSE | RESIZEABLE`; the caller wipes its copy at once). Both call `configure()`: `SQLITE_DBCONFIG_DEFENSIVE` on, `SQLITE_DBCONFIG_TRUSTED_SCHEMA` and `PRAGMA trusted_schema` off, `PRAGMA cell_size_check`, `SQLITE_LIMIT_LENGTH` of 16 MiB (`LIMITS.sqliteValueBytes`), `SQLITE_LIMIT_ATTACHED` of 0, `PRAGMA foreign_keys`, and `PRAGMA secure_delete`, so deleted rows (for example shredded safes) are zeroed rather than left in free pages.
- `exec`, `query`, `queryOne`, `queryValue` with positional `?` parameters. BigInts are converted to numbers, and blobs are returned as `null` (store binary data as text).
- `withTransaction(fn)` for `BEGIN`/`COMMIT`/`ROLLBACK`.
- `vacuum()` raises the attach limit to 1 for the duration of `VACUUM` (which attaches a scratch database) and always sets it back to 0. Do not call `exec('VACUUM')` directly.
- `sizeBytes()` is `page_count × page_size`, used for the device's growth budget (see [Memory](#memory)).
- `export()` returns the database bytes: one copy out of the heap through `sqlite3_serialize(…, SQLITE_SERIALIZE_NOCOPY)`, falling back to `sqlite3_js_db_export`.

The database is always in memory on the main thread. OPFS is deliberately not used, because it would store plaintext on disk. The `dropSqliteWorkers` plugin in `vite.config.ts` replaces the package's references to `sqlite3-worker1` and `sqlite3-opfs-async-proxy` with a stub that throws, so neither file is shipped (from 1.4.2); the build fails if a package update changes how they are referenced.

Schema: built only by migrations in `src/db/migrations/` (`0001-baseline.sql`, `0002-exact-money.ts`, `0003-private-safes.sql`, `0004-access-grants.sql`, listed in `index.ts`). `openRecordDatabase` (in `auth.service.ts`) opens every decrypted database the same way: `assertKnownSchema` compares `sqlite_master` with the objects the app's own migrations create for the stored version (the SQL of every table, index, trigger, and view must match, whitespace aside; anything unknown, missing, or changed is `SCHEMA_UNKNOWN`), then `migrate(db, { appVersion })`, then `assertKnownSchema` again if a migration ran, then `syncRolePermissions`. `migrate` runs `PRAGMA quick_check` even when nothing is pending. It runs on create, unlock, redemption, and therefore after an import. Seed data: `src/db/seed.ts`. Settings keys: `currency`, `vault_name`, `vault_created_at`, `last_backup_at`, and `clock_high_water` (schema 4).

Money is stored as `transactions.amount_minor` (integer minor units, ISO 4217 exponent from the `currencies` table). `src/lib/money.ts` is the only place that converts: `parseAmount(text, currency)` accepts `.` or `,` as the decimal separator and spaces as grouping, and rejects extra decimals (`AMOUNT_PRECISION`) or amounts over `MAX_AMOUNT_MINOR`. Display uses `formatMoney(minor, …)`, inputs use `minorToDecimal`, charts use `toMajor`. Percentages use `percentOf` (exact, half-even). Never add amounts of different currencies.

The audit log is append-only and hash-chained (`src/db/audit-chain.ts`). `writeAudit` must run inside the same transaction as the change; `auditIntegrity` re-verifies the chain for the Audit page. In a vault with per-person keys (2.0) each save also signs the entries its session wrote (`src/services/v2/audit-signing.ts`, rows in `audit_sigs`), and `src/services/v2/audit-check.ts` checks the signatures against the roster and the role table in `src/rbac/audit-policy.ts` ([Signed audit entries](data-format.md#signed-audit-entries)).

### Memory

The decrypted vault is one SQLite database in the WebAssembly heap, so every operation holds a few copies of it at once. `src/lib/capacity.ts` turns that into the device budget described in [Size limits](data-format.md#device-budget): the smallest of free storage / 3, the tab's share of device memory (at most 8 GiB) / `PEAK_MEMORY_MULTIPLE` (5), each × 0.8, the engine limit of 640 MiB, and in Chromium `BROWSER_MAX_BYTES` (126 MiB), because Chromium refuses an IndexedDB value over 127 MiB and `writeVault` stores the vault as one value. `useBackupImport` (`src/components/backup-import.ts`) measures it before every restore and names the limit that refuses a file, accepting at least 72 MiB whatever the budget (`restoreLimitBytes` in `src/lib/limits.ts`, also used by the health check); the vault session measures it after sign-in for the size warning; `finance.service.ts` refuses new receipts once `db.usedBytes()` (pages in use, not the file size) would pass `growthBudget(currentCapacity())`: `GROWTH_SHARE` (0.9) of the budget, never below 48 MiB. `seal()` calls `compactIfSparse`, which runs `db.vacuum()` once free pages reach 4 MiB or a quarter of the file, so removed receipts give their space back. Both waits for `navigator.storage.persist()` go through `requestPersistenceBriefly` (3 s), since Firefox leaves the promise pending until the person answers. A restore reads the file with `readBackup` (`src/db/backup-reader.ts`), which falls back to the whole-text `parseBackupText` for files up to 72 MiB that the streaming reader refuses. When the last save failed, `exportBackup` seals the open vault instead of returning the stale stored record. The health check shows it as **Largest vault on this device**. `capacity.ts` is loaded on demand and is not part of the first download.

Copies of a vault of size S alive at the worst moment:

| Operation | 1.6.0 | 1.7.0 |
| --- | --- | --- |
| Restore a backup | About 13: the file as text (4/3 S), the parsed base64 string (4/3 S), `atob`'s binary string, its bytes, two defensive clones, the decrypted bytes and a copy for `sqlite3_deserialize`, and the record encoded twice for IndexedDB | About 3: the ciphertext (decoded from 4 MiB slices into an exact buffer and stored without a clone), the plaintext (wiped once in the heap), and the heap |
| Save | About 7: the heap after memdb doubles (2), SQLite's temporary export inside the heap (which never shrinks), its copy in JavaScript, a copy before encrypting, the ciphertext, and a clone for the record | 5: the heap after memdb doubles (2), the exported bytes, the browser's copy while encrypting, and the ciphertext |
| Download a backup | About 7: the stored ciphertext and a clone, the binary string `btoa` needs, the base64 string, the JSON text, and the Blob (each text 4/3 S) | About 2: the stored ciphertext, shared with the decoded record, and the Blob, built from 3 MiB pieces |

From 1.7.2 a save encrypts straight from the heap (`SqlDatabase.withImage`, with WebCrypto copying the bytes before `encryptDatabase` returns), so it holds 4: the heap after memdb doubles (2), the browser's copy while encrypting, and the ciphertext. `PEAK_MEMORY_MULTIPLE` stays 5, for VACUUM's scratch copy and for replacing a vault, which briefly holds the backup too; `LEGACY_PEAK_MEMORY_MULTIPLE` (13) records the 1.6.0 restore. Do not add a copy of the plaintext or ciphertext on any of these paths without raising the constant; `tests/unit/vault-memory.test.ts` and `tests/unit/backup-stream.test.ts` check that the stored and decoded ciphertext share one buffer and that the heap is the only copy after `openBytes`.

### Session and saving

`src/session/vault-session.ts` (`createVaultSession`) owns the unlocked `OpenVault` (`db`, `dek`, `wraps`, `grants`, `user`, `currency`, `vaultName`, `createdAt`, `lastBackupAt`) in a closure, so it never leaks into UI state. It has no framework in it: `getState()` returns an immutable snapshot and `subscribe()` reports a new one. `src/context/VaultContext.tsx` hands it to React and `mobile/src/app/core/vault.ts` to Angular, so a change to saving, locking or sign-in is made once.

- `query(fn)` runs a synchronous read.
- `run(fn, { dirty: true })` runs a write, refreshes the user snapshot, bumps `revision`, and schedules a save.
- Saves are serialized through a promise chain. They are triggered 800 ms after the last change, every 5 seconds while dirty, on `pagehide` and `visibilitychange` to hidden, before lock, and before export. Unload saves are best effort, because browsers may kill the page before IndexedDB finishes.
- Every save is a compare-and-swap against the `updatedAt` the session loaded. A mismatch (another tab, an import, an old cached build) sets save state `conflict` and stops autosave instead of overwriting.
- Unlock takes the Web Lock `moliya-vault-session` (`src/lib/session-lock.ts`); a second tab gets `VAULT_IN_USE`. Lock releases it.
- If unlock migrated the schema or upgraded a record, the first save stores the untouched original as an `upgrade` archive in the same IndexedDB transaction.
- After unlock or setup the app calls `navigator.storage.persist()` (`src/lib/persistence.ts`) so the browser does not evict the vault under storage pressure or, in Safari, after 7 days without a visit.
- Status flows: `checking` → `setup` or `locked` → (`challenge` →) `ready`. `challenge` means the password was right and the person has a sign-in check: the unlocked vault waits in `pendingRef` (not in `vaultRef`) with the Web Lock held, until `verifySignInCheck` succeeds, `cancelSignInCheck` is called, or 5 minutes pass, which closes it. `error` means the stored record could not be read; `bootError` holds the error code (`FORMAT_TOO_NEW`, `RECORD_INVALID`, or a raw message).
- **Throttle** (`src/lib/throttle.ts`): `login`, `redeem`, and `verifySignInCheck` check `wait()` first and call `fail()` only for a wrong password, a wrong code (`INVITE_INVALID`, `INVITE_CODE`), or a wrong sign-in check code (`TOTP_INVALID`). Scopes are `login`, `code`, and `totp` (`safe` is defined but not used yet). Each scope keeps a counter per hashed email (`sha256("moliya-throttle|" + email)`, first 16 hex characters) and one for any email. After 5 failures for an email, or 20 across all emails, the lockout is `min(30 s × 2^(n − free), 15 min)`, measured from the latest failure; moving the clock back does not shorten it. State lives in `localStorage` under `moliya.guard.v1` (in memory when storage is blocked), at most 64 entries, each forgotten 24 hours after its last failure. Success clears the email's counter and the scope's global counter. The UI shows a countdown and disables the button. This is a speed bump in the app, not a defence against offline guessing; see [Threat model](#threat-model).
- After a successful password sign-in, `succeed()` reports failures since the last success; `finishLogin` writes `SIGNIN_FAILURES_SEEN { failures, since }` and the shell shows a banner. `passwordProblem` is run on the password just typed, and a failing one sets `weakPassword`, which shows a banner leading to Account.
- `redeem(input)` runs `redeemGrant` and saves before publishing the session, so a used code is gone from storage before anything else can happen.
- `importBackup` is for first run only and refuses when any record exists (`VAULT_EXISTS`). `replaceWithBackup(backup, { password, confirmName })` checks `IMPORT_VAULT`, the vault name (trimmed, case-insensitive), and the password (`verifyOwnPassword`), saves pending changes, writes `VAULT_REPLACED_BY_IMPORT` into the current vault, seals it, and writes the backup with that sealed copy as the `import` archive in one IndexedDB transaction.
- **Idle lock**: the vault locks after `idleMinutes` without pointer, key, wheel, or touch activity (5, 15, 30, or 60; 15 by default; stored per browser in `localStorage` as `moliya.idleMinutes`). `watchIdle` in `src/lib/idle.ts` listens on `window` in the capture phase, checks every 15 seconds and again as soon as the tab becomes visible (background tabs throttle timers), and calls `lock('idle')` once. `lockReason` (`'manual'` or `'idle'`) is kept until the next sign-in so the sign-in screen can say the vault locked for inactivity (`data-testid="idle-locked"`). This is the only idle timer: private safes lock with the vault.
- `storageNearLimit` is true when the database is at least 36 MiB (`LIMITS.databaseWarnBytes`).

Components read data with `useMemo(() => query(...), [query, revision, ...])`, so any write re-renders the lists.

`SafeContext` holds the `SafeKeyring` (personal key, unwrapped safe keys, which password-each-time safes are open, decrypted `UserSafeMeta`, `lastAuthAt`) in memory only (a ref, mirrored into context state so pages re-render). Keys in it are non-extractable `CryptoKey`s. It is never put in the URL, storage, or logs. Safe writes still go through `run(fn, { dirty: true })` so they are saved with the vault. The keyring lives in a `SafeSession` (`src/lib/safe-session.ts`), and it and all decrypted items are dropped when the safes lock: on **Lock safes**, on `pagehide`, when `SafeProvider` unmounts, and when the vault locks, signs out, changes person, or requires a password change (`follow(userId, mustChangePassword)`). There is no separate safes idle timer and no hidden-tab timer since 1.3.1: the vault's idle lock locks the safes too, because it signs out and unmounts the app shell. `UserSafeMeta.autoLockMinutes` is still read and written unchanged but no longer used. Revealed values hide after `revealSeconds`, and copied values are cleared from the clipboard after `clipboardSeconds`, on lock, and on `pagehide` (`src/lib/clipboard.ts`; best effort, the browser may refuse).

### RBAC

`src/rbac/index.ts` defines `Permission`, `permissionsForRole(role)`, and `canUser(user, permission)`.

Permissions are stored in the `roles` table as JSON, and `loadUser` reads them from the database. `syncRolePermissions` (`src/db/seed.ts`) rewrites that JSON from `permissionsForRole` on every unlock, before `loadUser`, so changes to the matrix reach existing vaults and backups without a migration. It only updates the three built-in roles; adding a new role still needs a migration.

Every service function checks `canUser` and, for non-admins, restricts to `user.groupId`. UI hiding (`AppShell` navigation, buttons in `Timeline`) is a convenience, not the guard. Invite, reset, revoke, and turning off someone's sign-in check need `MANAGE_USERS`. Replacing the vault with a backup needs `IMPORT_VAULT` (checked in `replaceWithBackup` and by `ReplaceVaultPanel`); downloading backups and unencrypted exports needs `EXPORT_VAULT`. Only Admins have these today.

Private safes and the Account page are outside RBAC on purpose. They are available to every role, and access is decided by ownership (`owner_user_id` and the keyring's `userId`) and by cryptography, never by a permission. Do not add a permission that grants access to other people's safes; it could not work anyway without their keys.

### Services

| File | Responsibility |
| --- | --- |
| `auth.service.ts` | Create vault, unlock (including the verifier upgrade), `openRecordDatabase` (schema allowlist, migrate), `buildOpenVault` (grant sweep), seal (with the clock floor and grants), `verifyOwnPassword`, `spendPasswordWork`, display name validation, `loadUser` (with `mustChangePassword`) |
| `account.service.ts` | `changeOwnPassword` for every role, including the private safes and sign-in check rewraps |
| `user.service.ts` | List (with `signInCheck`), create, reset to a temporary password, update, delete users. Keeps `vault.wraps` and `vault.grants` in sync, and matches wraps by `userId` only. Create and reset set `must_change_password`; create ends an open invite for the same email, reset ends open reset codes and removes the sign-in check; delete shreds the person's safe rows and drops their grants |
| `grant.service.ts` | Invite and reset codes: `createInvite`, `issueReset`, `revokeGrant`, `listGrants`, `redeemGrant` |
| `grant-store.ts` | Grant rows, ending grants, `sweepGrants`, the clock floor constants |
| `totp.service.ts` | Sign-in check: setup, enable, disable, Admin clear, challenge, recovery codes, rewrap on password change |
| `safe.service.ts` | Private safes: setup, unlock (password, previous password, recovery code), recent authentication, safes, items, move and copy, trash, key rotation, activity, preferences, recovery code, password rewrap, reset. Ownership only, no RBAC |
| `group.service.ts` | List, create, delete groups (names up to 80 characters) |
| `finance.service.ts` | Categories, transaction CRUD, validation (receipt size, form and the admin's `receipt_policy` through `src/lib/receipt.ts`, the device's growth budget, never below 48 MiB), dashboard aggregation |
| `settings.service.ts` | Vault name and currency (`updateVaultSettings`, also updates `vault.vaultName` and `vault.currency`), category create, update, and delete. Gated by `MANAGE_SETTINGS` |
| `audit.service.ts` | `writeAudit` (call inside the same transaction as the change), `listAudit`, `auditIntegrity` |
| `backup.service.ts` | Backup file text and names, `noteExport`, `backupReminder` |
| `export/` | Data exports (see [Exports](#exports) below) |
| `fx.service.ts` | Exchange-rate snapshot fetch, verification, and cache; converter input parsing. Needs no vault or permission |

Shared helpers used by the services: `src/lib/email.ts` (`normalizeEmail`, and `isEmail`, which checks the 254-character cap before a linear-time pattern), `src/lib/password-policy.ts` (`assertNewPassword` and `passwordProblem`: 12 to 256 characters, the lazily loaded blocklist in `common-passwords.ts`, no email or vault name as the main part, no repetition or keyboard run), and `src/lib/limits.ts` (every size cap in one place).

Errors are `AppError` subclasses with a string code (`src/domain/errors.ts`). `src/lib/errors.ts` maps codes to translated messages. Add a case there when you add a code. Safe errors are `SafeError` with a `SafeErrorCode`, translated from the `safeErrors` section of the dictionaries. Codes added in 1.3.0 (password, code, sign-in check, receipt, size, and import errors) are translated from `securityErrors`, and their audit labels from `securityAudit`.

### Exchange rates

The dashboard panel shows official USD rates for UZS, KRW, and ILS in both directions. It is public reference data, so it lives outside the vault and has no permission check.

```text
fx-rates.yml (cron) → tools/fetch-rates.ts → validate + cross-check → fx-data branch → gh-pages /rates/
browser → ./rates/latest.json (same origin) → parseSnapshot (digest, schema, bounds) → localStorage → panel
```

Why a scheduled job instead of calling the banks from the browser: the Bank of Israel and the ECB's daily XML send no CORS headers, the Bank of Korea API needs a private key, and a direct call would tell every central bank (and any proxy) who uses Jaybi and when. The job keeps `connect-src 'self'` in the CSP, gives every user the same audited numbers, and archives the raw upstream bytes.

| Pair | Primary source | Fallbacks |
| --- | --- | --- |
| USD/UZS | [Central Bank of Uzbekistan](https://cbu.uz/en/arkhiv-kursov-valyut/) JSON, official rate | [Bank of Russia](https://www.cbr.ru/eng/currency_base/daily/) cross: USD/RUB ÷ UZS/RUB, fetched only when the CBU's table cannot be fetched or read. Its soʻm rate (six significant digits) follows the CBU's rate of the previous business day. cbu.uz does not answer connections from outside Uzbekistan since 23 October 2026, so the job on GitHub's runners uses it while that lasts |
| USD/KRW | [ECB](https://data-api.ecb.europa.eu/) cross: EUR/KRW ÷ EUR/USD | CBU cross: USD/UZS ÷ KRW/UZS (CBU publishes KRW to 2 decimals only) |
| USD/ILS | [Bank of Israel](https://www.boi.org.il/en/economic-roles/financial-markets/exchange-rates/) SDMX, representative rate `RER_USD_ILS` | ECB cross, then CBU cross |

The publisher refuses to write a snapshot (and the job fails) when a response does not parse, a rate is outside `FX_BOUNDS`, the primary and an independent reference disagree by more than 1.5% (ECB/BOI) or 2% (CBU cross, and CBU's implied EUR/USD against the ECB's) when both are rates of the same market day (the reference's previous rate when the primary is a day behind its latest), or by more than 5% (`OTHER_DAY_TOLERANCE`) when they are not, or the day cannot be told: the CBU sets each table on its business day before the table's date, which is the day before only when the table in force that day is dated that day (`cbuMarketDay`; after a weekend or a holiday it is earlier), or a rate moves more than 10% against the published one without `--allow-large-moves`. A source that is down is replaced by its fallback, unless the published quote is as new as the fallback's, and the run is marked degraded, which only warns. A pair no source has keeps the previous quote with its old date; the run is then marked stale, and the job fails after publishing whatever changed. The snapshot format is in [data-format.md](data-format.md#published-exchange-rate-snapshot).

Decimal policy:

- Money and rates never pass through `number`. `src/lib/decimal.ts` is a small BigInt decimal in the style of Java's `BigDecimal` (unscaled integer and scale, `divide` with an explicit scale or precision, `HALF_EVEN` by default). It accepts only strings and bigints. It was chosen over decimal.js, big.js, and bignumber.js to stay dependency-free and to share one implementation between the browser and the Node publisher; the randomized test compares it against exact rational bounds.
- Official rates are kept and shown as published. Cross rates are stored to 12 significant digits (`CROSS_PRECISION`), with the two official legs kept beside them so the client can recompute and verify them.
- Inverse and derived rates are displayed to 6 significant digits (`DISPLAY_PRECISION`).
- The converter computes amount × (numerator ÷ denominator of the official legs) and rounds once, half-even, to the ISO 4217 minor unit (`FX_MINOR_UNITS`: USD 2, UZS 2, KRW 0, ILS 2). It never rounds a rounded rate again. The unrounded value is shown to 20 significant digits.
- `formatDecimal` takes only separators from `Intl.NumberFormat` and groups the digit string itself.
- `tests/unit/fx-exactness.test.ts` fails the build if `parseFloat`, `Number(`, `toFixed`, `Math.round`, and similar appear in the exchange-rate code.

`src/domain/fx.ts`, `src/lib/decimal.ts`, and `src/lib/sha256.ts` are also run by Node through type stripping (`node --experimental-strip-types`), so they import with explicit `.ts` extensions, use `import type` for types, and avoid enums and parameter properties.

KRW and ILS are converter currencies only (`FX_MINOR_UNITS`), not ledger currencies. Adding them to `CURRENCY_MINOR_UNITS` would need a vault migration, because `transactions.currency` references the `currencies` table. A test keeps the two registries in agreement for USD and UZS.

### Exports

`src/services/export/` is loaded only when an Admin presses **Export** (`import('../services/export')` in `ExportPanel.tsx`), and the heavy format modules are imported again lazily inside it, so none of it is in the initial bundle. The panel's strings (`src/i18n/export/<locale>.ts`) are also loaded on demand: `loadExportMessages(locale)` in `src/i18n/index.ts` runs when the panel mounts and at the start of `buildPdf` and `buildXlsx`. Until it resolves, `export.*` keys translate to themselves. The keys stay in the `Messages` type, so `t('export.…')` is still checked. The table strings (`src/i18n/table/<locale>.ts`, all four languages together) ship with the `DataTable` chunk instead: `registerTableCatalog()` from `src/i18n/table/index.ts` runs at module level in `DataTable.tsx` and `pdf.ts`, so `table.*` keys resolve before the first table renders and after any language change. A module outside `src/components/table` that shows `table.*` text must import `DataTable` or call `registerTableCatalog()` itself.

| File | Responsibility |
| --- | --- |
| `index.ts` | `runExport(vault, request, { signal, onProgress })` → `{ blob, fileName, mime }`. Validates, checks permission and password reuse, writes `DATA_EXPORTED`, builds each format from a snapshot, packs the ZIP or SQLCipher file |
| `options.ts` | Request types, validation, `vaultSlug` / `exportFileName`, MIME types, `PDF_ROW_LIMIT` |
| `dataset.ts` | `resolveExportScope` (RBAC: allowing Managers later only needs `EXPORT_VAULT` in their role), scoped queries with keyset paging (1,000 rows per page, yielding to the browser between pages), `BigInt` totals |
| `csv.ts`, `json.ts`, `xlsx.ts`, `pdf.ts` + `pdf-fonts.ts` | One module per format. Everything is built as `Blob` parts |
| `sqlite.ts` | Allowlist attach-and-copy builder. **Any new table is excluded until you add it to `EXPORT_COLUMNS` and `exportTables`**; never add secrets or safe tables |
| `sqlcipher.ts` | SQLCipher 4 page encryption with Web Crypto; takes an injectable random source for deterministic tests |
| `zip.ts` | zip.js AES-256 writer, `useWebWorkers: false` so it runs under the CSP |
| `password.ts`, `readme.ts` | Export password rules, strength estimate, generator, sign-in password reuse check; the ZIP `README.txt` |

Libraries: `jspdf` + `jspdf-autotable`, `write-excel-file`, `@zip.js/zip.js` (`index-native.js`). They are split into the `export-pdf`, `export-xlsx`, and `export-zip` chunks in `vite.config.ts`, plus `export-fflate` for the compression library jsPDF and write-excel-file share, so an Excel export does not download jsPDF. jsPDF's optional `html2canvas`, `canvg`, and `dompurify` imports (only used by `.html()` and SVG) are aliased to `src/lib/empty-module.ts`, so they are never bundled and cannot hit `eval`-like paths under the CSP.

Budget: the initial JavaScript may grow by at most 2 KB; each export chunk at most 160 KB gzip; no chunk over the 600 KB warning. Measure the gzip size of every script `dist/index.html` loads or preloads. 1.4.0 loads about 545 KB (169.2 KB gzip), 1.3 KB gzip more than 1.3.1 (167.9 KB).

The PDF font is a subset of Noto Sans (OFL-1.1, `src/assets/fonts/OFL.txt`) covering Latin, Latin Extended-A, spacing modifier letters (the Uzbek ʻ U+02BB and ʼ U+02BC), Cyrillic with Cyrillic Supplement, general punctuation (including U+202F used by `Intl` number formatting), currency symbols, № and −. To regenerate it:

```sh
pyftsubset NotoSans-Regular.ttf --output-file=src/assets/fonts/NotoSans-Regular.subset.ttf \
  --unicodes="U+0020-007E,U+00A0-00FF,U+0100-017F,U+02B0-02FF,U+0400-052F,U+2000-206F,U+20A0-20CF,U+2116,U+2212" \
  --layout-features='*' --no-hinting
```

Repeat for `NotoSans-Bold.ttf`.

### UI

- Frame guard: `public/coi-config.js` runs first and sets `window.__moliyaFramed` when `window.top !== window.self` (or when the check throws), and then stops the isolation service worker from registering. `src/main.tsx` then renders only a static message with an "Open Jaybi in its own tab" link (`target="_blank" rel="noopener noreferrer"`) instead of mounting React. A `<meta>` policy cannot set `frame-ancestors`, so this is the only frame protection on hosts without headers.
- Routing: `HashRouter` in `src/App.tsx`. `/setup`, `/login`, `/register`, and `/app/*` are guarded by vault status. `/login` also serves the `challenge` status (the sign-in check step). `/register` is open while `locked` or `setup`; with no vault it explains that codes only work where the vault is stored. It reads `email`, `code`, and `kind=reset` from a shared link and immediately replaces the URL so the code does not stay in the address bar or history. Every page under `/app` is loaded with `React.lazy`, the dashboard loads Chart.js lazily, and `src/db/sqlite.ts` imports sqlite-wasm on first use, so the first screen only needs React.
- Versioning: `tools/build-info.ts` injects `__APP_VERSION__`, `__BUILD_COMMIT__`, and `__BUILD_DATE__` (read through `src/lib/version.ts`) and the build writes `version.json`. `UpdateBanner` polls it in production and offers a reload (locking first) when a new build is deployed. The version shows in the sidebar, on the sign-in screens, and in Settings → About.
- `AppShell.tsx`: navigation filtered by permission, top bar with the sidebar collapse toggle, and `PeriodProvider` (the shared period for dashboard and ledger). The collapsed state is `data-sidebar` on `app-shell`; desktop shrinks the nav to a 65px icon rail, mobile hides the nav row.
- Pages: `Dashboard.tsx`, `Timeline.tsx` (ledger and form), `AdminPages.tsx` (groups, audit, backup), `SettingsPage.tsx` (vault name, currency, categories), and `AuthScreens.tsx` (setup, login). `admin/` holds `UsersPage.tsx` (invite form, open codes, temporary password under "Advanced", per-person reset code, temporary password, and turning off the sign-in check), `IssuedCode.tsx` (shows a new code once, copies the code or a link and clears the clipboard after 60 seconds), `RoleGroupFields.tsx`, and `ReplaceVaultPanel.tsx`. `auth/` holds `RegisterPage.tsx`, `SignInCheckStep.tsx`, and `AuthBits.tsx` (throttle countdown, password hint). `account/` holds `SignInCheckSection.tsx` and `IdleLockSection.tsx`.
- Banners in `AppShell.tsx`: weak password, failed attempts since the last sign-in, recovery codes left after one was used, and the database near its size limit.
- Moving notice (`MoveNotice.tsx`, rendered above the routes next to `UpdateBanner`): shown only when `currentHostname()` from `src/lib/origin-move.ts` is `kool277.github.io`, the address the app served from before `jaybi.uz`. `moveNoticeKind` picks the text for the vault status (setup, sign-in, Admin with a one-click backup download and a link to Backup, or another role told to ask an Admin). Hiding it lasts until the page reloads or the kind changes. On `jaybi.uz` and `www.jaybi.uz` (`isNewAddress`), the setup screen shows a hint that points to the backup import. Tests swap the hostname with `setHostnameSource`; browser tests set `window.__jaybiHostname`, which is read only when `navigator.webdriver` is true.
- Branding: the product name is `app.name` in each dictionary (Jaybi, Жайби, Джайби). The logo mark جيبي comes from `Brand.tsx` (`BrandMark`, `BrandLockup`) with `dir="rtl" lang="ar"`, `aria-hidden`, and the system Arabic font stack `--font-brand` in `src/index.css`; no web font is bundled. Next to it the localized name is always present, as text or in the link's `aria-label`. The brand link in the sidebar keeps `data-testid="brand-home"`. The app was called Moliya before 1.3.0: keep every stored or exported identifier with that name (format ids, IndexedDB and Web Lock names, local storage keys, the `.moliya` extension and `moliya-backup-…` file names, HKDF info and AAD labels, the throttle salt, fixtures, the recovery tool, and the package name). See [data-format.md](data-format.md#names).
- Private safes and Account (`src/components/safes/`, `AccountPage.tsx`) are lazy routes for every role: `/app/safes` (setup, unlock or stale form, safe grid, search, favourites, upcoming payments, expiring cards), `/app/safes/:safeId` (one safe, its items and settings), `/app/safes/trash`, `/app/safes/activity`, and `/app/account` (change password, sign-in check, lock automatically, safe preferences, recovery code, reset safes; the sign-in check and idle sections are hidden while the password must be changed). While `user.mustChangePassword` is true, every `/app/*` path redirects to `/app/account`. The selected item is never in the URL; only the safe id is.
- The Users page always shows `users.resetSafesWarn` on password reset and `users.removeSafesWarn` on removal, whatever the person has, so the UI never reveals whether someone uses safes. The reset action is not offered on the Admin's own row (`USE_ACCOUNT`).
- Long values: grid and flex children that hold text need `min-w-0`, or they refuse to shrink and overflow. KPI figures use a container query (`@container` on the card, `clamp(…, 9cqi, …)` on the value) so they scale with the card, not the viewport. `formatMoney` drops the fraction for whole amounts.
- Tables: every list uses `src/components/table/DataTable.tsx`, a small in-house table (no DataTables.js or TanStack: nothing that needs `eval`, inline styles, or a new dependency under the CSP). `model.ts` is pure and unit-tested: `fold` (case, marks, apostrophes, and Cyrillic to Uzbek Latin), typed comparators (`BigInt` money per currency, dates, `Intl.Collator` for the UI language, nulls last, stable), `nextSort` (Shift for up to 3 rules), filters (text, select, date range, number and exact decimal money ranges via `parseBound`), and `applyView`. `useTableState.ts` holds the search (debounced 200 ms), filters, page, and the layout in `prefs.ts` (`moliya.table.<id>`: `{ v: 1, hidden, order, pageSize, sort, dense }`, parsed with `parseJsonSafely` and validated against the current columns; search text and filters are never stored). A page passes memoized `Column<T>[]` (`columns.ts`): `header`, `cell`, optional `sort`, `search`, `filter`, `hidden`, `hideable: false`, `exportAs`, and `edit`. `edit.save` must call the page's existing service through `run(…, { dirty: true })`, so validation, RBAC, and audit stay in the service; errors show under the field. Only already-authorised rows are passed in, so filtering never widens access. `rowAttributes` keeps `data-testid`s on rows, and `groupAttributes` wraps a row and its `expanded` panel in their own `<tbody>`. `initialFilters` applies filters once when the table mounts (remount with a new `key` to change them) and opens the filter panel so the reader sees why rows are missing. `secure` (private safes) turns off export, adds `autocomplete="off"` and `spellcheck="false"`, and leaves option values out of attributes. `ExportMenu.tsx` shows only when `canExportView` allows it and imports `services/export/view` on click. Below the `@3xl` container width, rows become cards through `@max-3xl:` classes and `data-label`. Popovers close on Esc and outside clicks and return focus.
- Dashboard group: `loadDashboard(vault, range, locale, groupId)` narrows with `dashboardScope`, which refuses a group the user cannot read (`ForbiddenError`) or an invalid id (`ValidationError`). The choice is stored as `moliya.dashboard.group` and only used if it is in `listGroups(vault)`.
- Charts: `Charts.tsx` registers only the Chart.js pieces that are used, and picks colors from the resolved theme.
- Styling: Tailwind 4 with design tokens in `src/index.css`, in the style of Apple's apps. Surfaces: `paper` (page), `card`, `inset` (a block inside a card), `elevated` (dialogs, menus), `sidebar`, `fill`/`fill-strong` (secondary buttons and their hover), `segment` (the chosen part of a segmented control). Text: `ink`, `muted`. `accent` is the blue of actions, with `accent-ink` for links and `on-accent` for text on it; `rise`/`fall` are the green and red of income and expense, `clay` marks danger and `brass` warnings (`clay-ink`, `brass` as text, `brass-soft` as background). Use the `-ink` tokens for colored text: they keep AA contrast in both themes. Canvas charts take their colors from `src/lib/chart-theme.ts`. Dark mode is the `.dark` class on `<html>`, set by `ThemeContext`.
- Motion: 3D effects are plain CSS transforms in `src/motion.css`, with `useTilt` and `PocketScene` in `src/components/motion/`; there is no 3D library. Every animation needs a rule under `prefers-reduced-motion: reduce`. Never leave a transform on an ancestor of a dialog after its entrance, because it would become the containing block of `position: fixed` children. `BankCard` must never receive the full number or the CVV to show.
- i18n: `src/i18n/en.ts` is the source of truth. `Messages = typeof en`, so TypeScript forces `ru`, `uz-Latn`, and `uz-Cyrl` to have the same keys. `t('section.key')` is type-checked.
- Health check (`src/health/`, `components/health/HealthPage.tsx`, `#/app/health` and `#/health` before sign-in): `collect.ts` reads browser, storage, app, rates, and security facts through injectable globals; `vault.ts` reads the vault facts through the open session, and only Admins get the audit chain and head, earlier copies, and the member limit; `evaluate.ts` turns facts into `HealthResult`s (`pass`, `warn`, `fail`, `info`) whose texts are `health.checks.<id>.<title|detail|fix>`; `report.ts` builds the copied report from ids, statuses, and numeric facts only, never names, emails, or the vault name. Every check id, group, and detail is listed in `model.ts`, and the unit tests fail if a text is missing. Nothing is sent anywhere; the only requests are `version.json` (skipped on the dev server, which has none) and the rates file the app already uses.
- Help (`components/help/HelpPage.tsx`, `#/app/help` and `#/help`): the user guides in `docs/` are the only source. The `helpGuides()` Vite plugin parses each guide with `tools/help-markdown.ts` (a small Markdown subset: headings with `<a id>` anchors, paragraphs, lists, tables, notes, pictures, links) into `virtual:help/<locale>`, loaded lazily per language, and React renders it, so no HTML string reaches the page. Pictures under `docs/images/<locale>/` are served as `help/<locale>/*.webp`, by middleware in development and as emitted assets in the build, and load lazily with their width and height set. A paragraph that holds only a `https://jaybi.uz/#/app/…` link becomes an in-app button. `HelpLink` and the header **?** open `?section=<id>`; the ids they may use are `HelpSectionId`, and `help-guides.test.ts` checks that every guide has them.
- Exchange rates: `ExchangeRates.tsx` is lazy-loaded by the dashboard in its own `Suspense`, and a failed chunk renders nothing, so the panel can never block the dashboard.
- Groups page: `useGroupSummaries()` runs `loadGroupSummaries` (one `GROUP BY group_id, currency, type` query over the shared period, scoped like the dashboard) and `summarizeGroups` folds it into `bigint` totals per group and currency. The Groups `DataTable` shows them as columns through `SummaryAmounts` (one line per currency, `data-currency` on each figure); the money columns sort by the vault currency's minor units only, counting a group without that currency as zero, so currencies are never mixed. The group name links to `ledgerPathForGroup(id)` (`src/lib/ledger-link.ts`, `#/app/transactions?group=<id>`) for readers with `READ_TRANSACTIONS`. `Timeline` reads the parameter with `useSearchParams`, accepts it only through `linkedGroup(value, listGroups(vault))` (digits only, and only a group the reader can see), and passes it to the ledger table as `initialFilters` for the `group` column. The ledger rows are already scoped by `listTransactions`, so a hand-edited link can only narrow them.
- Local storage keys: `moliya.locale`, `moliya.theme`, `moliya.sidebar` (`collapsed` or `expanded`), `moliya.idleMinutes`, `moliya.guard.v1` (throttle counters keyed by hashed emails; no passwords or codes; mirrored in IndexedDB as `guard.throttle.v1`), `moliya.clock.v1` (the latest time this device has seen, for the clock check), `moliya.auditMark.v1` (the last audit entry this browser saw: `{ seq, hash }`), `moliya.fx.snapshot.v1` (the last verified rates snapshot, public data), `moliya.dashboard.group` (a group id), `moliya.archives.noGrants.v1` (`yes` once the archives in this browser hold no code wraps, so `stripArchivedGrantsOnce` stops reading them whole at every start; `readArchive` drops code wraps on every read regardless), and `moliya.table.<id>` (table layout only). Session storage: `moliya.lockNotice` (why the vault locked, carried across the reload on lock). Display preferences go through `src/lib/preference.ts`, so blocked storage never stops the app.

### Mobile version

`mobile/` is an Angular 22 app (standalone components, signals, no zone.js) over the same React-free core, imported as `@core/*` = `src/*`. It has its own `package.json`, and needs the root packages too, because the core resolves its libraries there.

| Command (in `mobile/`) | Result |
| --- | --- |
| `npm ci --ignore-scripts` | Install; run it in the root first |
| `npm run dev` | Development server on 5174, with its own storage |
| `npm run build` | Web build into `../dist/m`. Run it after the root build, which empties `dist` |
| `npm run sync` | Build for the phone apps into `www` and copy it into `android/` and `ios/` (the Capacitor command line needs Node 24) |

- **One vault, two apps.** The web build is served at `/m/` on the same origin, so it uses the same IndexedDB database, the same `moliya-vault-session` lock and the same settings. Nothing is migrated. Both apps must therefore write the same formats, which they do by calling the same services; never write to storage from `mobile/`.
- **The phone apps have their own origin**, so their own empty vault. A backup brings a vault in or out, and the copies change separately from then on. The build flag `__NATIVE__` marks them: files go through the share sheet (`core/deliver.ts`), rates come from `https://jaybi.uz/`, and there is no isolation worker.
- **Reads and writes** go through `Vault.read(fn, locked)` and `vault.session.run(fn, { dirty: true })`. Safes go through `Safes.watch` and `Safes.withKeyring`.
- **Texts** come from the shared catalogs. The few that only this app has are in `core/mobile-messages.ts`, in all four languages.
- **Navigation rules** are one pure function, `placeFor` (`core/navigation.ts`).
- **The same CSP and Trusted Types policy** apply, so no inline styles: bind classes, not `[style]`.
- **Not in the mobile version yet**: people and groups, vault settings, the audit log, exports, the health check, help, the sign-in check's setup, safe preferences, moving items between safes, deleting a safe or emptying the trash. Anything under `/app` that it does not have leads to **More**, which links to the full version.

## Threat model

Jaybi has no server, so every defence runs in the browser or in the data format. Know which attacker each one is for before changing it.

**Assets**: the ledger (the decrypted database), each person's private safes, each person's sign-in check secret, the stored vault and its earlier copies in IndexedDB, and backup files. Emails are not secret: they are plaintext in the envelope.

**Anyone can create a vault.** First-run setup only creates a new, empty vault in that visitor's own browser. It exposes nobody's data, and no gate in the JavaScript could stop it, so none is attempted. Joining an existing vault needs a password or a one-time code.

| Attacker | What protects | What does not |
| --- | --- | --- |
| Someone with a copied backup or IndexedDB record (a stolen laptop, a leaked file, a removed member with an old copy) | AES-256-GCM, Argon2id (64 MiB, 3 passes) per sealed identity with per-person keys or PBKDF2-SHA-256 at 600,000 iterations per wrap in a 1.x vault, and the password policy (12+ characters, blocklist). Private safes need the owner's password or recovery code. Invite and reset codes carry 135 random bits | They can guess passwords offline as fast as their hardware allows; the in-app throttle and the sign-in check do not apply. A short or reused password falls. Expiry, revocation, and one-time use of codes are app checks: a copy made while a code was open plus the code opens that copy. With per-person keys, removing someone who held the vault key makes a new one, but a new password keeps a person's keys and a new code for someone who stays makes no new vault key; in a 1.x vault the key never rotates, so an old password or code opens later copies too (known gap 1) |
| Someone who knows or guesses a password and uses the normal app on the device | The attempt throttle (5 free failures per email, 20 per scope, then 30 s doubling to 15 min), the failed-attempts banner and audit entry, and the optional sign-in check | Anyone with developer tools can clear `moliya.guard.v1` or skip the sign-in check, because both run after or beside decryption in their own browser |
| A shoulder-surfer or someone at an unattended, unlocked device | The idle lock (5 to 60 minutes, checked again when the tab becomes visible), locking on refresh or close, safes locking with the vault and on **Lock safes**, re-entry of the password for dangerous actions, masked card numbers | Anything done while the vault is open. There is no re-authentication for ledger edits |
| Another page on the same origin (anything else ever served on `jaybi.uz`; for vaults still stored at the old address, any GitHub Pages site under `kool277.github.io`) | The dedicated origin: since 1.3.0 `jaybi.uz` serves nothing but Jaybi. Nothing in the app itself. The data stays encrypted at rest | Such a page can read the stored ciphertext and emails, delete or replace the vault and its earlier copies, unregister the isolation service worker, and script the app's windows. Keep `jaybi.uz` free of other content; see the [DevOps guide](devops-guide.md#origin-and-storage-isolation) |
| A malicious backup file (sent to an Admin to import) | The device budget checked before reading, a 1 MiB cap on everything but the ciphertext, strict base64, safe JSON parsing, envelope caps, the 2,000,000-iteration KDF ceiling, SQLite defensive mode with `trusted_schema` off and no `ATTACH`, the schema allowlist, `quick_check`, receipts never rendered except raster images, and the password plus vault-name confirmation before replacing a vault. The replaced vault is kept as an earlier copy with an audit entry | A backup is a whole vault. Whoever made it chose its people and passwords; importing it trusts them |
| Cross-site scripting | React escaping, no `innerHTML` or `dangerouslySetInnerHTML`, a strict CSP (`default-src 'none'`, `script-src 'self' 'wasm-unsafe-eval'`, `style-src 'self'`), Trusted Types with a `default` policy that allows only the isolation service worker and Argon2id worker URLs, receipts shown only as raster images and otherwise only downloaded | Script running in the page sees everything the unlocked session sees, including the extractable vault key and typed passwords |
| Clickjacking and framing | The frame guard in `main.tsx`; storage partitioning in current browsers gives a cross-site frame an empty vault anyway | `frame-ancestors` needs a real header; see the [DevOps guide](devops-guide.md#content-security-policy) |
| Supply chain (npm packages, GitHub Actions) | A committed lock file with integrity hashes, `npm ci --ignore-scripts`, `npm audit signatures`, SHA-pinned actions, Dependabot with a 7-day cooldown, CODEOWNERS on key paths, CodeQL | A malicious release of a direct dependency that passes review would run with full access to the unlocked vault |
| A compromised device, OS, or browser extension | Nothing | Out of scope. It can read memory and keystrokes |
| DDoS against the host | Nothing in the app. Data never leaves the device, so an outage cannot touch any vault | Availability. The app cannot load while the host is down |

Rules that follow from this:

- Never describe the throttle or the sign-in check as encryption or as protection for backups. The password and its KDF are the only defence against offline guessing.
- Never store, log, audit, or put in a URL that stays in history any code, password, TOTP secret, or recovery code. Grants store only a verifier; the sign-in check stores only an encrypted secret and HMAC hashes.
- Treat every imported byte as hostile: go through `parseBackupText`, the envelope readers, `openRecordDatabase`, and the limits in `src/lib/limits.ts`.
- Anything that adds a script, style, frame, or network destination must keep the production build free of CSP and Trusted Types violations (`npm run test:e2e:preview` checks this).

## Project layout

```text
.github/workflows/             ci.yml (checks), deploy.yml (main → Pages), release.yml (tags), mobile.yml (Android and iPhone test builds), codeql.yml, fx-rates.yml (rates)
.github/dependabot.yml         weekly npm and Actions updates, 7-day cooldown
.github/CODEOWNERS             owner review for crypto, db, rbac, auth, audit, grants, users, safes, exports, entry/redirects, rates job, public/, CI
index.html                     loads coi-config.js and coi-serviceworker.js before the app
public/coi-config.js           frame flag, Trusted Types default policy, coi-serviceworker options
public/coi-serviceworker.js    vendored v0.1.7 (MIT), not bundled
src/
  App.tsx, main.tsx, index.css main.tsx also holds the frame guard
  components/                  pages and UI pieces; safes/, admin/, auth/, and account/ hold feature pages
  context/                     Vault, Safe, I18n, Theme, Period providers
  crypto/                      Web Crypto wrappers (vault, private safes, codes and sign-in check), byte helpers
  db/                          versions, envelope, IndexedDB, migrations, audit chain, SQLite wrapper, seed
  health/                      health check facts, evaluation, and report
  domain/                      shared types, error classes, safes, cards, subscriptions, item validation; fx.ts (rates, validation, conversion)
  i18n/                        en, ru, uz-Latn, uz-Cyrl dictionaries
  lib/                         money, decimal, dates, version, updates, persistence, session lock, sha256, clipboard, errors,
                               limits, safe-json, email, password policy and blocklist, throttle, idle, safe session, access codes,
                               TOTP, QR, receipts, countdown
  rbac/                        permissions
  services/                    business logic
  session/                     the open vault, saving, locking and sign-in, shared by both apps
mobile/                        the mobile version (Angular) and its Android and iPhone projects; see Mobile version
tests/
  fixtures/backups/            golden backups from every release (immutable, SHA-256 pinned)
  fixtures/fx/                 recorded CBU, ECB, BOI, and Bank of Russia responses and the snapshot they produce
  support/                     fixture helpers shared by tests; access.ts builds a household for code and sign-in check tests
  unit/                        Vitest
  e2e/                         Playwright
tools/
  build-info.ts                version, commit, and build date for the bundle
  help-markdown.ts             parses the user guides for in-app help
  fetch-rates.ts               exchange-rate publisher (npm run rates:fetch)
  fx-sources.ts                CBU, ECB, BOI, and Bank of Russia URLs and parsers
  fixtures/<version>/          generators that produced each fixture set
  moliya-decrypt.mjs           dependency-free recovery CLI
```

## Conventions

- Keep crypto, db, rbac, and services free of React so they stay testable in Node.
- Every write goes through a service that checks permission and group scope, and writes an audit entry in the same transaction.
- Call writes from the UI through `run(..., { dirty: true })`. Never touch `vault.db` directly from a component.
- All user-visible text goes through `t()`. Add the English key first, then the other three.
- Give interactive elements a `data-testid` when tests need them.
- Comments only for constraints the code cannot show.
- Private safe secrets (card numbers, CVVs, names, notes, recovery codes, passwords) never go into URLs, `document.title`, `title` or `aria-label` attributes, `data-*` attributes (test ids included), `console` calls, error messages, the save-state label, or local storage. Errors from safe crypto are bare codes. `safes.lifecycle.test.ts` fails on any `console` call in safe services, crypto, domain, or components.
- Every input in a safe form has `autoComplete="off" spellCheck={false} autoCorrect="off" autoCapitalize="off"`, so browsers neither save the value nor send it to a cloud spell checker. The CVV uses `type="password"`. Note bodies render as plain text, and subscription links only for `https:` and `http:` URLs.
- Show card numbers masked (`maskPan`, last four digits only) unless the owner reveals them after recent authentication.
- Invite and reset codes, TOTP secrets, and recovery codes follow the same rules as safe secrets: they are shown once, never stored in plain form, never audited, and never logged. Audit entries for codes carry the email, role, group, and expiry only.
- Take every size cap from `src/lib/limits.ts`, and give inputs a matching `maxLength`. Parse any JSON that came from outside the app with `parseJsonSafely`.
- New passwords go through `assertNewPassword` with the email and vault name as context. Never reject an existing password at sign-in because it fails the current policy; nudge instead.
- Run `npm test`, `npm run build`, and `npm run test:e2e` before pushing. CI runs all three.

## Common tasks

### Add a translated string

1. Add the key to `src/i18n/en.ts`.
2. `npx tsc --noEmit` now fails for the other three files. Add the translations there.
3. `tests/unit/i18n.test.ts` checks that all four locales have identical keys and no empty values, including the lazily loaded `export.*` and `table.*` strings. Table strings go in `src/i18n/table/<locale>.ts`, export strings in `src/i18n/export/<locale>.ts`.

### Add a page

1. Create the component in `src/components/`.
2. Add a route under `/app` in `src/App.tsx`.
3. Add a navigation entry in `AppShell.tsx` with the permission it needs, and an icon from `lucide-react`.
4. Guard the page itself with `canUser` and the service calls with permission checks.

### Add a service write

```ts
export function renameGroup(vault: OpenVault, groupId: number, name: string): void {
  if (!canUser(vault.user, Permission.MANAGE_GROUPS)) throw new ForbiddenError()
  const trimmed = name.trim()
  if (!trimmed) throw new ValidationError('REQUIRED')
  vault.db.withTransaction(() => {
    vault.db.exec('UPDATE groups SET name = ? WHERE id = ?', [trimmed, groupId])
    writeAudit(vault.db, vault.user.id, 'GROUP_RENAMED', 'group', String(groupId), { name: trimmed })
  })
}
```

Then call it from the UI with `run((vault) => renameGroup(vault, id, name), { dirty: true })`, and add `audit.actions.GROUP_RENAMED` to all four dictionaries. Add the action to `AUDIT_POLICY` in `src/rbac/audit-policy.ts` with the permission the service checks (here `MANAGE_GROUPS`), and the same rule to the recovery tool's copy in `tools/moliya-decrypt.mjs`; `audit-policy.test.ts` fails until both list it.

### Change the schema

1. Add `src/db/migrations/000N-short-name.ts` (or `.sql` imported with `?raw`) and append `{ version: N, name, up }` to `MIGRATIONS`. Never edit a released migration.
2. Bump `SCHEMA_VERSION` in `src/db/versions.ts`. `assertMigrationsMatchSchemaVersion` and the migrations test fail if they disagree.
3. Each migration runs in its own transaction with foreign keys off, followed by `PRAGMA foreign_key_check`, `user_version`, and a `schema_migrations` row. Throw to abort: that migration rolls back, the stored encrypted record is never touched (migrations run on the in-memory copy), and the user sees `MIGRATION_FAILED`. `PRAGMA quick_check` runs after the last step.
4. Prefer `CHECK` constraints over `STRICT` tables so older SQLite tools can still read exported files.
5. Create every table, index, trigger, and view in a migration. `assertKnownSchema` builds the expected schema by running the migrations on an empty database, so anything created elsewhere makes every vault fail with `SCHEMA_UNKNOWN`. If the new tables hold password-derived or secret material, also remove it in `exportPlainDatabase` and in the CLI's `scrub`.
6. Add tests in `tests/unit/migrations.test.ts` against the previous version's fixtures, then follow [Changing a format](data-format.md#changing-a-format) for the release fixture.

### Add an exchange-rate pair

1. Add the quote currency to `FX_QUOTES`, `FX_MINOR_UNITS`, `FX_BOUNDS`, and `FX_DIRECTIONS` in `src/domain/fx.ts`, and `fx.currencies` in all four dictionaries.
2. Parse it in `tools/fx-sources.ts` and choose its primary source, fallbacks, and cross-check in `tools/fetch-rates.ts`. Prefer the issuing central bank; check its CORS and licence terms even though the job runs server-side.
3. Record fresh responses with `npm run rates:fetch -- --out <dir>` (the raw bytes land in `<dir>/archive/<date>/`), copy them to `tests/fixtures/fx`, and regenerate `snapshot.json` with `--replay tests/fixtures/fx --now <fetch time>`.
4. Changing the shape of a quote means a new `FX_SCHEMA` and cache key. Old builds reject the new file and keep showing their cached rates as stale.

### Update the user guide or its screenshots

1. Edit `docs/user-guide.md`, then the same lines in `docs/ru/`, `docs/uz-Latn/`, and `docs/uz-Cyrl/`. Keep the `<a id>` anchors and picture names identical; quote buttons and messages exactly as each language's dictionary has them.
2. Pictures come from `tests/e2e/docs-screenshots.spec.ts`, which builds a demo vault in each language and saves WebP files to `docs/images/<locale>/`. Run it against the production build, twice when pictures are new, so the help page shown in the screenshots has its own pictures:

   ```bash
   E2E_TARGET=preview DOCS_SCREENS=1 npx playwright test tests/e2e/docs-screenshots.spec.ts
   ```

   `DOCS_LOCALES=en,ru` limits it to some languages.
3. `npx vitest run tests/unit/help-guides.test.ts` checks the anchors, links, pictures, and the Uzbek Latin apostrophes in all four guides.

### Change the storage or backup format

Bump `RECORD_VERSION` or `BACKUP_VERSION`, add a new branch in `src/db/envelope.ts` while keeping every existing one, rename or add a field that older builds will fail on rather than misread, update [data-format.md](data-format.md), and add a fixture from the release.

## Tests

- **Unit** (`tests/unit`, Node environment, real `crypto.subtle`, the Node build of sqlite-wasm through `resolve.conditions`):
  - `fixtures.test.ts`: every golden backup in `tests/fixtures/backups` opens for every person with exact records, totals, and an intact audit chain; survives upgrade, re-seal, and a new backup; and 1.0.0's IndexedDB record re-exports byte for byte. For `v3/safes-household` it also opens each person's private safes (the stale Viewer through the previous password and the recovery code) with exact items and subscription totals, and checks nobody else can unwrap them. For `v4/access-household` it checks that opening ends the expired invite, that used, revoked, and expired codes are refused (and a clock set back gives `CLOCK_BEHIND`), and that the stored authenticator secret and recovery codes pass the sign-in check once each. Fails if a fixture changes or a format version has no fixture.
  - `migrations.test.ts`: 1.0.0 detection, float-to-minor conversion, the 1.1.0 → 1.2.0 upgrade (safe tables, blanked `password_hash`), identical schema for upgraded and new databases, append-only audit log, full rollback of a failing migration, refusal of newer schemas.
  - `safe-crypto.test.ts`: 256-byte padding and the size limit, equal ciphertext sizes for a card and a short note, failure on a wrong key, any changed AAD part, or a flipped bit, AAD-bound key wraps, separation of the personal KEK from the vault KEK and the verifier, and recovery code formatting and parsing.
  - `safes.service.test.ts`: setup and every item kind through seal and unlock, validation and revisions, order, default, archive, encrypted preferences, trash rules and 30-day expiry, move and copy re-encryption, key rotation (trashed items included), password-each-time safes, and the safe limit.
  - `safes.password.test.ts`: rewrap on a password change, recovery after an admin reset with the previous password or the recovery code, adding and replacing a recovery code, losing both and resetting, refusal of a wrap forged under the temporary password, and forced password change for Admin-created accounts.
  - `safes.isolation.test.ts`: no plaintext secret anywhere in the decrypted database, an Admin with the full database cannot open another person's safes, the verifier is not key material, rows swapped between users fail, and no safe activity in the shared audit log.
  - `safes.lifecycle.test.ts`: removing a person shreds their safe rows, safes survive a backup round trip, and no `console` calls in safe code.
  - `cards.test.ts` and `subscriptions.test.ts`: Luhn, brand ranges, strict and lenient Luhn, masking, expiry boundaries, card validation (optional CVV, no PIN); monthly and yearly normalisation with half-even rounding, month-end renewals, per-currency totals, and subscription validation.
  - `envelope.test.ts`: version 1 and 2 records and backups, KDF bounds, tamper cases, newer-format refusal.
  - `money.test.ts`: parsing, legacy conversion, formatting, percentages.
  - `archival.test.ts`: SHA-256 against Node, audit tamper detection, update detection.
  - `export-formats.test.ts`, `export-crypto.test.ts`, `export-rules.test.ts`: every export format read back (CSV parse, JSON and JSON Lines against the published schemas and a golden snapshot in `tests/fixtures/exports/v1`, XLSX via `read-excel-file` in two time zones, PDF text via `unpdf`), the secrets and safes sentinel test, AES ZIP and SQLCipher 4 (a deterministic file with a committed SHA-256, opened with `better-sqlite3-multiple-ciphers`), scope and RBAC, password and file-name rules. The `sqlcipher` and `7z`/`7zz` interop checks run only when those programs are installed.
  - `decrypt-cli.test.ts`: the recovery CLI against every fixture, including removal of password material, safe rows, `user_totp` rows, and code verifiers, `--keep-keys` keeping the still-encrypted rows, and `--list` showing pending codes without ever printing a code.
  - `access-code.test.ts`: 135-bit codes, uniqueness, normalisation, and that the check symbol catches every single-character typo and adjacent transposition.
  - `grants.service.test.ts`: invites and reset codes (every validity, the 24-hour default, one open code per email, the 20 and 64 caps, stopping the old password, replacement, revocation, the clock floor, permissions), and that only verifiers are stored and codes never reach the audit log. `grants.users.test.ts`: how creating, resetting, and removing people interacts with open codes and the sign-in check, the plaintext export, and the schema 3 → 4 upgrade.
  - `totp.test.ts` and `totp.service.test.ts`: RFC 4226 and RFC 6238 test vectors, base32, the `otpauth` URI, setup, one use per step, recovery codes used once, Admin clear, and re-sealing on a password change. `qr.test.ts`: QR encoding against pinned matrices.
  - `throttle.test.ts`: the backoff schedule with a fake clock, the per-scope and global counters, 24-hour expiry, clock rollback, persistence, and the 64-entry cap.
  - `password-policy.test.ts`, `email.test.ts`, `regex-safety.test.ts`: the password rules and blocklist, email validation and its length cap, and that patterns stay fast on hostile input.
  - `limits.test.ts`: pinned caps, `parseJsonSafely` (size, depth, prototype keys), and the envelope caps. `receipt.test.ts`: receipt form, size, names, the admin policy, and which receipts may be shown. `csv.test.ts`: the widened formula guard.
  - `sqlite-hardening.test.ts`: `ATTACH` refused, the 16 MiB value limit, defensive mode, `vacuum()`, and the schema allowlist (unknown, missing, or changed objects, and every fixture accepted as stored and upgraded).
  - `health.test.ts`: every check's evaluation from fixed facts, admin-only rows hidden from other roles, the audit chain and head from a real vault (including a tampered one), and a report with no emails or names. `help-guides.test.ts`: the guide parser and all four guides (see [Update the user guide](#update-the-user-guide-or-its-screenshots)).
  - `i18n-security.test.ts`: every security error and audit label translated in all four locales, and the Uzbek Latin apostrophes (`ʻ` U+02BB, `ʼ` U+02BC).
  - `crypto.service.test.ts`, `rbac.test.ts`, `i18n.test.ts`, `dates.test.ts`, `vault.test.ts`, `settings.test.ts`: primitives, permissions, locale parity, periods, the full vault flow, and settings.
  - `decimal.test.ts`: parsing, arithmetic, half-even ties, and thousands of random divisions checked against exact rational bounds.
  - `fx.test.ts`, `fx.service.test.ts`: snapshot validation and tamper cases, staleness across weekends, conversions to minor units, display rates, cache, and rollback protection.
  - `fx-sources.test.ts`, `fetch-rates.test.ts`: parsers against the recorded responses in `tests/fixtures/fx`, a byte-for-byte reproduction of `snapshot.json`, fallbacks, carry-forward, cross-check and jump failures, and the CLI's files and exit codes.
  - `fx-exactness.test.ts`: no floating-point calls in the exchange-rate code, and `.ts` import specifiers in the modules Node runs.
  - `idle.test.ts`: `watchIdle` (fires once, checks when a background tab becomes visible, ignores short trips to another tab), `readIdleMinutes`, the `SafeSession`, and that safes stay open past their old 1–5 minute timer and through a hidden tab and lock with the vault's idle lock.
  - `table-model.test.ts`, `table-prefs.test.ts`: folding for search, typed and stable sorting, filters, paging, and stored layouts that are validated against the current columns. `export-view.test.ts`: the table export's permission map, cell checks, formats, and audit entry. `audit-list.test.ts`: the default of 200 entries, up to 10,000 for the audit page, and clamped limits. `dashboard-group.test.ts`: the dashboard group filter and its scoping.
  - `group-summary.test.ts`: per-group and per-currency totals, period bounds, exact sums beyond 2^53, edits and deletions, and scoping for Managers and Viewers. `ledger-link.test.ts`: the ledger link and the `group` values it refuses. `fx-trend.test.ts`: rate change direction, colors, arrows, and hidden labels.
  - `hosting.test.ts` and `origin-move.test.ts`: `public/CNAME` is exactly `jaybi.uz`, `deploy.yml` never uses the `cname:` input and reads `CNAME` from `gh-pages`, nothing served links to the old address, and the moving notice appears only on `kool277.github.io`.
- **End to end** (Chromium). CI runs the suite twice: against the default build, whose setup creates vaults with per-person keys, and against one built with `VITE_V2_KEYS=0`, whose setup creates 1.x vaults again, as every vault set up before 2.0 stays until an admin upgrades it (`VITE_V2_KEYS=0 npm run test:e2e:preview` runs that pass locally). `tests/support/keys.ts` tells the tests which build runs (`KEYS_BUILD`), puts away the founder key shown after setup, confirms the founder key in a new browser and says "Not now" to the upgrade offer; `tests/support/people.ts` invites someone and joins with the code, which works in both kinds of vault. A test about one kind of vault skips itself against the other build.
  - `vault.spec.ts`: setup, records, dashboard and charts, language and theme, settings and categories, sidebar, roles, and backup export and import.
  - `export.spec.ts`: an Admin downloads every format (encrypted and plain) and each file is parsed on the Node side; plain export needs the confirmation; export libraries are not requested before the first export; a Manager cannot reach exports; the audit log shows "Data exported".
  - `upgrade.spec.ts`: a real 1.0.0 IndexedDB record upgraded in the browser (records, totals, stored format, archive download), a 1.0.0 backup import, refusal of a newer or damaged record, the single-session lock, and no CSP violations in preview mode.
  - `safes.spec.ts`: cards, subscriptions, and notes in a private safe with masked secrets, safes that stay open through inactivity shorter than the vault's idle time and a hidden tab and lock with the vault, recovery after a reset with the recovery code, with the previous password in a 1.x vault, and safes that stay closed after a new code without a recovery code in one with per-person keys.
  - `user-admin.spec.ts`: adding, editing, bulk-changing, suspending, reactivating and deleting people, with temporary passwords in a 1.x vault and with invites, a new household key and a new code in one with per-person keys; a Manager only reads.
  - `security.spec.ts`: joining with an invite code (and a second use refused), an expired code, the sign-in lockout and countdown, the sign-in check with recovery codes, a reset code that stops the old password, replacing a vault (password and vault name), the idle lock and its notice on the sign-in screen, an oversized import, the register page without a vault, the frame guard under a cross-origin parent, and the production CSP with Trusted Types and no violations.
  - `exchange-rates.spec.ts`: the six directions, the converter, stale badges, error, retry, offline and cached states, tampered snapshots, and a 360px layout, with `rates/latest.json` served by `page.route`.
  - `move.spec.ts`: with `window.__jaybiHostname` set, the old address shows the moving notice and backup download, other addresses show none, and `jaybi.uz` points people with an old vault to the import.
  - `brand.spec.ts`: the Jaybi name and the Arabic mark on the sign-in screens and in the sidebar.
  - `datatables.spec.ts`: ledger sort, search, hidden columns, inline edit, and current-view export; admin table actions; the dashboard group filter for an Admin and a Manager.
  - `health-help.spec.ts`: the health check before sign-in, as an Admin (admin rows, copied report without personal data, run again, fix links) and as a Viewer (no admin rows); help search, the header **?** and page help links, in-app buttons, every language with its pictures; no CSP or Trusted Types violations. `docs-screenshots.spec.ts` only runs with `DOCS_SCREENS=1`.
  - `group-summary.spec.ts`: the Groups table's per-currency figures, sorting by net, the totals strip, period changes, the link from a group to its filtered ledger (an unknown or foreign group id is ignored), and a Manager seeing only their own group.

- **Per-person keys (2.0)**:
  - `v2-crypto.test.ts`: JCS against RFC 8785, Argon2id against Node at the default parameters and the bounds, the Worker's message checks, identity blobs, ECIES wraps, invite keys, signatures, and suite detection. `roster.test.ts`: the chain, bindings and their proofs, the effective roster, and the next version an admin signs. `keys-header.test.ts`: the record 3 header shape.
  - `chunks.test.ts`: the chunked body at several chunk sizes, changed-chunk saves, every tamper case of design 3.9 refused before SQLite opens, backup 3 written and streamed, the sweep with archives, and the stored vault downloaded without its codes when it cannot be opened.
  - `v2-vault.test.ts` and `v2-review.test.ts`: setup, sign-in with the checks of design 3.8, invites folded into the roster, suspension and re-invites, password changes, backups, the founder upgrade, and the defects found in review.
  - `v2-rotation.test.ts`: a new epoch when someone who held the key leaves (and none for anyone else), revoked and new codes, a member who redeemed but was not folded in yet, one epoch for several removals, the rotation archive and the purge of older ones, a seal that was never stored, removals during a save, and reactivation. `v2-restore.test.ts`: a backup restored only after the sign-in checks, the people removed since taken out again from the kept roster tail, and a tail that is missing or edited. `v2-personal-keys.test.ts`: safes and the sign-in check keyed from the identity, through a new password, a new invite and the founder upgrade. They mock `ARGON2_DEFAULT` down to the smallest parameters the readers accept. `decrypt-v3.test.ts`: the recovery tool on format 3 (skipped below Node 24.7).
  - `v2-audit.test.ts`: signed audit entries through a whole household (invites redeemed before and after they are folded in, a binding dropped by a new code, a removal, an admin who steps down, the founder upgrade, a restored older backup, an older copy opened anyway, writes during a save, the open session's pending entries), every tamper case of design 8.2, the browser's checkpoint, and the Health row. `audit-policy.test.ts`: the role table against the audit labels, the actions the source writes, the role permissions and the recovery tool's copy.
  - `keys.spec.ts` (skipped against a build with `VITE_V2_KEYS=0`): setup, an invite and a first sign-in elsewhere that compares the founder key, a blocked sign-in that still downloads the vault, a suspension that makes a new household key, restoring a backup from before a removal, the founder upgrade, a browser without the suite, an upgrade that cannot be saved, the Audit page's signatures and the Health row, and the warning when signatures this browser saw are gone, until an admin accepts the log.
  - `tests/bench/` is not a test: `npm run bench` opens a page on the dev server that times Argon2id, the key operations, the roster check, signing and checking an audit log, and the chunked saves on that device (design section 7).

Test helpers for safes (a household vault with an Admin and a Manager, sample card, subscription, and note, and byte search for plaintext leaks) are in `tests/support/safes.ts`, and for codes and the sign-in check in `tests/support/access.ts`. The v3 fixture was produced by `tools/fixtures/v3/generate.gen.ts` with 1.2.0, the v4 fixture by `tools/fixtures/v4/generate.gen.ts` with 1.3.0, the v5 fixture (per-person keys, record 3, a new household key after a suspension, a body in 16 KiB chunks) by `tools/fixtures/v5/generate.gen.ts` with 2.0.0-beta.1, the signed v5 fixture (an upgraded 1.x vault with signed audit entries) by `tools/fixtures/v5/signed-household.gen.ts` with 2.0.0-rc.1, and the same household with a list of people that anchors the log by `tools/fixtures/v5/anchored-household.gen.ts` with 2.0.0-rc.2; each adds its lines to the folder's `SHA256SUMS`.

Each Playwright test gets a fresh browser context, so IndexedDB starts empty. The warning "localStorage is not available" during unit tests comes from Node and is harmless.

## Known gaps and next steps

Roughly in priority order:

1. **Vault key rotation in 1.x vaults and on demand.** With per-person keys a removal of someone who held the key makes a new one (2.0). A 1.x vault never rotates until an admin upgrades it, and a new code for someone who stays, or a password change, rotates nothing: a person whose password leaked together with an old copy needs a suspension and reactivation. A rotation on demand, and rewriting a person's sealed identity in this browser's earlier copies when their password changes, are still open.
2. **Soft delete and corrections.** Records are hard-deleted; the audit log keeps the full snapshot. Accounting-style reversing entries or a `deleted_at` column would make history visible in the ledger itself.
3. **UI for existing services**: change a user's role or group (`updateUser` exists) and rename groups.
4. **Private safes follow-ups**: decryption of safes in `tools/moliya-decrypt.mjs` for the owner; an encrypted per-safe manifest so deleted or rolled-back rows are detected; rotating the personal key (for example after the recovery code was used); a way to delete earlier copies kept in the browser, so shredded data can be removed sooner.
5. **Cryptographic group isolation**, if groups must be hidden from each other. This needs per-group keys or separate vaults.
6. **Receipts outside the database.** Images are stored as data URLs inside SQLite, and the whole database is re-encrypted on every save.
7. **Mixed-currency totals.** Official rates are now on the dashboard, but totals are still per currency. If conversion is ever needed, store the rate, its date, and its source with each converted figure; never convert silently. KRW and ILS as ledger currencies need a vault migration.
8. **Offline support**: a caching service worker that coexists with `coi-serviceworker`. The packaged phone apps work offline; the site, `/m/` included, does not.
9. **Multi-device sync.** Out of scope for a serverless design today. Any future sync must merge, not overwrite.
10. **Throttle private safes.** The `safe` throttle scope exists but opening safes is not throttled yet.
11. **A second factor that adds encryption.** WebAuthn with the PRF extension could let a security key contribute to the key. Passkeys are bound to the host name, so they would tie each vault to `jaybi.uz`; the app has had that dedicated origin since 1.3.0.
12. **Recovery from a vault that cannot be opened.** When the stored vault is damaged (or fails the schema check after a bad import), nobody can sign in to replace it, and first-run import refuses while any vault exists. Today the only way out is clearing the site's data in the browser. An import option on the error screen would help.
13. **Streaming in the recovery tool.** Record 3 (2.0) stores the body in sealed 1 MiB chunks and saves only the chunks that changed, so Chromium's 126 MiB cap applies only to 1.x vaults (section 3.9 of [the 2.0 design](design/v2.0-key-redesign.md#39-chunked-body-record-3)). The recovery tool still reads a backup as one string (at most about 380 MiB of vault) and should stream it like `backup-reader.ts`.
14. **The first download** is about 14 KB gzipped larger than 1.7.5's, because reading any stored vault goes through the record 3 parser; splitting it out was deferred to after 2.0.0.
15. **Trimming the signed list of people.** Each roster version keeps every removed person and expired invite, and the stored document is capped at 262,144 characters.
16. **Argon2id on phones.** 2.0.0 was released without measuring the bench on a phone ([design section 7](design/v2.0-key-redesign.md#7-performance-estimate)); the estimate for a mid-range phone is 0.6-1.2 s per sign-in, and a 2 GB phone may fail to set aside 64 MiB. Run `npm run bench` on one and record it. The parameters are stored with each identity and 2.0.0 already reads identities sealed with as little as 19 MiB and 2 passes (`ARGON2_BOUNDS`), so a lower default needs no format change, but it is weaker for everyone who uses it.
17. **Finishing the move to Angular**: the pages listed under [Mobile version](#mobile-version), then wider screens, before the React app can be retired.
