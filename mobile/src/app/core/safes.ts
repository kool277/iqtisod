import { Injectable, effect, inject, signal, untracked } from '@angular/core'
import { SafeError } from '@core/domain/errors'
import type { OpenVault } from '@core/domain/types'
import { createSafeSession } from '@core/lib/safe-session'
import { getSafeStatus, type SafeKeyring } from '@core/services/safe.service'
import { Vault } from './vault'

export type SafeData<T> = { data: T | null; error: unknown }

/** The open safes' keys. Safes lock with the vault, so the vault's idle lock is also theirs. */
@Injectable({ providedIn: 'root' })
export class Safes {
  private readonly vault = inject(Vault)
  private readonly session = createSafeSession()
  readonly keyring = signal<SafeKeyring | null>(null)
  readonly previousUnlockAt = signal<string | null>(null)
  readonly version = signal(0)

  constructor() {
    effect(() => {
      const user = this.vault.user()
      untracked(() => {
        if (this.session.follow(user?.id ?? null, user?.mustChangePassword === true)) this.afterLock()
      })
    })
    window.addEventListener('pagehide', () => this.lock())
  }

  status() {
    this.version()
    return this.vault.read((vault) => getSafeStatus(vault), null)
  }

  adopt(keyring: SafeKeyring, previousUnlockAt: string | null): void {
    this.session.adopt(keyring)
    this.keyring.set(keyring)
    this.previousUnlockAt.set(previousUnlockAt)
    this.refresh()
  }

  lock(): void {
    if (this.session.lock()) this.afterLock()
  }

  refresh(): void {
    this.version.update((value) => value + 1)
  }

  async withKeyring<T>(fn: (vault: OpenVault, keyring: SafeKeyring) => Promise<T> | T, options?: { dirty?: boolean }): Promise<T> {
    const current = this.session.keyring
    if (!current) throw new SafeError('SAFES_LOCKED')
    try {
      return await this.vault.session.run((vault) => fn(vault, current), options)
    } catch (error) {
      if (error instanceof SafeError && error.code === 'SAFES_LOCKED') this.lock()
      throw error
    } finally {
      if (options?.dirty) this.refresh()
    }
  }

  /** Decrypted contents, loaded again after every change. Call it while a component is being created. */
  watch<T>(fn: (vault: OpenVault, keyring: SafeKeyring) => Promise<T>, deps: () => unknown = () => undefined) {
    const state = signal<SafeData<T>>({ data: null, error: null })
    effect((onCleanup) => {
      this.version()
      this.vault.revision()
      deps()
      if (!this.keyring()) {
        state.set({ data: null, error: null })
        return
      }
      let live = true
      onCleanup(() => (live = false))
      untracked(() => this.withKeyring(fn)).then(
        (data) => live && state.set({ data, error: null }),
        (error: unknown) => live && state.set({ data: null, error }),
      )
    })
    return state.asReadonly()
  }

  private afterLock(): void {
    this.keyring.set(null)
    this.previousUnlockAt.set(null)
    this.refresh()
  }
}
