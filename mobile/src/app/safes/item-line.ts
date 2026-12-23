import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core'
import { expiryStatus } from '@core/domain/cards'
import type { ItemKind, SecureItem } from '@core/domain/safes'
import { toIsoDate } from '@core/lib/dates'
import { itemSubtitle } from '@core/lib/item-text'
import { I18n } from '../core/i18n'
import { Icon, type IconName } from '../ui/icon'

export const KIND_ICONS: Record<ItemKind, IconName> = { CARD: 'credit-card', SUBSCRIPTION: 'repeat', NOTE: 'note' }

@Component({
  selector: 'jb-expiry-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium {{ status() === 'EXPIRED' ? 'bg-clay/15 text-clay-ink' : 'bg-brass-soft text-brass' }}">{{ t(status() === 'EXPIRED' ? 'safes.card.expired' : 'safes.card.expiresSoon') }}</span>`,
})
export class ExpiryBadge {
  readonly status = input.required<'SOON' | 'EXPIRED'>()
  protected readonly t = inject(I18n).t
}

/** One item of a safe, as the inside of a list row. */
@Component({
  selector: 'jb-item-line',
  imports: [ExpiryBadge, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex min-w-0 items-center gap-3 px-4 py-3 text-left' },
  template: `<span class="grid size-9 shrink-0 place-items-center rounded-xl bg-inset text-muted"><jb-icon [name]="icon()" [size]="17" /></span>
    <span class="min-w-0 flex-1">
      <span class="flex items-center gap-1.5">
        <span class="truncate text-[15px] font-medium">{{ item().title }}</span>
        @if (item().favorite) {
          <jb-icon name="star" [size]="12" class="text-brass" />
          <span class="sr-only">{{ t('safes.favorites') }}</span>
        }
      </span>
      <span class="block truncate text-xs text-muted">{{ extra() ? extra() + ' · ' : '' }}{{ subtitle() }}</span>
    </span>
    @if (expiry(); as status) {
      <jb-expiry-badge [status]="status" />
    }`,
})
export class ItemLine {
  readonly item = input.required<SecureItem>()
  readonly extra = input<string>()
  private readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly icon = computed(() => KIND_ICONS[this.item().kind])
  protected readonly subtitle = computed(() => itemSubtitle(this.item(), this.t, this.i18n.locale(), toIsoDate(new Date())))
  protected readonly expiry = computed(() => {
    const item = this.item()
    const status = item.kind === 'CARD' ? expiryStatus(item.expMonth, item.expYear, toIsoDate(new Date())) : 'OK'
    return status === 'OK' ? null : status
  })
}
