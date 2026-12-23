import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { Router, RouterLink } from '@angular/router'
import { LIMITS } from '@core/lib/limits'
import { ThrottledError } from '@core/lib/throttle'
import { I18n } from '../core/i18n'
import { Vault } from '../core/vault'
import { ErrorNote, Throttled, countdown } from '../ui/bits'
import { Button, Field } from '../ui/controls'
import { AuthFrame } from './frame'

@Component({
  selector: 'jb-register',
  imports: [AuthFrame, Button, ErrorNote, Field, FormsModule, RouterLink, Throttled],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<jb-auth-frame>
    <h1 class="mt-3 font-display text-3xl">{{ reset() ? t('register.titleReset') : t('register.title') }}</h1>
    <p class="mt-2 text-sm text-muted">{{ reset() ? t('register.subtitleReset') : t('register.subtitle') }}</p>
    @if (vault.status() === 'setup') {
      <p role="note" data-testid="register-no-vault" class="mt-6 rounded-2xl bg-brass-soft px-3 py-2 text-sm">{{ t('register.noVault') }}</p>
    } @else {
      <form class="mt-6 grid gap-4" (ngSubmit)="submit()">
        <jb-error [error]="error()" />
        <jb-throttled [remaining]="wait.remaining()" />
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('register.email') }}</span>
          <input jbField data-testid="register-email" name="email" type="email" autocomplete="username" autocapitalize="off" [attr.maxlength]="limits.emailChars" required [(ngModel)]="address" />
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('register.code') }}</span>
          <input jbField data-testid="register-code" name="code" class="font-mono tracking-wider" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="64" required [(ngModel)]="secret" />
          <span class="mt-1 block text-xs text-muted">{{ t('register.codeHint') }}</span>
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('register.password') }}</span>
          <input jbField data-testid="register-password" name="password" type="password" autocomplete="new-password" [attr.maxlength]="limits.passwordMax" required [(ngModel)]="password" />
          <span class="mt-1 block text-xs text-muted">{{ t('security.passwordHint') }}</span>
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('register.confirm') }}</span>
          <input jbField data-testid="register-confirm" name="confirm" type="password" autocomplete="new-password" [attr.maxlength]="limits.passwordMax" required [(ngModel)]="confirm" />
        </label>
        <button jbButton type="submit" data-testid="register-submit" [disabled]="pending() || wait.remaining() > 0">
          {{ pending() ? t('register.working') : reset() ? t('register.submitReset') : t('register.submit') }}
        </button>
        <p class="text-xs text-muted">{{ t('register.sameDevice') }}</p>
      </form>
    }
    <a [routerLink]="vault.status() === 'setup' ? '/setup' : '/login'" class="mt-6 border-t border-line py-4 text-sm text-accent-ink">{{ t('register.backToLogin') }}</a>
  </jb-auth-frame>`,
})
export class Register {
  /** From the address: `?kind=reset&email=…&code=…`. */
  readonly kind = input<string>()
  readonly email = input<string>()
  readonly code = input<string>()
  protected readonly vault = inject(Vault)
  protected readonly t = inject(I18n).t
  protected readonly limits = LIMITS
  protected readonly reset = computed(() => this.kind() === 'reset')
  protected readonly address = signal('')
  protected readonly secret = signal('')
  protected readonly password = signal('')
  protected readonly confirm = signal('')
  protected readonly error = signal<unknown>(null)
  protected readonly pending = signal(false)
  protected readonly wait = countdown()

  constructor() {
    const router = inject(Router)
    // A shared link may carry the email and code; keep them out of the address bar and history.
    effect(() => {
      const [email, code] = [this.email(), this.code()]
      if (email === undefined && code === undefined) return
      untracked(() => {
        if (email) this.address.set(email)
        if (code) this.secret.set(code)
        void router.navigate(['/register'], { queryParams: this.reset() ? { kind: 'reset' } : {}, replaceUrl: true })
      })
    })
  }

  protected async submit(): Promise<void> {
    this.error.set(null)
    if (this.password() !== this.confirm()) return this.error.set(this.t('setup.passwordMismatch'))
    const wait = this.vault.session.guardWait('code', this.address())
    if (wait > 0) return this.wait.start(wait)
    this.pending.set(true)
    try {
      await this.vault.session.redeem({ kind: this.reset() ? 'RESET' : 'INVITE', email: this.address(), code: this.secret(), password: this.password() })
    } catch (error) {
      if (error instanceof ThrottledError) this.wait.start(error.waitMs)
      else this.error.set(error)
    } finally {
      this.pending.set(false)
    }
  }
}
