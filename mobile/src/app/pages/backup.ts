import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { AppError, OlderBackupError } from '@core/domain/errors'
import { listArchives, readArchive, type ArchiveEntry } from '@core/db/storage'
import type { MessageKey } from '@core/i18n'
import { LIMITS } from '@core/lib/limits'
import { formatWhen } from '@core/lib/money'
import { persistenceState, type PersistenceState } from '@core/lib/persistence'
import { Permission } from '@core/rbac'
import { BACKUP_MIME, archiveFileBlob, backupFileBlob, backupFileName, noteExport, type ParsedBackup } from '@core/services/backup.service'
import { deliverFile } from '../core/deliver'
import { I18n } from '../core/i18n'
import { Vault } from '../core/vault'
import { BackLink } from '../ui/back-link'
import { BackupPicker } from '../ui/backup-picker'
import { ErrorNote } from '../ui/bits'
import { Button, Field } from '../ui/controls'

type ArchiveRow = Omit<ArchiveEntry, 'raw'>

const STORAGE = { persistent: 'backup.storagePersistent', 'best-effort': 'backup.storageBestEffort', unsupported: 'backup.storageUnsupported' } as const

@Component({
  selector: 'jb-backup',
  imports: [BackLink, BackupPicker, Button, ErrorNote, Field, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="grid grid-cols-1 gap-4">
    <jb-back to="/app/more" [label]="i18n.m('more')" />
    @if (!canExport()) {
      <p data-testid="forbidden" class="text-clay-ink">{{ t('errors.forbidden') }}</p>
    } @else {
      <div>
        <h1 class="font-display text-3xl">{{ t('backup.title') }}</h1>
        <p class="mt-1 text-sm text-muted">{{ t('backup.exportHelp') }}</p>
      </div>
      <dl class="grid gap-3 rounded-[20px] bg-card p-4 text-sm shadow-card">
        <div><dt class="text-muted">{{ t('backup.lastBackup') }}</dt><dd data-testid="last-backup">{{ lastBackup() }}</dd></div>
        @if (storage(); as state) {
          <div><dt class="text-muted">{{ t('backup.storage') }}</dt><dd>{{ t(storageText[state]) }}</dd></div>
        }
      </dl>
      <jb-error [error]="exportError()" />
      <button jbButton type="button" data-testid="export-backup" [disabled]="pending()" (click)="export()">{{ t('backup.export') }}</button>
      @if (canImport()) {
        <section data-testid="replace-panel" class="grid gap-3 rounded-[20px] border border-clay/50 bg-card p-4">
          <h2 class="font-display text-xl">{{ t('security.replaceTitle') }}</h2>
          <p class="text-sm text-clay-ink">{{ t('security.replaceWarn') }}</p>
          <jb-backup-picker (picked)="pick($event)" />
          @if (backup(); as file) {
            <form class="grid gap-3" (ngSubmit)="replace(false)">
              <p class="text-sm text-muted">{{ t('backup.fileVersion') }} {{ file.appVersion }}{{ file.exportedAt ? ' · ' + t('backup.exportedAt') + ' ' + when(file.exportedAt) : '' }}</p>
              <label class="block">
                <span class="mb-1.5 block text-sm font-medium">{{ t('security.replacePassword') }}</span>
                <input jbField data-testid="replace-password" name="password" type="password" autocomplete="current-password" required [(ngModel)]="password" />
              </label>
              @if (askBackupPassword() && i18n.keysReady()) {
                <label class="block">
                  <span class="mb-1.5 block text-sm font-medium">{{ t('keys.restore.backupPassword') }}</span>
                  <input jbField data-testid="replace-backup-password" name="backupPassword" type="password" autocomplete="current-password" required [(ngModel)]="backupPassword" />
                </label>
              }
              <label class="block">
                <span class="mb-1.5 block text-sm font-medium">{{ t('security.replaceName') }}: {{ vault.state().vaultName }}</span>
                <input jbField data-testid="replace-name" name="confirmName" autocomplete="off" [attr.maxlength]="limits.nameChars" required [(ngModel)]="confirmName" />
              </label>
              <jb-error [error]="error()" />
              @if (older(); as copy) {
                @if (i18n.keysReady()) {
                  <div data-testid="replace-older" class="grid gap-2 rounded-2xl bg-brass-soft p-3 text-sm">
                    @if (copy.legacy) {
                      <p>{{ t('keys.restore.legacy') }}</p>
                    } @else if (copy.removals === null) {
                      <p>{{ t('keys.restore.unknown') }}</p>
                    } @else if (copy.removals.length === 0) {
                      <p>{{ t('keys.restore.noRemovals') }}</p>
                    } @else {
                      @for (part of removals(); track part.text) {
                        <p>{{ part.text }}</p>
                        <ul class="list-disc pl-5">
                          @for (person of part.people; track person.id) {
                            <li class="break-all">{{ person.email }}</li>
                          }
                        </ul>
                      }
                    }
                    <p class="text-xs text-muted">{{ t('keys.restore.audit') }}</p>
                    <button jbButton="danger" type="button" data-testid="replace-older-confirm" [disabled]="pending()" (click)="replace(true)">{{ t('keys.restore.confirm') }}</button>
                    <button jbButton="quiet" type="button" [disabled]="pending()" (click)="older.set(null)">{{ t('common.cancel') }}</button>
                  </div>
                }
              } @else {
                <button jbButton="danger" type="submit" data-testid="confirm-import" [disabled]="pending()">{{ pending() ? t('security.replaceWorking') : t('security.replaceSubmit') }}</button>
              }
            </form>
          }
        </section>
      }
      @if (archives().length > 0) {
        <section class="grid grid-cols-1 gap-2 rounded-[20px] bg-card p-4 shadow-card">
          <h2 class="font-display text-xl">{{ t('backup.archives') }}</h2>
          <p class="text-sm text-muted">{{ t('backup.archivesIntro') }}</p>
          <ul class="divide-y divide-line">
            @for (entry of archives(); track entry.key) {
              <li data-testid="archive" class="flex items-center justify-between gap-3 py-2 text-sm">
                <span class="min-w-0"><span class="block font-medium">{{ t(reason(entry)) }}</span><span class="text-xs text-muted">{{ when(entry.archivedAt) }} · {{ t('backup.savedBy') }} {{ entry.sourceAppVersion }}</span></span>
                <button type="button" class="min-h-11 shrink-0 text-accent-ink" (click)="keep(entry.key)">{{ t('backup.archiveDownload') }}</button>
              </li>
            }
          </ul>
        </section>
      }
    }
  </div>`,
})
export class Backup {
  protected readonly vault = inject(Vault)
  protected readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly limits = LIMITS
  protected readonly storageText = STORAGE
  protected readonly storage = signal<PersistenceState | null>(null)
  protected readonly archives = signal<ArchiveRow[]>([])
  protected readonly canExport = computed(() => this.vault.can(Permission.EXPORT_VAULT))
  protected readonly canImport = computed(() => this.vault.can(Permission.IMPORT_VAULT))
  protected readonly lastBackup = computed(() => {
    const last = this.vault.state().lastBackupAt
    return last ? this.when(last) : this.t('backup.never')
  })
  protected readonly pending = signal(false)
  protected readonly exportError = signal<unknown>(null)
  protected readonly error = signal<unknown>(null)
  protected readonly backup = signal<ParsedBackup | null>(null)
  protected readonly password = signal('')
  protected readonly backupPassword = signal('')
  protected readonly confirmName = signal('')
  /** A backup with per-person keys: the person's password in it, asked for when the current one does not open it. */
  protected readonly askBackupPassword = signal(false)
  /** A backup older than this phone has seen, waiting for the admin to choose to restore it. */
  protected readonly older = signal<OlderBackupError['older'] | null>(null)
  protected readonly removals = computed(() => {
    const all = this.older()?.removals ?? []
    return [
      { text: this.t('keys.restore.removals'), people: all.filter((removal) => !removal.invite) },
      { text: this.t('keys.restore.invites'), people: all.filter((removal) => removal.invite) },
    ].filter((part) => part.people.length > 0)
  })

  constructor() {
    void persistenceState().then((state) => this.storage.set(state))
    listArchives().then((entries) => this.archives.set(entries), () => undefined)
  }

  protected reason(entry: ArchiveRow): MessageKey {
    return entry.reason === 'upgrade' ? 'backup.archiveUpgrade' : entry.reason === 'rotation' ? 'backup.archiveRotation' : 'backup.archiveImport'
  }

  protected async keep(key: string): Promise<void> {
    this.exportError.set(null)
    try {
      const entry = await readArchive(key)
      if (!entry) throw new Error('MISSING')
      await deliverFile(archiveFileBlob(entry), backupFileName('archive', new Date(entry.archivedAt)), BACKUP_MIME)
    } catch (error) {
      this.exportError.set(error)
    }
  }

  protected when(value: string): string {
    return formatWhen(value, this.i18n.locale())
  }

  protected async export(): Promise<void> {
    this.pending.set(true)
    this.exportError.set(null)
    const note = () => this.vault.session.run((vault) => noteExport(vault), { dirty: true })
    try {
      // On a phone the share sheet can be closed without saving, and then no backup was made.
      if (!__NATIVE__) await note()
      const record = await this.vault.session.exportBackup()
      const kept = await deliverFile(backupFileBlob(record), backupFileName('backup'), BACKUP_MIME)
      if (__NATIVE__ && kept) await note()
    } catch (error) {
      this.exportError.set(error)
    } finally {
      this.pending.set(false)
    }
  }

  protected pick(backup: ParsedBackup | null): void {
    this.backup.set(backup)
    this.error.set(null)
    this.older.set(null)
    this.askBackupPassword.set(false)
    this.backupPassword.set('')
  }

  protected async replace(acceptOlder: boolean): Promise<void> {
    const backup = this.backup()
    if (!backup) return
    this.pending.set(true)
    this.error.set(null)
    let again = false
    try {
      await this.vault.session.replaceWithBackup(backup, {
        password: this.password(),
        confirmName: this.confirmName(),
        backupPassword: this.askBackupPassword() ? this.backupPassword() : undefined,
        acceptOlder,
      })
    } catch (error) {
      this.error.set(error)
      this.older.set(error instanceof OlderBackupError ? error.older : null)
      const needsPassword = error instanceof AppError && error.code === 'BACKUP_KEYS_PASSWORD'
      if (needsPassword) this.askBackupPassword.set(true)
      // Both ask for one more step with the same passwords; anything else starts over.
      again = needsPassword || error instanceof OlderBackupError
    } finally {
      if (!again) {
        this.password.set('')
        this.backupPassword.set('')
      }
      this.pending.set(false)
    }
  }
}
