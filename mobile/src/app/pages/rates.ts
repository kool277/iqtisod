import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core'
import { AppError } from '@core/domain/errors'
import { FX_BASE, FX_DIRECTIONS, FX_SOURCE_PAGES, changePercent, convert, crossVia, displayRate, isStale, type FxQuote, type FxSnapshot } from '@core/domain/fx'
import { toIsoDate } from '@core/lib/dates'
import { formatDecimal } from '@core/lib/decimal'
import { errorText } from '@core/lib/errors'
import { formatIsoDate, formatWhen, intlLocale } from '@core/lib/money'
import { fillTemplate } from '@core/lib/template'
import { cacheSnapshot, fetchLatestSnapshot, parseAmountInput, preferNewer, readCachedSnapshot, type LoadedSnapshot } from '@core/services/fx.service'
import { I18n } from '../core/i18n'
import { BackLink } from '../ui/back-link'
import { Button, Field } from '../ui/controls'
import { Icon } from '../ui/icon'

/** The site publishes the rates at its root, one level above this app. A packaged app reads them from the site. */
const ratesBase = () => (__NATIVE__ ? 'https://jaybi.uz/' : new URL('../', document.baseURI).href)

@Component({
  selector: 'jb-rates',
  imports: [BackLink, Button, Field, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="grid grid-cols-1 gap-4" data-testid="fx-panel" [attr.aria-busy]="loading()">
    <jb-back to="/app/more" [label]="i18n.m('more')" />
    <div class="flex items-start justify-between gap-3">
      <div>
        <h1 class="font-display text-3xl">{{ t('fx.title') }}</h1>
        <p class="text-sm text-muted">{{ t('fx.subtitle') }}</p>
      </div>
      <button type="button" data-testid="fx-refresh" [attr.aria-label]="t('fx.refresh')" [disabled]="loading()" class="grid size-10 shrink-0 place-items-center rounded-full bg-fill text-muted disabled:opacity-60" (click)="refresh()">
        <jb-icon name="refresh" [class.animate-spin]="loading()" />
      </button>
    </div>
    @if (snapshot(); as data) {
      @if (failure(); as why) {
        <p role="status" data-testid="fx-notice" class="rounded-2xl bg-brass-soft px-4 py-3 text-sm">{{ t(why === 'offline' ? 'fx.offlineCached' : 'fx.refreshFailed') }}</p>
      }
      <form class="grid gap-3 rounded-[20px] bg-card p-4 shadow-card" (submit)="$event.preventDefault()">
        <h2 class="font-display text-xl">{{ t('fx.converter') }}</h2>
        <label class="block">
          <span class="mb-1.5 block text-sm">{{ t('fx.amount') }} · {{ direction().from }}</span>
          <input jbField data-testid="fx-amount" inputmode="decimal" autocomplete="off" class="tabular-nums" [value]="amount()" (input)="amount.set($any($event.target).value)" />
        </label>
        <div class="flex items-end gap-2">
          <label class="block min-w-0 flex-1">
            <span class="mb-1.5 block text-sm">{{ t('fx.direction') }}</span>
            <select jbField data-testid="fx-direction" (change)="selected.set($any($event.target).value)">
              @for (item of directions; track item.id) {
                <option [value]="item.id" [selected]="item.id === direction().id">{{ item.from }} → {{ item.to }}</option>
              }
            </select>
          </label>
          <button jbButton="quiet" type="button" data-testid="fx-swap" [attr.aria-label]="t('fx.swap')" (click)="selected.set(direction().to + '-' + direction().from)"><jb-icon name="arrow-left-right" /></button>
        </div>
        <output data-testid="fx-result" aria-live="polite" [attr.data-amount]="outcome().result?.rounded?.toString() ?? ''" class="block">
          <span class="block text-sm text-muted">{{ t('fx.result') }}</span>
          <span class="block font-display text-3xl leading-tight tabular-nums [overflow-wrap:anywhere]">{{ resultText() }}</span>
        </output>
        @if (outcome().error; as code) {
          <p role="alert" data-testid="fx-amount-error" class="text-sm text-clay-ink">{{ errorText(code, t) }}</p>
        }
      </form>
      @for (quote of quotes(); track quote.id) {
        <article data-testid="fx-pair" class="rounded-[20px] bg-card p-4 shadow-card">
          <h2 class="flex flex-wrap items-baseline justify-between gap-2 font-semibold">
            <span>{{ base }} / {{ quote.id }} <span class="text-sm font-normal text-muted">{{ quote.name }}</span></span>
            @if (quote.stale) {
              <span class="rounded-full bg-brass-soft px-2 py-0.5 text-xs font-medium text-brass">{{ t('fx.stale') }}</span>
            }
          </h2>
          @for (line of quote.lines; track line.text) {
            <p class="mt-2 font-display text-xl tabular-nums [overflow-wrap:anywhere]">{{ line.text }}</p>
            @if (line.change) {
              <p class="text-xs tabular-nums {{ line.trend > 0 ? 'text-rise' : line.trend < 0 ? 'text-clay-ink' : 'text-muted' }}">{{ line.change }}</p>
            }
          }
          <p class="mt-3 flex flex-wrap gap-x-3 border-t border-line pt-2 text-xs text-muted">
            <span>{{ quote.date }}</span>
            <a [href]="quote.page" target="_blank" rel="noopener noreferrer" class="underline underline-offset-2">{{ quote.source }}</a>
            @if (quote.via) {
              <span>{{ quote.via }}</span>
            }
          </p>
        </article>
      }
      <p class="text-xs text-muted">{{ fill(t('fx.published'), { when: published() }) }}</p>
    } @else if (loading()) {
      <p class="py-10 text-center text-sm text-muted">{{ t('fx.loading') }}</p>
    } @else {
      <p role="alert" data-testid="fx-error" class="rounded-2xl bg-clay/10 px-4 py-3 text-sm text-clay-ink">{{ t(failure() === 'offline' ? 'fx.offline' : 'fx.unavailable') }}</p>
      <button jbButton="quiet" type="button" data-testid="fx-retry" (click)="refresh()">{{ t('fx.retry') }}</button>
    }
    <p class="text-xs text-muted">{{ t('fx.disclaimer') }}</p>
  </div>`,
})
export class Rates {
  protected readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly fill = fillTemplate
  protected readonly errorText = errorText
  protected readonly base = FX_BASE
  protected readonly directions = FX_DIRECTIONS
  private readonly loaded = signal<LoadedSnapshot | null>(readCachedSnapshot())
  protected readonly loading = signal(false)
  protected readonly failure = signal<'offline' | 'unavailable' | null>(null)
  protected readonly amount = signal('100')
  protected readonly selected = signal('USD-UZS')
  protected readonly snapshot = computed<FxSnapshot | null>(() => this.loaded()?.snapshot ?? null)
  protected readonly direction = computed(() => FX_DIRECTIONS.find((item) => item.id === this.selected()) ?? FX_DIRECTIONS[1])
  private readonly intl = computed(() => intlLocale(this.i18n.locale()))

  protected readonly outcome = computed(() => {
    const direction = this.direction()
    const quote = this.snapshot()?.quotes.find((item) => item.quote === direction.quote)
    if (!quote) return { result: null, error: null }
    try {
      return { result: convert(parseAmountInput(this.amount(), direction.from), quote, direction.inverse), error: null }
    } catch (error) {
      return { result: null, error: error instanceof AppError ? error.code : 'AMOUNT' }
    }
  })
  protected readonly resultText = computed(() => {
    const { result } = this.outcome()
    return result ? `${formatDecimal(result.rounded, this.intl())} ${this.direction().to}` : '—'
  })
  protected readonly published = computed(() => formatWhen(this.snapshot()?.generatedAt ?? '', this.i18n.locale()))
  protected readonly quotes = computed(() => {
    const today = toIsoDate(new Date())
    const locale = this.i18n.locale()
    return (this.snapshot()?.quotes ?? []).map((quote) => ({
      id: quote.quote,
      name: this.t(`fx.currencies.${quote.quote}`),
      stale: isStale(quote.date, today),
      lines: [this.line(quote, false), this.line(quote, true)],
      date: fillTemplate(this.t('fx.rateDate'), { date: formatIsoDate(quote.date, locale) }),
      page: FX_SOURCE_PAGES[quote.source],
      source: this.t(`fx.sources.${quote.source}`),
      via: quote.legs ? fillTemplate(this.t('fx.crossVia'), { via: crossVia(quote.legs) }) : null,
    }))
  })

  constructor() {
    void this.refresh()
    const onOnline = () => void this.refresh()
    window.addEventListener('online', onOnline)
    inject(DestroyRef).onDestroy(() => window.removeEventListener('online', onOnline))
  }

  protected async refresh(): Promise<void> {
    this.loading.set(true)
    try {
      const current = this.loaded()
      const next = preferNewer(current, await fetchLatestSnapshot((input, init) => fetch(input, init), ratesBase()))
      if (next.snapshot.digest !== current?.snapshot.digest) {
        cacheSnapshot(next)
        this.loaded.set(next)
      }
      this.failure.set(null)
    } catch {
      this.failure.set(navigator.onLine === false ? 'offline' : 'unavailable')
    } finally {
      this.loading.set(false)
    }
  }

  private line(quote: FxQuote, inverse: boolean) {
    const [from, to] = inverse ? [quote.quote, FX_BASE] : [FX_BASE, quote.quote]
    const change = quote.previous ? changePercent(quote, inverse) : null
    const trend = change?.sign() ?? 0
    const date = quote.previous ? formatIsoDate(quote.previous.date, this.i18n.locale()) : ''
    const text = change && (trend === 0 ? fillTemplate(this.t('fx.unchanged'), { date }) : fillTemplate(this.t('fx.change'), { change: `${trend > 0 ? '+' : ''}${formatDecimal(change, this.intl())}%`, date }))
    return { text: `1 ${from} = ${formatDecimal(displayRate(quote, inverse), this.intl())} ${to}`, change: text, trend }
  }
}
