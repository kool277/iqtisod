import { Injectable, effect, signal } from '@angular/core'
import { readPreference, writePreference } from '@core/lib/preference'

export const THEMES = ['system', 'light', 'dark'] as const
export type ThemeSetting = (typeof THEMES)[number]

const THEME_KEY = 'moliya.theme'

@Injectable({ providedIn: 'root' })
export class Theme {
  readonly setting = signal<ThemeSetting>(THEMES.find((theme) => theme === readPreference(THEME_KEY)) ?? 'system')
  private readonly media = window.matchMedia('(prefers-color-scheme: dark)')
  private readonly systemDark = signal(this.media.matches)

  constructor() {
    this.media.addEventListener('change', () => this.systemDark.set(this.media.matches))
    effect(() => {
      const dark = this.setting() === 'system' ? this.systemDark() : this.setting() === 'dark'
      document.documentElement.classList.toggle('dark', dark)
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
    })
  }

  set(setting: ThemeSetting): void {
    writePreference(THEME_KEY, setting)
    this.setting.set(setting)
  }
}
