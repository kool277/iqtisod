import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core'
import { RouterLink } from '@angular/router'
import { readGroupChoice, writeGroupChoice, type GroupChoice } from '@core/lib/dashboard-group'
import { formatMoney, intlLocale, minorToDecimal } from '@core/lib/money'
import { Permission } from '@core/rbac'
import { listTransactions, loadDashboard } from '@core/services/finance.service'
import { listGroups } from '@core/services/group.service'
import { I18n } from '../core/i18n'
import { Period } from '../core/period'
import { Vault } from '../core/vault'
import { EntryRow } from '../ui/entry-row'
import { Icon } from '../ui/icon'
import { PeriodPicker } from '../ui/period-picker'

const RECENT = 5

@Component({
  selector: 'jb-overview',
  imports: [EntryRow, Icon, PeriodPicker, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="grid grid-cols-1 gap-4">
    <h1 class="font-display text-3xl">{{ t('dashboard.title') }}</h1>
    @if (groups().length > 1) {
      <select data-testid="dashboard-group" [attr.aria-label]="t('dashboard.group')" class="min-h-10 w-full rounded-full bg-card px-4 shadow-card" (change)="pickGroup($any($event.target).value)">
        <option value="" [selected]="groupId() === null">{{ t('dashboard.allGroups') }}</option>
        @for (group of groups(); track group.id) {
          <option [value]="group.id" [selected]="groupId() === group.id">{{ group.name }}</option>
        }
      </select>
    }
    <jb-period-picker />
    @if (data(); as data) {
      <section class="card-unfold rounded-[20px] bg-card p-5 shadow-card">
        <p class="text-sm text-muted">{{ t('kpi.net') }}</p>
        <p data-testid="kpi-net" [attr.data-amount]="decimal(data.net)" class="mt-1 font-display text-[length:clamp(1.5rem,9vw,2.5rem)] leading-tight tabular-nums [overflow-wrap:anywhere]">{{ money(data.net) }}</p>
        <dl class="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
          <div class="min-w-0">
            <dt class="text-xs text-muted">{{ t('kpi.income') }}</dt>
            <dd data-testid="kpi-income" [attr.data-amount]="decimal(data.income)" class="font-medium tabular-nums text-rise [overflow-wrap:anywhere]">{{ money(data.income) }}</dd>
          </div>
          <div class="min-w-0">
            <dt class="text-xs text-muted">{{ t('kpi.expense') }}</dt>
            <dd data-testid="kpi-expense" [attr.data-amount]="decimal(data.expense)" class="font-medium tabular-nums text-clay-ink [overflow-wrap:anywhere]">{{ money(data.expense) }}</dd>
          </div>
        </dl>
        <p class="mt-3 text-xs text-muted">{{ t('kpi.savings') }}: <span class="tabular-nums">{{ savings() }}</span></p>
      </section>
      @if (data.otherCurrencies.length > 0) {
        <section data-testid="other-currencies" class="rounded-[20px] bg-card px-5 py-4 shadow-card">
          <h2 class="text-sm text-muted">{{ t('dashboard.otherCurrencies') }}</h2>
          <ul class="mt-2 grid gap-1 text-sm tabular-nums">
            @for (row of data.otherCurrencies; track row.currency) {
              <li class="flex flex-wrap gap-x-3">
                <span class="font-medium">{{ row.currency }}</span>
                <span class="text-rise">+{{ money(row.income, row.currency) }}</span>
                <span class="text-clay-ink">−{{ money(row.expense, row.currency) }}</span>
              </li>
            }
          </ul>
        </section>
      }
      @if (categories().length > 0) {
        <section class="rounded-[20px] bg-card px-5 py-4 shadow-card">
          <h2 class="font-display text-xl">{{ t('chart.byCategory') }}</h2>
          <ul class="mt-3 grid gap-3" data-testid="categories">
            @for (row of categories(); track row.label) {
              <li>
                <p class="flex items-baseline justify-between gap-3 text-sm">
                  <span class="min-w-0 truncate">{{ row.label }}</span>
                  <span class="shrink-0 tabular-nums">{{ money(row.total) }}</span>
                </p>
                <div class="mt-1.5 h-2 overflow-hidden rounded-full bg-fill"><div class="h-full rounded-full bg-accent" [style.width.%]="row.share"></div></div>
              </li>
            }
          </ul>
        </section>
      }
    }
    @if (canRead()) {
      <section>
        <div class="flex items-center justify-between px-1">
          <h2 class="font-display text-xl">{{ i18n.m('recent') }}</h2>
          <a routerLink="/app/transactions" class="py-2 text-sm text-accent-ink">{{ i18n.m('seeAll') }}</a>
        </div>
        <div class="mt-1 divide-y divide-line overflow-hidden rounded-[20px] bg-card shadow-card" data-testid="recent">
          @for (entry of recent(); track entry.id) {
            <a routerLink="/app/transactions" [queryParams]="{ entry: entry.id }" class="block active:bg-fill"><jb-entry-row [entry]="entry" /></a>
          } @empty {
            <p class="px-4 py-6 text-center text-sm text-muted">{{ t('tx.empty') }}</p>
          }
        </div>
      </section>
    }
    <a routerLink="/app/rates" data-testid="rates-link" class="flex min-h-12 items-center gap-3 rounded-[20px] bg-card px-4 shadow-card active:bg-fill">
      <jb-icon name="arrow-left-right" class="text-muted" />
      <span class="flex-1 text-[15px]">{{ t('fx.title') }}</span>
      <jb-icon name="chevron-right" class="text-muted" />
    </a>
  </div>`,
})
export class Overview {
  private readonly vault = inject(Vault)
  private readonly period = inject(Period)
  protected readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly groups = computed(() => this.vault.read((vault) => listGroups(vault), []))
  private readonly choice = signal<GroupChoice>(readGroupChoice(this.groups()))
  protected readonly groupId = computed(() => {
    const choice = this.choice()
    return choice != null && this.groups().some((group) => group.id === choice) ? choice : null
  })
  protected readonly data = computed(() => this.vault.read((vault) => loadDashboard(vault, this.period.range(), this.i18n.locale(), this.groupId()), null))
  protected readonly categories = computed(() => {
    const rows = [...(this.data()?.categories ?? [])].sort((left, right) => right.total - left.total)
    const most = rows[0]?.total ?? 0
    return rows.map((row) => ({ ...row, share: most > 0 ? (row.total / most) * 100 : 0 }))
  })
  protected readonly canRead = computed(() => this.vault.can(Permission.READ_TRANSACTIONS))
  protected readonly recent = computed(() => {
    if (!this.canRead()) return []
    const group = this.groupId()
    const entries = this.vault.read((vault) => listTransactions(vault, this.period.range()), [])
    return entries.filter((entry) => group === null || entry.groupId === group).slice(0, RECENT)
  })
  protected readonly savings = computed(
    () => `${new Intl.NumberFormat(intlLocale(this.i18n.locale()), { maximumFractionDigits: 1 }).format(this.data()?.savingsRate ?? 0)}%`,
  )

  protected money(minor: number, currency = this.vault.currency()): string {
    return formatMoney(minor, currency, this.i18n.locale())
  }

  protected decimal(minor: number): string {
    return minorToDecimal(minor, this.vault.currency())
  }

  protected pickGroup(value: string): void {
    const next = value === '' ? null : Number(value)
    this.choice.set(next)
    writeGroupChoice(next)
  }
}
