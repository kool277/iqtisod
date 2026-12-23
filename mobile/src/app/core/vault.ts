import { Injectable, computed, signal } from '@angular/core'
import type { OpenVault } from '@core/domain/types'
import { canUser, type PermissionName } from '@core/rbac'
import { createVaultSession } from '@core/session/vault-session'

/** The shared vault session as signals. Reads go through {@link read}, writes through `session.run(…, { dirty: true })`. */
@Injectable({ providedIn: 'root' })
export class Vault {
  readonly session = createVaultSession()
  readonly state = signal(this.session.getState())
  readonly status = computed(() => this.state().status)
  readonly user = computed(() => this.state().user)
  readonly currency = computed(() => this.state().currency)
  readonly revision = computed(() => this.state().revision)

  constructor() {
    this.session.subscribe(() => this.state.set(this.session.getState()))
    this.session.start()
  }

  /** Reads the open vault, again after every change; `locked` is the answer while it is closed. */
  read<T>(fn: (vault: OpenVault) => T, locked: T): T {
    this.revision()
    return this.user() ? this.session.query(fn) : locked
  }

  can(permission: PermissionName): boolean {
    const user = this.user()
    return user !== null && canUser(user, permission)
  }
}
