import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core'
import { Router } from '@angular/router'
import type { EntryType, LedgerEntry } from '@core/domain/types'
import { formatIsoDate, formatMoney, minorToDecimal } from '@core/lib/money'
import { Permission } from '@core/rbac'
import { categoryLabel, listTransactions } from '@core/services/finance.service'
import { I18n } from '../core/i18n'
import { Period } from '../core/period'
import { Vault } from '../core/vault'
import { Field } from '../ui/controls'
import { EntryRow } from '../ui/entry-row'
import { Icon } from '../ui/icon'
import { PeriodPicker } from '../ui/period-picker'
import { EntryEditor } from './entry-editor'

const PAGE = 100
const TYPES = ['ALL', 'EXPENSE', 'INCOME'] as const

@Component({
  selector: 'jb-ledger',
  imports: [EntryEditor, EntryRow, Field, Icon, PeriodPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="grid grid-cols-1 gap-4">
    <h1 class="font-display text-3xl">{{ t('timeline.title') }}</h1>
    <jb-period-picker />
    <div class="flex rounded-xl bg-fill p-0.5" role="group" [attr.aria-label]="t('common.type')">
      @for (item of types; track item) {
        <button
          type="button"
          [attr.data-testid]="'type-' + item"
          [attr.aria-pressed]="type() === item"
          class="min-h-9 min-w-0 flex-1 truncate rounded-[10px] px-2 text-sm {{ type() === item ? 'bg-segment font-medium shadow-segment' : 'text-ink/80' }}"
          (click)="type.set(item)"
        >
          {{ t(item === 'ALL' ? 'common.all' : item === 'INCOME' ? 'tx.income' : 'tx.expense') }}
        </button>
      }
    </div>
    <label class="relative block">
      <span class="sr-only">{{ t('common.notes') }}</span>
      <jb-icon name="search" [size]="16" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input jbField data-testid="ledger-search" type="search" class="pl-9!" [placeholder]="t('common.category') + ', ' + t('common.notes').toLocaleLowerCase()" [value]="search()" (input)="search.set($any($event.target).value)" />
    </label>
    @for (day of days(); track day.date) {
      <section>
        <h2 class="px-1 pb-1 text-sm font-medium text-muted">{{ day.label }}</h2>
        <div class="divide-y divide-line overflow-hidden rounded-[20px] bg-card shadow-card">
          @for (entry of day.entries; track entry.id) {
            <button type="button" data-testid="tx-row" [attr.data-amount]="decimal(entry)" class="block w-full active:bg-fill" (click)="open(entry)"><jb-entry-row [entry]="entry" /></button>
          }
        </div>
      </section>
    } @empty {
      <p class="rounded-[20px] bg-card px-4 py-10 text-center text-sm text-muted shadow-card">{{ t('tx.empty') }}</p>
    }
    @if (found().length > limit()) {
      <button type="button" data-testid="show-more" class="min-h-11 text-sm font-medium text-accent-ink" (click)="limit.set(limit() + page)">{{ i18n.m('showMore') }}</button>
    }
    @if (canCreate()) {
      <button
        type="button"
        data-testid="add-transaction"
        [attr.aria-label]="t('tx.add')"
        class="fixed bottom-[calc(var(--safe-bottom)+4.75rem)] right-[max(1.25rem,calc(50vw-17rem))] z-20 grid size-14 place-items-center rounded-full bg-accent text-on-accent shadow-xl active:brightness-90"
        (click)="editing.set('new')"
      >
        <jb-icon name="plus" [size]="26" />
      </button>
    }
    @if (editing(); as target) {
      <jb-entry-editor [entry]="target === 'new' ? null : target" (closed)="close()" />
    }
  </div>`,
})
export class Ledger {
  /** From the address: a record the overview links to. */
  readonly entry = input<string>()
  private readonly vault = inject(Vault)
  private readonly period = inject(Period)
  private readonly router = inject(Router)
  protected readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly types = TYPES
  protected readonly page = PAGE
  protected readonly type = signal<EntryType | 'ALL'>('ALL')
  protected readonly search = signal('')
  protected readonly limit = signal(PAGE)
  protected readonly editing = signal<'new' | LedgerEntry | null>(null)
  protected readonly canCreate = computed(() => this.vault.can(Permission.CREATE_TRANSACTION))
  private readonly entries = computed(() => this.vault.read((vault) => listTransactions(vault, this.period.range(), this.type()), []))
  protected readonly found = computed(() => {
    const needle = this.search().trim().toLocaleLowerCase()
    if (!needle) return this.entries()
    const locale = this.i18n.locale()
    return this.entries().filter((entry) =>
      [categoryLabel(entry, locale), entry.notes ?? '', formatMoney(entry.amountMinor, entry.currency, locale), this.decimal(entry)].some((text) => text.toLocaleLowerCase().includes(needle)),
    )
  })
  protected readonly days = computed(() => {
    const locale = this.i18n.locale()
    const days: { date: string; label: string; entries: LedgerEntry[] }[] = []
    for (const entry of this.found().slice(0, this.limit())) {
      const last = days.at(-1)
      if (last?.date === entry.date) last.entries.push(entry)
      else days.push({ date: entry.date, label: formatIsoDate(entry.date, locale), entries: [entry] })
    }
    return days
  })

  constructor() {
    effect(() => {
      const id = this.entry()
      if (!id) return
      untracked(() => this.editing.set(this.entries().find((entry) => entry.id === id) ?? null))
    })
  }

  protected decimal(entry: LedgerEntry): string {
    return minorToDecimal(entry.amountMinor, entry.currency)
  }

  protected open(entry: LedgerEntry): void {
    this.editing.set(entry)
  }

  protected close(): void {
    this.editing.set(null)
    if (this.entry()) void this.router.navigate([], { queryParams: {}, replaceUrl: true })
  }
}
