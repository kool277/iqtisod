import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { RouterLink } from '@angular/router'
import { KeysBlockedError, ValidationError } from '@core/domain/errors'
import { readVaultCopy } from '@core/db/storage'
import { LIMITS } from '@core/lib/limits'
import { ThrottledError } from '@core/lib/throttle'
import { BACKUP_MIME, backupFileName, storedFileBlob } from '@core/services/backup.service'
import { deliverFile } from '../core/deliver'
import { I18n } from '../core/i18n'
import { Vault } from '../core/vault'
import { ErrorNote, Fingerprint, Throttled, countdown } from '../ui/bits'
import { Button, Field } from '../ui/controls'
import { PocketScene } from '../ui/pocket-scene'
import { AuthFrame } from './frame'

@Component({
  selector: 'jb-login',
  imports: [AuthFrame, Button, ErrorNote, Field, Fingerprint, FormsModule, PocketScene, RouterLink, Throttled],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<jb-auth-frame>
    @switch (vault.status()) {
      @case ('challenge') {
        <h1 class="mt-3 font-display text-3xl">{{ t('signInCheck.promptTitle') }}</h1>
        <p class="mt-2 text-sm text-muted">{{ t('signInCheck.prompt') }}</p>
        <form class="mt-6 grid gap-4" (ngSubmit)="verify()">
          <jb-error [error]="error()" />
          <jb-throttled [remaining]="wait.remaining()" />
          <label class="block">
            <span class="mb-1.5 block text-sm font-medium">{{ t('signInCheck.promptCode') }}</span>
            <input jbField data-testid="totp-code" name="code" class="font-mono tracking-widest" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="24" required [(ngModel)]="code" />
          </label>
          <button jbButton type="submit" data-testid="totp-submit" [disabled]="pending() || wait.remaining() > 0">{{ pending() ? t('signInCheck.working') : t('signInCheck.verify') }}</button>
          <button jbButton="quiet" type="button" data-testid="totp-cancel" (click)="vault.session.cancelSignInCheck()">{{ t('signInCheck.cancel') }}</button>
        </form>
      }
      @case ('trust') {
        @if (i18n.keysReady()) {
          <div data-testid="trust-step">
            <h1 class="mt-3 font-display text-3xl">{{ t('keys.trust.title') }}</h1>
            <p class="mt-2 text-sm text-muted">{{ t('keys.trust.body') }}</p>
            <div class="mt-6 grid gap-4">
              <jb-error [error]="error()" />
              <p class="text-sm font-medium">{{ t('keys.trust.label') }}</p>
              @if (vault.state().trustFingerprint; as fingerprint) {
                <jb-fingerprint [value]="fingerprint" />
              }
              <button jbButton type="button" data-testid="trust-confirm" [disabled]="pending()" (click)="trust()">{{ t('keys.trust.confirm') }}</button>
              <button jbButton="quiet" type="button" data-testid="trust-cancel" (click)="vault.session.cancelTrust()">{{ t('keys.trust.cancel') }}</button>
            </div>
          </div>
        }
      }
      @default {
        <h1 class="mt-3 font-display text-3xl">{{ t('login.title') }}</h1>
        <p class="mt-2 text-sm text-muted">{{ t('login.subtitle') }}</p>
        <form class="mt-6 grid gap-4" (ngSubmit)="signIn(false)">
          @if (vault.state().lockReason === 'idle' && !error()) {
            <p role="status" data-testid="idle-locked" class="rounded-xl bg-brass-soft px-3 py-2 text-sm">{{ t('login.idleLocked') }}</p>
          }
          <jb-error [error]="error()" />
          @if (rollback() && i18n.keysReady()) {
            @if (!askingRollback()) {
              <button jbButton="quiet" type="button" data-testid="rollback-open" [disabled]="pending()" (click)="askingRollback.set(true)">{{ t('keys.rollback.open') }}</button>
            } @else {
              <div class="grid gap-2 rounded-xl border border-line p-3 text-sm" data-testid="rollback-confirm">
                <p>{{ t('keys.rollback.confirm') }}</p>
                <button jbButton type="button" data-testid="rollback-confirm-open" [disabled]="pending()" (click)="signIn(true)">{{ t('keys.rollback.open') }}</button>
                <button jbButton="quiet" type="button" (click)="askingRollback.set(false)">{{ t('keys.trust.cancel') }}</button>
              </div>
            }
          }
          @if (blocked() && i18n.keysReady()) {
            <div data-testid="blocked-escape" class="grid gap-2 rounded-xl border border-line p-3 text-sm">
              <p>{{ t('keys.blocked.help') }}</p>
              <button jbButton="quiet" type="button" data-testid="blocked-download" [disabled]="pending()" (click)="keepFile()">{{ t('keys.blocked.download') }}</button>
              @if (kept()) {
                <p role="status" class="font-medium text-rise">{{ t('keys.blocked.downloaded') }}</p>
              }
            </div>
          }
          <jb-throttled [remaining]="wait.remaining()" />
          <label class="block">
            <span class="mb-1.5 block text-sm font-medium">{{ t('login.email') }}</span>
            <input jbField data-testid="login-email" name="email" type="email" autocomplete="username" autocapitalize="off" [attr.maxlength]="limits.emailChars" required [(ngModel)]="email" />
          </label>
          <label class="block">
            <span class="mb-1.5 block text-sm font-medium">{{ t('login.password') }}</span>
            <input jbField data-testid="login-password" name="password" type="password" autocomplete="current-password" required [(ngModel)]="password" />
          </label>
          <button jbButton type="submit" data-testid="login-submit" [disabled]="pending() || wait.remaining() > 0">{{ pending() ? t('login.working') : t('login.submit') }}</button>
        </form>
        <nav class="mt-6 grid gap-1 border-t border-line pt-3 text-sm text-accent-ink">
          <a routerLink="/register" data-testid="join-link" class="py-2">{{ t('register.joinLink') }}</a>
          <a routerLink="/register" [queryParams]="{ kind: 'reset' }" data-testid="reset-link" class="py-2">{{ t('register.resetLink') }}</a>
        </nav>
      }
    }
    @if (vault.status() === 'locked') {
      <jb-pocket-scene scene class="mt-2 h-40" />
    }
  </jb-auth-frame>`,
})
export class Login {
  protected readonly vault = inject(Vault)
  protected readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly limits = LIMITS
  protected readonly email = signal('')
  protected readonly password = signal('')
  protected readonly code = signal('')
  protected readonly error = signal<unknown>(null)
  protected readonly pending = signal(false)
  /** An older copy of a per-person-keys vault than this phone has seen: an admin may open it anyway. */
  protected readonly rollback = signal(false)
  protected readonly askingRollback = signal(false)
  /** The vault failed a blocking check: it can still be kept as a file. */
  protected readonly blocked = signal(false)
  protected readonly kept = signal(false)
  protected readonly wait = countdown()

  protected async signIn(acceptRollback: boolean): Promise<void> {
    this.error.set(null)
    this.rollback.set(false)
    this.askingRollback.set(false)
    this.blocked.set(false)
    const wait = this.vault.session.guardWait('login', this.email())
    if (wait > 0) return this.wait.start(wait)
    await this.attempt(async () => {
      try {
        await this.vault.session.login(this.email(), this.password(), { acceptRollback })
        this.password.set('')
      } catch (error) {
        this.rollback.set(error instanceof KeysBlockedError && error.code === 'KEYS_ROSTER_ROLLBACK' && error.admin && !acceptRollback)
        this.blocked.set(error instanceof KeysBlockedError)
        throw error
      }
    })
  }

  protected trust(): Promise<void> {
    return this.attempt(() => this.vault.session.confirmTrust())
  }

  protected verify(): Promise<void> {
    return this.attempt(async () => {
      const code = this.code()
      this.code.set('')
      await this.vault.session.verifySignInCheck(code)
    })
  }

  protected keepFile(): Promise<void> {
    return this.attempt(async () => {
      const copy = await readVaultCopy()
      if (!copy) throw new ValidationError('NO_VAULT')
      this.kept.set(await deliverFile(storedFileBlob(copy), backupFileName('backup'), BACKUP_MIME))
    })
  }

  private async attempt(action: () => Promise<unknown>): Promise<void> {
    this.pending.set(true)
    this.error.set(null)
    try {
      await action()
    } catch (error) {
      if (error instanceof ThrottledError) this.wait.start(error.waitMs)
      else this.error.set(error)
    } finally {
      this.pending.set(false)
    }
  }
}
