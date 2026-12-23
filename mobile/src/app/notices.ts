import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { RouterLink } from '@angular/router'
import { fillTemplate } from '@core/lib/template'
import { Permission } from '@core/rbac'
import { backupReminder } from '@core/services/backup.service'
import { upgradeReinvites } from '@core/services/v2/reinvites'
import { I18n } from './core/i18n'
import { Vault } from './core/vault'
import { ErrorNote, Fingerprint, Sheet } from './ui/bits'
import { Button, Field } from './ui/controls'

/** What the person has to know after signing in: the same warnings as the desktop app. */
@Component({
  selector: 'jb-notices',
  imports: [Button, ErrorNote, Field, Fingerprint, FormsModule, RouterLink, Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'grid gap-3 empty:hidden' },
  template: `@if (!forced()) {
      @if (state().weakPassword) {
        <div role="status" data-testid="weak-password-banner" class="rounded-2xl bg-brass-soft px-4 py-3 text-sm">
          {{ t('security.weakPassword') }}
          <a routerLink="/app/account" class="mt-1 block py-1 font-medium text-accent-ink">{{ t('security.weakAction') }}</a>
        </div>
      }
      @if (state().auditWarning; as warning) {
        <div role="alert" data-testid="audit-warning" [attr.data-kind]="warning.kind" class="rounded-2xl bg-clay/10 px-4 py-3 text-sm text-clay-ink">
          @switch (warning.kind) {
            @case ('BROKEN') {
              {{ t('security.auditBroken') }} <strong class="tabular-nums">#{{ warning.brokenAt }}</strong>
            }
            @case ('SIGNATURES') {
              @if (i18n.keysReady()) {
                {{ t('keys.audit.warning') }} <strong class="tabular-nums">#{{ warning.firstSeq }}</strong> ({{ fill(t('keys.audit.warningCount'), { count: warning.count }) }})
              }
            }
            @default {
              {{ t(warning.kind === 'SHORTER' ? 'security.auditShorter' : 'security.auditChanged') }} ({{ warning.expected.seq }} → {{ warning.actual.seq }})
            }
          }
          <div class="mt-1 flex flex-wrap gap-x-5">
            @if (warning.kind !== 'BROKEN') {
              <button type="button" data-testid="audit-accept" class="py-1 font-medium" (click)="acceptLog()">{{ t('security.auditAccept') }}</button>
            }
            <button type="button" class="py-1 font-medium" (click)="vault.session.dismissAuditWarning()">{{ t('common.close') }}</button>
          </div>
        </div>
      }
      @if (state().failuresSeen > 0 || state().checkFailuresSeen > 0) {
        <div role="status" data-testid="failures-seen-banner" class="rounded-2xl bg-clay/10 px-4 py-3 text-sm text-clay-ink">
          @if (state().failuresSeen > 0) {
            <p>{{ t('security.failuresSeen') }} <strong class="tabular-nums">{{ state().failuresSeen }}</strong></p>
          }
          @if (state().checkFailuresSeen > 0) {
            <p>{{ t('security.checkFailuresSeen') }} <strong class="tabular-nums">{{ state().checkFailuresSeen }}</strong></p>
          }
          <button type="button" class="mt-1 py-1 font-medium" (click)="vault.session.clearFailuresSeen()">{{ t('common.close') }}</button>
        </div>
      }
      @if (state().recoveryLeft !== null) {
        <div role="status" data-testid="recovery-used-banner" class="rounded-2xl bg-brass-soft px-4 py-3 text-sm">
          {{ t('signInCheck.recoveryUsed') }} <strong class="tabular-nums">{{ state().recoveryLeft }}</strong>
          <button type="button" class="mt-1 block py-1 font-medium" (click)="vault.session.clearRecoveryNotice()">{{ t('common.close') }}</button>
        </div>
      }
      @if (state().storageNearLimit) {
        <p role="status" data-testid="storage-near-limit" class="rounded-2xl bg-clay/10 px-4 py-3 text-sm text-clay-ink">{{ t('security.storageNear') }}</p>
      }
      @if (reminder(); as kind) {
        <div role="status" data-testid="backup-reminder" [attr.data-kind]="kind" class="rounded-2xl bg-brass-soft px-4 py-3 text-sm">
          {{ t(kind === 'never' ? 'backup.reminderNever' : 'backup.reminderStale') }}
          <div class="mt-1 flex flex-wrap gap-x-5">
            <a routerLink="/app/backup" class="py-1 font-medium text-accent-ink" (click)="dismissed.set(true)">{{ t('backup.reminderAction') }}</a>
            <button type="button" class="py-1 text-muted" (click)="dismissed.set(true)">{{ t('backup.dismiss') }}</button>
          </div>
        </div>
      }
    }
    @if (state().fingerprintNotice; as fingerprint) {
      @if (i18n.keysReady()) {
        <jb-sheet [heading]="founder() ? t('keys.notice.founderTitle') : t('keys.notice.joinedTitle')" (closed)="vault.session.dismissFingerprintNotice()">
          <div data-testid="fingerprint-notice" class="grid gap-4">
            <p class="text-sm text-muted">{{ founder() ? t('keys.notice.founderBody') : t('keys.notice.joinedBody') }}</p>
            <jb-fingerprint [value]="fingerprint" />
            <button jbButton type="button" data-testid="fingerprint-done" (click)="vault.session.dismissFingerprintNotice()">{{ t('keys.notice.done') }}</button>
          </div>
        </jb-sheet>
      }
    } @else if (state().upgradeOffered && !forced() && i18n.keysReady()) {
      <jb-sheet [heading]="t('keys.upgrade.title')" (closed)="postpone()">
        <form class="grid gap-4" data-testid="upgrade-offer" (ngSubmit)="upgrade()">
          <p class="text-sm">{{ t('keys.upgrade.body') }}</p>
          <p class="text-sm font-medium">{{ fill(t('keys.upgrade.people'), { count: reinvites() }) }}</p>
          <p class="text-sm text-muted">{{ t('keys.upgrade.keep') }}</p>
          <jb-error [error]="error()" />
          <label class="block">
            <span class="mb-1.5 block text-sm font-medium">{{ t('keys.upgrade.password') }}</span>
            <input jbField data-testid="upgrade-password" name="password" type="password" autocomplete="current-password" required [(ngModel)]="password" />
          </label>
          <button jbButton type="submit" data-testid="upgrade-confirm" [disabled]="pending() || password() === ''">{{ pending() ? t('keys.upgrade.working') : t('keys.upgrade.confirm') }}</button>
          <button jbButton="quiet" type="button" data-testid="upgrade-later" [disabled]="pending()" (click)="postpone()">{{ t('keys.upgrade.later') }}</button>
        </form>
      </jb-sheet>
    }`,
})
export class Notices {
  protected readonly vault = inject(Vault)
  protected readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly fill = fillTemplate
  protected readonly state = this.vault.state
  protected readonly forced = computed(() => this.vault.user()?.mustChangePassword === true)
  protected readonly founder = computed(() => this.state().keysInfo?.founder ?? false)
  protected readonly dismissed = signal(false)
  protected readonly password = signal('')
  protected readonly error = signal<unknown>(null)
  protected readonly pending = signal(false)
  protected readonly reinvites = computed(() => this.vault.read((vault) => upgradeReinvites(vault), 0))
  protected readonly reminder = computed(() => {
    if (this.dismissed() || !this.vault.can(Permission.EXPORT_VAULT)) return null
    return this.vault.read((vault) => backupReminder(vault), null)
  })

  protected acceptLog(): void {
    void this.vault.session.acceptAuditLog().catch(() => undefined)
  }

  /** The vault must not be used, or closed, half way through the upgrade. */
  protected postpone(): void {
    if (!this.pending()) this.vault.session.postponeUpgrade()
  }

  protected async upgrade(): Promise<void> {
    this.pending.set(true)
    this.error.set(null)
    try {
      await this.vault.session.upgradeKeys(this.password())
    } catch (error) {
      this.error.set(error)
    } finally {
      this.password.set('')
      this.pending.set(false)
    }
  }
}
