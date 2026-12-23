import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core'
import { BackupTooLargeError, budgetText, measureCapacity, readBackupFile, tooLargeText } from '@core/lib/backup-file'
import type { Capacity } from '@core/lib/capacity'
import type { ParsedBackup } from '@core/services/backup.service'
import { I18n } from '../core/i18n'
import { ErrorNote } from './bits'

/** Picks a backup file and reads it, within what this phone can restore. */
@Component({
  selector: 'jb-backup-picker',
  imports: [ErrorNote],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="grid gap-3">
    <p data-testid="import-budget" class="text-xs text-muted">{{ budget() }}</p>
    <jb-error [error]="error()" />
    <input data-testid="import-file" class="block w-full text-sm" type="file" [attr.accept]="accept" [attr.aria-label]="t('backup.choose')" [disabled]="reading()" (change)="pick($any($event.target))" />
    @if (reading()) {
      <p class="text-sm text-muted">{{ t('security.importReading') }}</p>
    }
  </div>`,
})
export class BackupPicker {
  readonly picked = output<ParsedBackup | null>()
  protected readonly t = inject(I18n).t
  protected readonly error = signal<unknown>(null)
  protected readonly reading = signal(false)
  /** Phones know no type for `.moliya` and would grey the file out, so there every file can be picked. */
  protected readonly accept = __NATIVE__ || /Android|iPhone|iPad/.test(navigator.userAgent) ? null : '.moliya,application/json'
  private readonly capacity = signal<Capacity | null>(null)
  protected readonly budget = computed(() => {
    const capacity = this.capacity()
    return capacity ? budgetText(capacity, this.t) : this.t('security.importMeasuring')
  })

  constructor() {
    void measureCapacity().then((capacity) => this.capacity.set(capacity), () => undefined)
  }

  protected async pick(input: HTMLInputElement): Promise<void> {
    this.picked.emit(null)
    this.error.set(null)
    const file = input.files?.[0]
    if (!file) return
    this.reading.set(true)
    try {
      this.picked.emit(await readBackupFile(file, (capacity) => this.capacity.set(capacity)))
    } catch (error) {
      this.error.set(error instanceof BackupTooLargeError ? tooLargeText(error, this.t) : error)
      // Choosing the same file again (after freeing space, say) must fire `change` once more.
      input.value = ''
    } finally {
      this.reading.set(false)
    }
  }
}
