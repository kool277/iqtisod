import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { CURRENCIES } from '@core/domain/types'
import { ValidationError } from '@core/domain/errors'
import { keysEnabled } from '@core/lib/flags'
import { LIMITS } from '@core/lib/limits'
import type { ParsedBackup } from '@core/services/backup.service'
import { I18n } from '../core/i18n'
import { Vault } from '../core/vault'
import { BackupPicker } from '../ui/backup-picker'
import { ErrorNote } from '../ui/bits'
import { Button, Field } from '../ui/controls'
import { AuthFrame } from './frame'

@Component({
  selector: 'jb-setup',
  imports: [AuthFrame, BackupPicker, Button, ErrorNote, Field, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<jb-auth-frame>
    <h1 class="mt-3 font-display text-3xl">{{ t('setup.title') }}</h1>
    <p class="mt-2 text-sm text-muted">{{ t('setup.subtitle') }}</p>
    <form class="mt-6 grid gap-4" (ngSubmit)="submit()">
      <jb-error [error]="error()" />
      <label class="block">
        <span class="mb-1.5 block text-sm font-medium">{{ t('setup.displayName') }}</span>
        <input jbField data-testid="setup-name" name="name" [attr.maxlength]="limits.nameChars" required [(ngModel)]="name" />
      </label>
      <label class="block">
        <span class="mb-1.5 block text-sm font-medium">{{ t('setup.email') }}</span>
        <input jbField data-testid="setup-email" name="email" type="email" autocomplete="username" autocapitalize="off" [attr.maxlength]="limits.emailChars" required [(ngModel)]="email" />
      </label>
      <label class="block">
        <span class="mb-1.5 block text-sm font-medium">{{ t('setup.password') }}</span>
        <input jbField data-testid="setup-password" name="password" type="password" autocomplete="new-password" [attr.maxlength]="limits.passwordMax" required [(ngModel)]="password" />
        <span class="mt-1 block text-xs text-muted">{{ t('security.passwordHint') }}</span>
      </label>
      <label class="block">
        <span class="mb-1.5 block text-sm font-medium">{{ t('setup.confirmPassword') }}</span>
        <input jbField data-testid="setup-confirm" name="confirm" type="password" autocomplete="new-password" required [(ngModel)]="confirm" />
      </label>
      <label class="block">
        <span class="mb-1.5 block text-sm font-medium">{{ t('setup.currency') }}</span>
        <select jbField data-testid="setup-currency" name="currency" [(ngModel)]="currency">
          @for (item of currencies; track item) {
            <option [value]="item">{{ item }}</option>
          }
        </select>
      </label>
      <button jbButton type="submit" data-testid="setup-submit" [disabled]="pending() || unsupported()">{{ pending() ? t('setup.working') : t('setup.submit') }}</button>
    </form>
    <section class="mt-8 border-t border-line pt-6">
      <h2 class="font-display text-xl">{{ t('setup.import') }}</h2>
      <p class="mb-2 mt-1 text-sm text-muted">{{ native ? i18n.m('ownCopy') : t('backup.importHelp') }}</p>
      <jb-backup-picker (picked)="backup.set($event)" />
      @if (backup(); as file) {
        <button jbButton type="button" data-testid="confirm-import" class="mt-3 w-full" [disabled]="pending()" (click)="restore(file)">{{ t('setup.import') }}</button>
      }
    </section>
  </jb-auth-frame>`,
})
export class Setup {
  protected readonly vault = inject(Vault)
  protected readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly native = __NATIVE__
  protected readonly limits = LIMITS
  protected readonly currencies = CURRENCIES
  protected readonly name = signal('')
  protected readonly email = signal('')
  protected readonly password = signal('')
  protected readonly confirm = signal('')
  protected readonly currency = signal('USD')
  protected readonly error = signal<unknown>(null)
  protected readonly pending = signal(false)
  /** Setup creates per-person keys, which this phone may lack; importing a backup still works, so only setup stops. */
  protected readonly unsupported = signal(false)
  protected readonly backup = signal<ParsedBackup | null>(null)

  constructor() {
    if (!keysEnabled()) return
    void import('@core/crypto/suite')
      .then(({ suiteSupported }) => suiteSupported())
      .then((supported) => {
        if (supported) return
        this.unsupported.set(true)
        this.error.set(new ValidationError('V2_UNSUPPORTED_BROWSER'))
      })
  }

  protected submit(): Promise<void> {
    if (this.password() !== this.confirm()) {
      this.error.set(this.t('setup.passwordMismatch'))
      return Promise.resolve()
    }
    return this.attempt(() => this.vault.session.setup({ email: this.email(), password: this.password(), displayName: this.name(), currency: this.currency() }))
  }

  protected restore(backup: ParsedBackup): Promise<void> {
    return this.attempt(() => this.vault.session.importBackup(backup))
  }

  private async attempt(action: () => Promise<void>): Promise<void> {
    this.pending.set(true)
    this.error.set(null)
    try {
      await action()
    } catch (error) {
      this.error.set(error)
    } finally {
      this.pending.set(false)
    }
  }
}
