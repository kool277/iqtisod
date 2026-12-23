import { provideZonelessChangeDetection } from '@angular/core'
import { bootstrapApplication } from '@angular/platform-browser'
import { provideRouter, withComponentInputBinding, withHashLocation, withInMemoryScrolling } from '@angular/router'
import { detectLocale, loadLocale, translate } from '@core/i18n'
import { App } from './app/app'
import { routes } from './app/routes'
import './styles.css'

function isFramed(): boolean {
  if (__NATIVE__) return false
  if (typeof window.__moliyaFramed === 'boolean') return window.__moliyaFramed
  try {
    return window.top !== window.self
  } catch {
    return true
  }
}

/** A page that another site frames could be overlaid to trick taps, so the app only offers a way out. */
function renderFramed(): void {
  const locale = detectLocale()
  const box = document.createElement('main')
  box.className = 'mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 p-6 text-center'
  const title = document.createElement('p')
  title.className = 'text-base font-semibold text-ink'
  title.textContent = translate(locale, 'framed.title')
  const link = document.createElement('a')
  link.className = 'rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent'
  link.href = `${window.location.origin}${window.location.pathname}`
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  link.textContent = translate(locale, 'framed.open')
  box.append(title, link)
  document.querySelector('jb-root')?.replaceChildren(box)
}

void loadLocale(detectLocale())
  .catch(() => undefined)
  .then(() => {
    if (isFramed()) return renderFramed()
    return bootstrapApplication(App, {
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(routes, withHashLocation(), withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'enabled' })),
      ],
    }).then(() => undefined)
  })
