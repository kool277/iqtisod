import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core'
import { Router, RouterLink } from '@angular/router'
import type { SafeInput, SecureItem } from '@core/domain/safes'
import { subscriptionSummary } from '@core/domain/subscriptions'
import { toIsoDate } from '@core/lib/dates'
import { formatIsoDate, formatMoney, formatWhen } from '@core/lib/money'
import { createSafe, listOpenItems, listSafes } from '@core/services/safe.service'
import { I18n } from '../core/i18n'
import { Safes } from '../core/safes'
import { ErrorNote, SafeGlyph, Sheet } from '../ui/bits'
import { Button, Field, Secret } from '../ui/controls'
import { Icon } from '../ui/icon'
import { SafesGate } from './gate'
import { ItemLine } from './item-line'
import { SafeForm } from './safe-form'

function matches(item: SecureItem, needle: string): boolean {
  const fields = [item.title]
  if (item.kind === 'CARD') fields.push(item.bank, item.cardholder)
  if (item.kind === 'SUBSCRIPTION') fields.push(item.url, item.account)
  return fields.some((field) => field.toLocaleLowerCase().includes(needle))
}

@Component({
  selector: 'jb-safes-overview',
  imports: [Button, ErrorNote, Field, Icon, ItemLine, RouterLink, SafeForm, SafeGlyph, Secret, Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="grid grid-cols-1 gap-5">
    <div class="flex gap-2">
      <input jbField jbSecret type="search" data-testid="safes-search" [attr.aria-label]="t('safes.search')" [placeholder]="t('safes.search')" [value]="search()" (input)="search.set($any($event.target).value)" />
      <button jbButton type="button" data-testid="safe-new" class="shrink-0 px-3.5!" [attr.aria-label]="t('safes.newSafe')" (click)="creating.set(true)"><jb-icon name="plus" /></button>
    </div>
    <jb-error [error]="content().error" />
    @if (needle()) {
      <div data-testid="safes-search-results" class="divide-y divide-line overflow-hidden rounded-[20px] bg-card shadow-card">
        @for (item of results(); track item.id) {
          <a [routerLink]="['/app/safes', item.safeId]" [queryParams]="{ item: item.id }" data-testid="safe-item"><jb-item-line [item]="item" [extra]="names().get(item.safeId)" /></a>
        } @empty {
          <p class="p-5 text-sm text-muted">{{ t('safes.noResults') }}</p>
        }
      </div>
    } @else {
      <section data-testid="safe-grid" class="grid gap-3">
        @for (safe of visible(); track safe.id) {
          @if (safe.meta; as meta) {
            <a [routerLink]="['/app/safes', safe.id]" data-testid="safe-card" class="flex items-center gap-3 rounded-[20px] bg-card p-4 shadow-card active:bg-fill {{ meta.archived ? 'opacity-70' : '' }}">
              <jb-safe-glyph [kind]="meta.icon" [tone]="meta.color" />
              <span class="min-w-0 flex-1">
                <span class="block truncate font-display text-lg leading-tight">{{ meta.name }}</span>
                <span class="block truncate text-xs text-muted">{{ safe.itemCount }} {{ t('safes.items').toLocaleLowerCase() }}{{ meta.archived ? ' · ' + t('safes.archived') : '' }}{{ meta.description ? ' · ' + meta.description : '' }}</span>
              </span>
              @if (meta.requirePassword) {
                <jb-icon name="lock-keyhole" [size]="16" class="text-muted" />
              }
              <jb-icon name="chevron-right" class="text-muted" />
            </a>
          } @else {
            <p data-testid="safe-card" class="rounded-[20px] border border-dashed border-clay p-4 text-sm text-clay-ink">{{ t('safes.unreadable') }}</p>
          }
        }
      </section>
      @if (hasArchived()) {
        <label class="flex min-h-10 items-center gap-2 text-sm text-muted">
          <input type="checkbox" data-testid="safes-show-archived" [checked]="showArchived()" (change)="showArchived.set($any($event.target).checked)" />{{ t('safes.showArchived') }}
        </label>
      }
      @if (summary().totals.length > 0) {
        <section data-testid="subscription-summary" class="rounded-[20px] bg-card p-4 shadow-card">
          <h2 class="font-display text-xl">{{ t('safes.sub.upcoming') }}</h2>
          @for (total of totals(); track total.currency) {
            <p class="mt-2 text-sm"><span class="mr-1.5 font-medium tabular-nums">{{ total.monthly }}</span><span class="text-muted">{{ t('safes.sub.monthlyTotal') }}</span></p>
          }
          <ul class="mt-2 divide-y divide-line">
            @for (payment of payments(); track payment.itemId) {
              <li>
                <a [routerLink]="['/app/safes', payment.safeId]" [queryParams]="{ item: payment.itemId }" data-testid="upcoming-payment" class="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span class="min-w-0"><span class="block truncate font-medium">{{ payment.title }}</span><span class="text-xs text-muted">{{ payment.when }}</span></span>
                  <span class="shrink-0 tabular-nums">{{ payment.amount }}</span>
                </a>
              </li>
            } @empty {
              <li class="py-2 text-sm text-muted">{{ t('safes.sub.noUpcoming') }}</li>
            }
          </ul>
        </section>
      }
      <div class="flex gap-2">
        <a routerLink="/app/safes/trash" data-testid="safes-trash-link" class="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-fill text-sm font-medium"><jb-icon name="trash" [size]="15" />{{ t('safes.trash') }}</a>
        <button jbButton="quiet" type="button" data-testid="safes-lock" class="flex-1" (click)="safes.lock()"><jb-icon name="lock" [size]="15" />{{ t('safes.lock') }}</button>
      </div>
      <p data-testid="safes-last-unlock" class="text-center text-xs text-muted">{{ lastUnlock() }}</p>
    }
  </div>
  @if (creating()) {
    <jb-sheet [heading]="t('safes.newSafe')" (closed)="creating.set(false)">
      <jb-safe-form [submitLabel]="t('common.create')" [pending]="pending()" (saved)="create($event)"><jb-error [error]="error()" /></jb-safe-form>
    </jb-sheet>
  }`,
})
export class SafesOverview {
  protected readonly safes = inject(Safes)
  private readonly i18n = inject(I18n)
  private readonly router = inject(Router)
  protected readonly t = this.i18n.t
  private readonly today = toIsoDate(new Date())
  protected readonly search = signal('')
  protected readonly showArchived = signal(false)
  protected readonly creating = signal(false)
  protected readonly pending = signal(false)
  protected readonly error = signal<unknown>(null)
  protected readonly content = this.safes.watch(async (vault, keyring) => ({ safes: await listSafes(vault, keyring), items: (await listOpenItems(vault, keyring)).items }))
  private readonly all = computed(() => this.content().data?.safes ?? [])
  private readonly items = computed(() => this.content().data?.items ?? [])
  protected readonly names = computed(() => new Map(this.all().map((safe) => [safe.id, safe.meta?.name ?? ''])))
  protected readonly needle = computed(() => this.search().trim().toLocaleLowerCase())
  protected readonly results = computed(() => this.items().filter((item) => matches(item, this.needle())))
  protected readonly visible = computed(() => this.all().filter((safe) => this.showArchived() || !safe.meta?.archived))
  protected readonly hasArchived = computed(() => this.all().some((safe) => safe.meta?.archived))
  protected readonly summary = computed(() => subscriptionSummary(this.items(), this.today))
  protected readonly totals = computed(() => this.summary().totals.map((total) => ({ currency: total.currency, monthly: formatMoney(total.monthlyMinor, total.currency, this.i18n.locale()) })))
  protected readonly payments = computed(() =>
    this.summary().upcoming.map((payment) => ({
      ...payment,
      when: payment.daysLeft === 0 ? this.t('safes.sub.today') : formatIsoDate(payment.date, this.i18n.locale()),
      amount: formatMoney(payment.amountMinor, payment.currency, this.i18n.locale()),
    })),
  )
  protected readonly lastUnlock = computed(() => {
    const at = this.safes.previousUnlockAt()
    return at ? `${this.t('safes.lastUnlocked')}: ${formatWhen(at, this.i18n.locale())}` : this.t('safes.lastUnlockedNever')
  })

  protected async create(input: SafeInput): Promise<void> {
    if (this.pending()) return
    this.pending.set(true)
    this.error.set(null)
    try {
      const id = await this.safes.withKeyring((vault, keyring) => createSafe(vault, keyring, input), { dirty: true })
      this.creating.set(false)
      void this.router.navigate(['/app/safes', id])
    } catch (error) {
      this.error.set(error)
    } finally {
      this.pending.set(false)
    }
  }
}

@Component({
  selector: 'jb-safes-home',
  imports: [SafesGate, SafesOverview],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div data-testid="safes-page" class="grid grid-cols-1 gap-5">
    <h1 class="font-display text-3xl">{{ t('safes.title') }}</h1>
    <jb-safes-gate><ng-template><jb-safes-overview /></ng-template></jb-safes-gate>
  </div>`,
})
export class SafesHome {
  protected readonly t = inject(I18n).t
}
