import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core'
import type { LedgerEntry } from '@core/domain/types'
import { formatMoney } from '@core/lib/money'
import { categoryLabel } from '@core/services/finance.service'
import { I18n } from '../core/i18n'
import { Vault } from '../core/vault'
import { Icon } from './icon'

/** One record of the ledger, as the inside of a list row. */
@Component({
  selector: 'jb-entry-row',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex min-w-0 items-center gap-3 px-4 py-3 text-left' },
  template: `<span class="grid size-9 shrink-0 place-items-center rounded-full {{ income() ? 'bg-rise/10 text-rise' : 'bg-clay/10 text-clay-ink' }}">
      <jb-icon [name]="income() ? 'arrow-down-left' : 'arrow-up-right'" [size]="17" />
    </span>
    <span class="min-w-0 flex-1">
      <span class="flex items-center gap-1.5">
        <span class="truncate text-[15px] font-medium">{{ category() }}</span>
        @if (entry().hasReceipt) {
          <jb-icon name="paperclip" [size]="13" class="text-muted" />
        }
      </span>
      @if (entry().notes) {
        <span class="block truncate text-xs text-muted">{{ entry().notes }}</span>
      }
    </span>
    <span class="shrink-0 text-right">
      <span class="block text-[15px] font-medium tabular-nums {{ income() ? 'text-rise' : 'text-ink' }}">{{ income() ? '+' : '−' }}{{ amount() }}</span>
      <span class="sr-only">{{ income() ? t('tx.income') : t('tx.expense') }}</span>
      @if (entry().currency !== vault.currency()) {
        <span class="block text-[11px] text-brass">{{ entry().currency }}</span>
      }
    </span>`,
})
export class EntryRow {
  readonly entry = input.required<LedgerEntry>()
  protected readonly vault = inject(Vault)
  private readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly income = computed(() => this.entry().type === 'INCOME')
  protected readonly category = computed(() => categoryLabel(this.entry(), this.i18n.locale()))
  protected readonly amount = computed(() => formatMoney(this.entry().amountMinor, this.entry().currency, this.i18n.locale()))
}
