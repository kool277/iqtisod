import { NgTemplateOutlet } from '@angular/common'
import { ChangeDetectionStrategy, Component, TemplateRef, computed, contentChild, inject, input, linkedSignal, output, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { RouterLink } from '@angular/router'
import { DEFAULT_PREFS } from '@core/domain/safes'
import { copySecret } from '@core/lib/clipboard'
import { initializeSafes, unlockSafes } from '@core/services/safe.service'
import { I18n } from '../core/i18n'
import { Safes } from '../core/safes'
import { Vault } from '../core/vault'
import { ErrorNote } from '../ui/bits'
import { Button, Field, Secret } from '../ui/controls'

const CARD = 'grid gap-4 rounded-[20px] bg-card p-5 shadow-card'

const letters = (code: string) => code.replace(/[^0-9A-Z]/gi, '').toUpperCase()

@Component({
  selector: 'jb-recovery-code',
  imports: [Button, Field, FormsModule, Secret],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<form class="${CARD}" data-testid="recovery-code-panel" (ngSubmit)="submit()">
    <h2 class="font-display text-2xl">{{ t('safes.recoveryTitle') }}</h2>
    <p class="text-sm text-muted">{{ t('safes.recoveryBody') }}</p>
    <p data-testid="recovery-code" translate="no" class="select-all break-all rounded-2xl border border-dashed border-brass bg-inset p-4 text-center font-mono text-lg tracking-wider">{{ code() }}</p>
    <div class="flex items-center gap-3">
      <button jbButton="quiet" type="button" data-testid="recovery-copy" (click)="copy()">{{ t('safes.copy') }}</button>
      @if (copied(); as state) {
        <span role="status" class="text-sm text-muted">{{ t(state === 'ok' ? 'safes.copied' : 'safes.copyFailed') }}</span>
      }
    </div>
    <label class="block">
      <span class="mb-1.5 block text-sm font-medium">{{ t('safes.recoveryConfirm') }}</span>
      <input jbField jbSecret data-testid="recovery-confirm" name="typed" maxlength="8" class="font-mono uppercase" [ngModel]="typed()" (ngModelChange)="typed.set($event); mismatch.set(false)" />
    </label>
    @if (mismatch()) {
      <p role="alert" data-testid="form-error" class="rounded-xl bg-clay/10 px-3 py-2 text-sm text-clay-ink">{{ t('safes.recoveryMismatch') }}</p>
    }
    <button jbButton type="submit" data-testid="recovery-done">{{ t('safes.recoveryDone') }}</button>
  </form>`,
})
export class RecoveryCode {
  readonly code = input.required<string>()
  readonly done = output<void>()
  private readonly safes = inject(Safes)
  protected readonly t = inject(I18n).t
  protected readonly typed = signal('')
  protected readonly mismatch = signal(false)
  protected readonly copied = signal<'ok' | 'failed' | null>(null)

  protected async copy(): Promise<void> {
    try {
      await copySecret(this.code(), this.safes.keyring()?.meta.clipboardSeconds ?? DEFAULT_PREFS.clipboardSeconds)
      this.copied.set('ok')
    } catch {
      this.copied.set('failed')
    }
  }

  protected submit(): void {
    const typed = letters(this.typed())
    if (typed.length === 4 && typed === letters(this.code()).slice(-4)) this.done.emit()
    else this.mismatch.set(true)
  }
}

@Component({
  selector: 'jb-safes-setup',
  imports: [Button, ErrorNote, Field, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<form class="${CARD}" data-testid="safes-setup" (ngSubmit)="submit()">
    <h2 class="font-display text-2xl">{{ t('safes.setupTitle') }}</h2>
    <p class="text-sm text-muted">{{ t('safes.setupBody') }}</p>
    <label class="block">
      <span class="mb-1.5 block text-sm font-medium">{{ t('safes.setupPassword') }}</span>
      <input jbField data-testid="safes-setup-password" name="password" type="password" autocomplete="current-password" required [(ngModel)]="password" />
    </label>
    <fieldset class="grid gap-2">
      <legend class="mb-1.5 text-sm font-medium">{{ t('safes.recoveryChoice') }}</legend>
      <label class="flex gap-3 rounded-2xl border p-3 {{ recovery() ? 'border-accent-ink bg-accent/5' : 'border-line' }}">
        <input type="radio" name="recovery" class="mt-1" data-testid="recovery-yes" [checked]="recovery()" (change)="recovery.set(true)" />
        <span class="text-sm"><span class="block font-medium">{{ t('safes.recoveryYes') }}</span><span class="text-muted">{{ t('safes.recoveryYesHelp') }}</span></span>
      </label>
      <label class="flex gap-3 rounded-2xl border p-3 {{ recovery() ? 'border-line' : 'border-clay bg-clay/5' }}">
        <input type="radio" name="recovery" class="mt-1" data-testid="recovery-no" [checked]="!recovery()" (change)="recovery.set(false)" />
        <span class="text-sm"><span class="block font-medium">{{ t('safes.recoveryNo') }}</span><span class="text-muted">{{ t('safes.recoveryNoHelp') }}</span></span>
      </label>
      @if (!recovery()) {
        <label class="flex gap-3 rounded-2xl bg-clay/10 p-3 text-sm text-clay-ink">
          <input type="checkbox" class="mt-0.5" data-testid="recovery-skip-confirm" [checked]="acknowledged()" (change)="acknowledged.set($any($event.target).checked)" />
          <span>{{ t('safes.recoverySkipConfirm') }}</span>
        </label>
      }
    </fieldset>
    <jb-error [error]="error()" [own]="true" />
    <button jbButton type="submit" data-testid="safes-setup-submit" [disabled]="pending() || (!recovery() && !acknowledged())">{{ t(pending() ? 'safes.setupWorking' : 'safes.setupSubmit') }}</button>
  </form>`,
})
export class SafesSetup {
  readonly code = output<string>()
  private readonly vault = inject(Vault)
  private readonly safes = inject(Safes)
  protected readonly t = inject(I18n).t
  protected readonly password = signal('')
  protected readonly recovery = signal(true)
  protected readonly acknowledged = signal(false)
  protected readonly error = signal<unknown>(null)
  protected readonly pending = signal(false)

  protected async submit(): Promise<void> {
    const recovery = this.recovery()
    if (this.pending() || (!recovery && !this.acknowledged())) return
    this.pending.set(true)
    this.error.set(null)
    try {
      const result = await this.vault.session.run((vault) => initializeSafes(vault, this.password(), { recovery, defaultSafeName: this.t('safes.defaultSafeName') }), { dirty: true })
      this.password.set('')
      if (result.recoveryCode) this.code.emit(result.recoveryCode)
      this.safes.adopt(result.keyring, null)
    } catch (error) {
      this.error.set(error)
    } finally {
      this.pending.set(false)
    }
  }
}

@Component({
  selector: 'jb-safes-unlock',
  imports: [Button, ErrorNote, Field, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<form class="${CARD}" data-testid="safes-unlock" (ngSubmit)="submit()">
    <h2 class="font-display text-2xl">{{ t('safes.unlockTitle') }}</h2>
    <p class="text-sm text-muted">{{ t('safes.unlockBody') }}</p>
    <label class="block">
      <span class="mb-1.5 block text-sm font-medium">{{ t('login.password') }}</span>
      <input jbField data-testid="safes-unlock-password" name="password" type="password" autocomplete="current-password" required [(ngModel)]="password" />
    </label>
    <jb-error [error]="error()" [own]="true" />
    <button jbButton type="submit" data-testid="safes-unlock-submit" [disabled]="pending()">{{ t(pending() ? 'safes.unlocking' : 'safes.unlock') }}</button>
  </form>`,
})
export class SafesUnlock {
  private readonly vault = inject(Vault)
  private readonly safes = inject(Safes)
  protected readonly t = inject(I18n).t
  protected readonly password = signal('')
  protected readonly error = signal<unknown>(null)
  protected readonly pending = signal(false)

  protected async submit(): Promise<void> {
    if (this.pending()) return
    this.pending.set(true)
    this.error.set(null)
    try {
      const result = await this.vault.session.run((vault) => unlockSafes(vault, { kind: 'password', password: this.password() }), { dirty: true })
      this.password.set('')
      this.safes.adopt(result.keyring, result.previousUnlockAt)
    } catch (error) {
      this.error.set(error)
      this.safes.refresh()
    } finally {
      this.pending.set(false)
    }
  }
}

/**
 * Safes wrapped before the password changed. A 1.x wrap opens with the previous password or the recovery code; one
 * rooted on an identity that a new invite replaced opens only with the recovery code (`previousPassword` false).
 */
@Component({
  selector: 'jb-safes-stale',
  imports: [Button, ErrorNote, Field, FormsModule, Secret],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<form class="${CARD}" data-testid="safes-stale" (ngSubmit)="submit()">
    <h2 class="font-display text-2xl">{{ t('safes.staleTitle') }}</h2>
    <p class="text-sm">{{ t(previousPassword() ? 'safes.staleBody' : 'safes.staleKeysBody') }}</p>
    @if (!hasRecovery()) {
      <p role="note" data-testid="stale-no-recovery" class="rounded-2xl bg-brass-soft px-4 py-3 text-sm">{{ t(previousPassword() ? 'safes.staleNoRecovery' : 'safes.staleKeysNoRecovery') }}</p>
    }
    @if (previousPassword() || hasRecovery()) {
      @if (mode() === 'previous') {
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.previousPassword') }}</span>
          <input jbField data-testid="stale-previous" name="previous" type="password" autocomplete="off" required [(ngModel)]="secret" />
        </label>
      } @else {
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.recoveryCode') }}</span>
          <input jbField jbSecret data-testid="stale-recovery-code" name="code" class="font-mono uppercase" required [(ngModel)]="secret" />
        </label>
      }
      <label class="block">
        <span class="mb-1.5 block text-sm font-medium">{{ t('safes.currentPassword') }}</span>
        <input jbField data-testid="stale-current" name="current" type="password" autocomplete="current-password" required [(ngModel)]="current" />
      </label>
      <jb-error [error]="error()" [own]="true" />
      <button jbButton type="submit" data-testid="stale-submit" [disabled]="pending()">{{ t(pending() ? 'safes.unlocking' : 'safes.unlock') }}</button>
      @if (previousPassword() && hasRecovery()) {
        <button type="button" data-testid="stale-switch" class="min-h-11 text-sm text-accent-ink" (click)="switchMode()">{{ t(mode() === 'previous' ? 'safes.useRecoveryCode' : 'safes.usePreviousPassword') }}</button>
      }
    }
  </form>`,
})
export class SafesStale {
  readonly hasRecovery = input.required<boolean>()
  readonly previousPassword = input.required<boolean>()
  readonly recovered = output<'code' | 'password'>()
  private readonly vault = inject(Vault)
  private readonly safes = inject(Safes)
  protected readonly t = inject(I18n).t
  protected readonly mode = linkedSignal<'previous' | 'recovery'>(() => (this.previousPassword() ? 'previous' : 'recovery'))
  protected readonly secret = signal('')
  protected readonly current = signal('')
  protected readonly error = signal<unknown>(null)
  protected readonly pending = signal(false)

  protected switchMode(): void {
    this.mode.update((mode) => (mode === 'previous' ? 'recovery' : 'previous'))
    this.secret.set('')
    this.error.set(null)
  }

  protected async submit(): Promise<void> {
    if (this.pending()) return
    this.pending.set(true)
    this.error.set(null)
    const current = this.current()
    const secret = this.mode() === 'previous' ? ({ kind: 'previousPassword', previous: this.secret(), current } as const) : ({ kind: 'recoveryCode', code: this.secret(), current } as const)
    try {
      const result = await this.vault.session.run((vault) => unlockSafes(vault, secret), { dirty: true })
      this.secret.set('')
      this.current.set('')
      this.recovered.emit(result.usedRecovery ? 'code' : 'password')
      this.safes.adopt(result.keyring, result.previousUnlockAt)
    } catch (error) {
      this.error.set(error)
    } finally {
      this.pending.set(false)
    }
  }
}

/** Shows the `<ng-template>` inside it only while the safes are open, and the way in otherwise. */
@Component({
  selector: 'jb-safes-gate',
  imports: [NgTemplateOutlet, RecoveryCode, RouterLink, SafesSetup, SafesStale, SafesUnlock],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (status(); as state) {
    @if (state.mustChangePassword) {
      <div class="${CARD}">
        <p class="text-sm">{{ t('safes.mustChangeFirst') }}</p>
        <a routerLink="/app/account" class="text-accent-ink">{{ t('safes.goToAccount') }}</a>
      </div>
    } @else if (code(); as shown) {
      <jb-recovery-code [code]="shown" (done)="code.set(null)" />
    } @else if (!state.initialized) {
      <jb-safes-setup (code)="code.set($event)" />
    } @else if (safes.keyring()) {
      @if (recovered(); as how) {
        <p role="status" data-testid="form-success" class="mb-4 rounded-xl bg-rise/10 px-3 py-2 text-sm text-rise">{{ t(how === 'code' ? 'safes.recoveredWithCode' : 'safes.recovered') }}</p>
      }
      <ng-container [ngTemplateOutlet]="content()" />
    } @else if (state.stale) {
      <jb-safes-stale [hasRecovery]="state.hasRecovery" [previousPassword]="state.previousPassword" (recovered)="recovered.set($event)" />
    } @else {
      <jb-safes-unlock />
    }
  }`,
})
export class SafesGate {
  protected readonly safes = inject(Safes)
  protected readonly t = inject(I18n).t
  protected readonly content = contentChild.required(TemplateRef)
  protected readonly status = computed(() => this.safes.status())
  protected readonly code = signal<string | null>(null)
  protected readonly recovered = signal<'code' | 'password' | null>(null)
}
