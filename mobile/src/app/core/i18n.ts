import { Injectable, effect, signal } from '@angular/core'
import {
  LOCALE_KEY,
  detectLocale,
  hasKeysMessages,
  hasLocale,
  htmlLang,
  loadKeysMessages,
  loadLocale,
  translate,
  type Locale,
  type MessageKey,
} from '@core/i18n'
import { writePreference } from '@core/lib/preference'
import { mobileMessages, type MobileKey } from './mobile-messages'

@Injectable({ providedIn: 'root' })
export class I18n {
  readonly locale = signal<Locale>(detectLocale())
  /** Counts the lazily loaded catalogs, so a template that shows their strings renders again once they arrive. */
  private readonly loaded = signal(0)
  private requested = this.locale()

  /** Bound, so that components can expose it to their templates as `t`. */
  readonly t = (key: MessageKey): string => {
    this.loaded()
    return translate(this.locale(), key)
  }

  readonly m = (key: MobileKey): string => mobileMessages[this.locale()][key]

  constructor() {
    effect(() => {
      document.documentElement.lang = htmlLang(this.locale())
    })
  }

  async setLocale(next: Locale): Promise<void> {
    writePreference(LOCALE_KEY, next)
    this.requested = next
    if (!hasLocale(next)) await loadLocale(next).catch(() => undefined)
    if (this.requested === next) this.locale.set(next)
  }

  /** Whether the `keys.*` strings are here; asks for them when they are not. Call it from a template or a computed. */
  readonly keysReady = (): boolean => {
    this.loaded()
    const locale = this.locale()
    if (hasKeysMessages(locale)) return true
    void loadKeysMessages(locale).then(
      () => this.loaded.update((value) => value + 1),
      () => undefined,
    )
    return false
  }
}
