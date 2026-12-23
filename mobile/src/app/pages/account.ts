import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { RouterLink } from '@angular/router'
import { ValidationError } from '@core/domain/errors'
import type { MessageKey } from '@core/i18n'
import { IDLE_CHOICES, isIdleMinutes, type IdleMinutes } from '@core/lib/idle'
import { changeOwnPassword } from '@core/services/account.service'
import { createRecoveryCode } from '@core/services/safe.service'
import { I18n } from '../core/i18n'
import { Safes } from '../core/safes'
import { Vault } from '../core/vault'
import { RecoveryCode } from '../safes/gate'
import { BackLink } from '../ui/back-link'
import { ErrorNote, Fingerprint } from '../ui/bits'
import { Button, Field } from '../ui/controls'

@Component({
  selector: 'jb-account',
  imports: [BackLink, Button, ErrorNote, Field, Fingerprint, FormsModule, RecoveryCode, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="grid grid-cols-1 gap-4" data-testid="account-page">
    @if (!forced()) {
      <jb-back to="/app/more" [label]="i18n.m('more')" />
    }
    <div>
      <h1 class="font-display text-3xl">{{ t('account.title') }}</h1>
      <p class="mt-1 break-all text-sm text-muted">{{ vault.user()?.email }}</p>
    </div>
    @if (forced()) {
      <p role="note" data-testid="must-change-banner" class="rounded-2xl bg-brass-soft px-4 py-3 text-sm">{{ t('account.mustChange') }}</p>
    }
    <form class="grid gap-4 rounded-[20px] bg-card p-4 shadow-card" data-testid="change-password" (ngSubmit)="change()">
      <h2 class="font-display text-xl">{{ t('account.changePassword') }}</h2>
      <label class="block">
        <span class="mb-1.5 block text-sm font-medium">{{ t('account.currentPassword') }}</span>
        <input jbField data-testid="account-current" name="current" type="password" autocomplete="current-password" required [(ngModel)]="current" />
      </label>
      <label class="block">
        <span class="mb-1.5 block text-sm font-medium">{{ t('account.newPassword') }}</span>
        <input jbField data-testid="account-new" name="next" type="password" autocomplete="new-password" required [(ngModel)]="next" />
        <span class="mt-1 block text-xs text-muted">{{ t('security.passwordHint') }}</span>
      </label>
      <label class="block">
        <span class="mb-1.5 block text-sm font-medium">{{ t('account.confirmPassword') }}</span>
        <input jbField data-testid="account-confirm" name="confirm" type="password" autocomplete="new-password" required [(ngModel)]="confirm" />
      </label>
      <jb-error [error]="error()" [own]="true" />
      @if (done()) {
        <p role="status" data-testid="form-success" class="rounded-xl bg-rise/10 px-3 py-2 text-sm text-rise">{{ t('account.changed') }}</p>
      }
      <button jbButton type="submit" data-testid="account-save" [disabled]="pending()">{{ pending() ? t('account.working') : t('account.save') }}</button>
    </form>
    @if (!forced()) {
      <section class="grid gap-3 rounded-[20px] bg-card p-4 shadow-card">
        <h2 class="font-display text-xl">{{ t('security.idleTitle') }}</h2>
        <p class="text-sm text-muted">{{ t('security.idleIntro') }}</p>
        <select jbField data-testid="idle-minutes" [attr.aria-label]="t('security.idleTitle')" (change)="setIdle($any($event.target).value)">
          @for (choice of idleChoices; track choice) {
            <option [value]="choice" [selected]="choice === vault.state().idleMinutes">{{ t(idleLabels[choice]) }}</option>
          }
        </select>
      </section>
      @if (code(); as shown) {
        <jb-recovery-code [code]="shown" (done)="code.set(null)" />
      } @else if (safeStatus()?.initialized) {
        <section class="grid grid-cols-1 gap-3 rounded-[20px] bg-card p-4 shadow-card">
          <h2 class="font-display text-xl">{{ t('account.recovery') }}</h2>
          <p data-testid="recovery-status" class="text-sm {{ safeStatus()?.hasRecovery ? 'text-muted' : 'text-clay-ink' }}">{{ t(safeStatus()?.hasRecovery ? 'account.recoveryHas' : 'account.recoveryNone') }}</p>
          @if (safes.keyring()) {
            <form class="grid gap-3" data-testid="recovery-create" (ngSubmit)="createCode()">
              <label class="block">
                <span class="mb-1.5 block text-sm font-medium">{{ t('login.password') }}</span>
                <input jbField data-testid="recovery-password" name="recoveryPassword" type="password" autocomplete="current-password" required [(ngModel)]="recoveryPassword" />
              </label>
              <jb-error [error]="recoveryError()" [own]="true" />
              <button jbButton="quiet" type="submit" data-testid="recovery-create-submit" [disabled]="pending()">{{ t(safeStatus()?.hasRecovery ? 'account.recoveryReplace' : 'account.recoveryCreate') }}</button>
            </form>
          } @else {
            <p class="text-sm text-muted">{{ t('account.safesPrefsLocked') }} <a routerLink="/app/safes" class="text-accent-ink">{{ t('safes.unlock') }}</a></p>
          }
        </section>
      }
      @if (vault.state().keysInfo; as keys) {
        @if (i18n.keysReady()) {
          <section class="grid gap-3 rounded-[20px] bg-card p-4 shadow-card">
            <h2 class="font-display text-xl">{{ t('keys.account.founder') }}</h2>
            @if (keys.founder) {
              <p class="text-sm">{{ t('keys.account.you') }}</p>
            }
            <p class="text-sm text-muted">{{ t('keys.account.help') }}</p>
            <jb-fingerprint [value]="keys.fingerprint" />
          </section>
        }
      }
    }
  </div>`,
})
export class Account {
  protected readonly vault = inject(Vault)
  protected readonly safes = inject(Safes)
  protected readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly idleChoices = IDLE_CHOICES
  protected readonly idleLabels: Record<IdleMinutes, MessageKey> = { 5: 'security.idle5', 15: 'security.idle15', 30: 'security.idle30', 60: 'security.idle60' }
  protected readonly forced = computed(() => this.vault.user()?.mustChangePassword === true)
  protected readonly current = signal('')
  protected readonly next = signal('')
  protected readonly confirm = signal('')
  protected readonly error = signal<unknown>(null)
  protected readonly done = signal(false)
  protected readonly pending = signal(false)

  protected readonly safeStatus = computed(() => this.safes.status())
  protected readonly recoveryPassword = signal('')
  protected readonly recoveryError = signal<unknown>(null)
  protected readonly code = signal<string | null>(null)

  protected async createCode(): Promise<void> {
    if (this.pending()) return
    this.pending.set(true)
    this.recoveryError.set(null)
    try {
      this.code.set(await this.safes.withKeyring((vault, keyring) => createRecoveryCode(vault, keyring, this.recoveryPassword()), { dirty: true }))
      this.recoveryPassword.set('')
    } catch (error) {
      this.recoveryError.set(error)
    } finally {
      this.pending.set(false)
    }
  }

  protected setIdle(value: string): void {
    const minutes = Number(value)
    if (isIdleMinutes(minutes)) this.vault.session.setIdleMinutes(minutes)
  }

  protected async change(): Promise<void> {
    this.error.set(null)
    this.done.set(false)
    if (this.next() !== this.confirm()) return this.error.set(new ValidationError('PASSWORD_MISMATCH'))
    this.pending.set(true)
    try {
      await this.vault.session.run((vault) => changeOwnPassword(vault, this.current(), this.next()), { dirty: true })
      this.vault.session.clearWeakPassword()
      for (const field of [this.current, this.next, this.confirm]) field.set('')
      this.done.set(true)
    } catch (error) {
      this.error.set(error)
    } finally {
      this.pending.set(false)
    }
  }
}
