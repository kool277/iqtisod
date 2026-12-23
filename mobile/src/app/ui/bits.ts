import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, signal, type Signal } from '@angular/core'
import { formatFingerprint } from '@core/crypto/sign'
import { AuthError } from '@core/domain/errors'
import type { SafeColor, SafeIcon } from '@core/domain/safes'
import { LOCALES, type Locale } from '@core/i18n'
import { textForError } from '@core/lib/errors'
import { formatWait } from '@core/lib/throttle'
import { BRAND_MARK } from './brand-mark'
import { I18n } from '../core/i18n'
import { THEMES, Theme } from '../core/theme'
import { Icon, type IconName } from './icon'

/** What went wrong, in words. `error` is a caught error or text; safes word a wrong password their own way. */
@Component({
  selector: 'jb-error',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Without a message it takes no room, so the gaps of the form around it do not add up.
  host: { class: 'block empty:hidden' },
  template: `@if (text(); as message) {
    <p role="alert" data-testid="form-error" class="rounded-xl bg-clay/10 px-3 py-2 text-sm text-clay-ink">{{ message }}</p>
  }`,
})
export class ErrorNote {
  readonly error = input<unknown>(null)
  readonly own = input(false)
  private readonly i18n = inject(I18n)
  protected readonly text = computed(() => {
    const error = this.error()
    if (error === null || error === undefined || typeof error === 'string') return error || null
    return this.own() && error instanceof AuthError ? this.i18n.t('safes.wrongPassword') : textForError(error, this.i18n.t)
  })
}

@Component({
  selector: 'jb-brand',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span data-testid="brand-lockup" class="inline-flex items-baseline gap-3">
    <span dir="rtl" lang="ar" aria-hidden="true" class="font-brand text-4xl leading-none">{{ mark }}</span>
    <span class="font-display text-2xl leading-none">Jaybi</span>
  </span>`,
})
export class Brand {
  protected readonly mark = BRAND_MARK
}

/** Sheets can stack, such as the password prompt over an item; the page scrolls again once the last one closes. */
let openSheets = 0

/** The sheet that slides up from the bottom, for forms and details. */
@Component({
  selector: 'jb-sheet',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="backdrop-in fixed inset-0 z-40 flex items-end justify-center bg-black/40" (mousedown)="$event.target === $event.currentTarget && closed.emit()">
    <div role="dialog" aria-modal="true" [attr.aria-label]="heading()" class="sheet-in flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-[24px] bg-elevated shadow-2xl">
      <header class="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
        <h2 class="min-w-0 break-words font-display text-xl">{{ heading() }}</h2>
        <button type="button" data-testid="sheet-close" [attr.aria-label]="t('common.close')" class="grid size-9 shrink-0 place-items-center rounded-full bg-fill text-muted" (click)="closed.emit()">
          <jb-icon name="x" />
        </button>
      </header>
      <div class="min-h-0 overflow-y-auto overscroll-contain px-5 pb-[calc(var(--safe-bottom)+1.25rem)] pt-2"><ng-content /></div>
    </div>
  </div>`,
  host: { '(window:keydown.escape)': 'closed.emit()' },
})
export class Sheet {
  readonly heading = input.required<string>()
  readonly closed = output<void>()
  protected readonly t = inject(I18n).t

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement
    const previous = document.activeElement
    openSheets += 1
    document.body.style.overflow = 'hidden'
    afterNextRender(() => host.querySelector<HTMLElement>('[data-testid="sheet-close"]')?.focus({ preventScroll: true }))
    inject(DestroyRef).onDestroy(() => {
      openSheets -= 1
      if (openSheets === 0) document.body.style.overflow = ''
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    })
  }
}

const SAFE_COLORS: Record<SafeColor, string> = {
  pine: 'bg-rise/15 text-rise',
  brass: 'bg-brass-soft text-brass',
  clay: 'bg-clay/15 text-clay-ink',
  slate: 'bg-muted/15 text-muted',
}

@Component({
  selector: 'jb-safe-glyph',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="grid size-11 shrink-0 place-items-center rounded-xl {{ color() }}"><jb-icon [name]="icon()" [size]="20" /></span>`,
})
export class SafeGlyph {
  readonly kind = input.required<SafeIcon>()
  readonly tone = input.required<SafeColor>()
  protected readonly icon = computed<IconName>(() => this.kind())
  protected readonly color = computed(() => SAFE_COLORS[this.tone()] ?? SAFE_COLORS.pine)
}

/** The founder key's fingerprint, grouped for reading out loud. */
@Component({
  selector: 'jb-fingerprint',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="flex flex-wrap items-center gap-3 rounded-2xl bg-inset px-4 py-3">
    <code data-testid="fingerprint" class="min-w-0 break-words font-mono text-lg tracking-wider">{{ text() }}</code>
    <button type="button" class="min-h-11 text-sm text-accent-ink" (click)="copy()">{{ copied() ? t('keys.notice.copied') : t('keys.notice.copy') }}</button>
  </div>`,
})
export class Fingerprint {
  readonly value = input.required<string>()
  protected readonly text = computed(() => formatFingerprint(this.value()))
  protected readonly copied = signal(false)
  protected readonly t = inject(I18n).t

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.text())
      this.copied.set(true)
    } catch {
      this.copied.set(false)
    }
  }
}

const LOCALE_LABELS: Record<Locale, string> = { 'uz-Latn': 'Oʻzbekcha', 'uz-Cyrl': 'Ўзбекча', ru: 'Русский', en: 'English' }

@Component({
  selector: 'jb-preferences',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="flex items-center justify-between gap-2">
    <select data-testid="language-select" [attr.aria-label]="t('lang.label')" class="min-h-10 rounded-full bg-fill px-4" (change)="pick($any($event.target).value)">
      @for (item of locales; track item) {
        <option [value]="item" [selected]="item === i18n.locale()">{{ labels[item] }}</option>
      }
    </select>
    <div class="flex rounded-full bg-fill p-1" role="group" [attr.aria-label]="t('theme.label')">
      @for (item of themes; track item) {
        <button
          type="button"
          [attr.data-testid]="'theme-' + item"
          [attr.aria-pressed]="theme.setting() === item"
          [attr.aria-label]="t(names[item])"
          class="grid h-8 w-10 place-items-center rounded-full {{ theme.setting() === item ? 'bg-segment text-ink shadow-segment' : 'text-muted' }}"
          (click)="theme.set(item)"
        >
          <jb-icon [name]="icons[item]" [size]="16" />
        </button>
      }
    </div>
  </div>`,
})
export class Preferences {
  protected readonly i18n = inject(I18n)
  protected readonly theme = inject(Theme)
  protected readonly t = this.i18n.t
  protected readonly locales = LOCALES
  protected readonly labels = LOCALE_LABELS
  protected readonly themes = THEMES
  protected readonly names = { system: 'theme.system', light: 'theme.light', dark: 'theme.dark' } as const
  protected readonly icons: Record<(typeof THEMES)[number], IconName> = { system: 'monitor', light: 'sun', dark: 'moon' }

  protected pick(locale: Locale): void {
    void this.i18n.setLocale(locale)
  }
}

/** Counts down to when another attempt is allowed. Create it with a component, which stops it. */
export function countdown(): { remaining: Signal<number>; start: (ms: number) => void } {
  const until = signal(0)
  const now = signal(Date.now())
  const remaining = computed(() => Math.max(0, until() - now()))
  let timer: number | null = null
  const stop = () => {
    if (timer !== null) window.clearInterval(timer)
    timer = null
  }
  inject(DestroyRef).onDestroy(stop)
  return {
    remaining,
    start(ms) {
      stop()
      now.set(Date.now())
      until.set(ms > 0 ? Date.now() + ms : 0)
      timer = window.setInterval(() => {
        now.set(Date.now())
        if (remaining() === 0) stop()
      }, 500)
    },
  }
}

@Component({
  selector: 'jb-throttled',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (remaining() > 0) {
    <p role="alert" data-testid="throttled" class="rounded-xl bg-clay/10 px-3 py-2 text-sm text-clay-ink">
      {{ t('security.throttled') }} <span class="font-mono tabular-nums">{{ wait() }}</span>
    </p>
  }`,
})
export class Throttled {
  readonly remaining = input.required<number>()
  protected readonly wait = computed(() => formatWait(this.remaining()))
  protected readonly t = inject(I18n).t
}
