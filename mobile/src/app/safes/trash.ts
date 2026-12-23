import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core'
import { listTrash, restoreItems, restoreSafe } from '@core/services/safe.service'
import { I18n } from '../core/i18n'
import { Safes } from '../core/safes'
import { BackLink } from '../ui/back-link'
import { ErrorNote } from '../ui/bits'
import { SafesGate } from './gate'

@Component({
  selector: 'jb-trash-list',
  imports: [ErrorNote],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<jb-error [error]="content().error ?? error()" />
    @if (content().data; as data) {
      <ul class="divide-y divide-line overflow-hidden rounded-[20px] bg-card shadow-card">
        @for (safe of data.safes; track safe.id) {
          <li data-testid="trash-safe" class="flex items-center gap-3 px-4 py-3">
            <span class="min-w-0 flex-1"><span class="block truncate font-medium">{{ safe.meta?.name ?? t('safes.unreadable') }}</span><span class="text-xs text-muted">{{ t('safes.daysLeft') }}: {{ safe.daysLeft }}</span></span>
            <button type="button" data-testid="trash-restore-safe" class="min-h-11 shrink-0 text-sm text-accent-ink" (click)="restore('safe', safe.id)">{{ t('safes.restore') }}</button>
          </li>
        }
        @for (item of data.items; track item.id) {
          <li data-testid="trash-item" class="flex items-center gap-3 px-4 py-3">
            <span class="min-w-0 flex-1"><span class="block truncate font-medium">{{ item.title }}</span><span class="block truncate text-xs text-muted">{{ item.safeName ? item.safeName + ' · ' : '' }}{{ t('safes.daysLeft') }}: {{ item.daysLeft }}</span></span>
            <button type="button" data-testid="trash-restore-item" class="min-h-11 shrink-0 text-sm text-accent-ink" (click)="restore('item', item.id)">{{ t('safes.restore') }}</button>
          </li>
        }
        @if (data.safes.length + data.items.length === 0) {
          <li class="p-6 text-center text-sm text-muted">{{ t('safes.emptyTrash') }}</li>
        }
      </ul>
    }`,
})
export class TrashList {
  private readonly safes = inject(Safes)
  protected readonly t = inject(I18n).t
  protected readonly error = signal<unknown>(null)
  protected readonly content = this.safes.watch((vault, keyring) => listTrash(vault, keyring))

  protected async restore(kind: 'safe' | 'item', id: string): Promise<void> {
    this.error.set(null)
    try {
      await this.safes.withKeyring((vault, keyring) => (kind === 'safe' ? restoreSafe(vault, keyring, id) : restoreItems(vault, keyring, [id])), { dirty: true })
    } catch (error) {
      this.error.set(error)
    }
  }
}

@Component({
  selector: 'jb-trash',
  imports: [BackLink, SafesGate, TrashList],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div data-testid="safes-trash" class="grid grid-cols-1 gap-4">
    <jb-back to="/app/safes" [label]="t('safes.title')" />
    <h1 class="font-display text-3xl">{{ t('safes.trash') }}</h1>
    <p class="text-sm text-muted">{{ t('safes.trashIntro') }}</p>
    <jb-safes-gate><ng-template><jb-trash-list /></ng-template></jb-safes-gate>
  </div>`,
})
export class Trash {
  protected readonly t = inject(I18n).t
}
