import { ChangeDetectionStrategy, Component, computed, effect, inject, untracked } from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { NavigationEnd, Router, RouterOutlet } from '@angular/router'
import { filter, map } from 'rxjs'
import { errorText } from '@core/lib/errors'
import { APP_VERSION } from '@core/lib/version'
import { clearShared } from './core/deliver'
import { I18n } from './core/i18n'
import { placeFor } from './core/navigation'
import { Theme } from './core/theme'
import { Vault } from './core/vault'
import { Brand } from './ui/bits'

const DATA_ERRORS = new Set(['FORMAT_TOO_NEW', 'RECORD_INVALID'])

@Component({
  selector: 'jb-root',
  imports: [RouterOutlet, Brand],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (vault.status() === 'error') {
      <div class="grid min-h-dvh place-content-center gap-4 p-6 text-center">
        <jb-brand />
        <p data-testid="boot-error" [attr.data-code]="bootError()" class="text-clay-ink">{{ bootText() }}</p>
        <p class="text-xs text-muted">v{{ version }}</p>
      </div>
    } @else if (settled()) {
      <router-outlet />
    } @else {
      <div class="grid min-h-dvh place-items-center"><jb-brand /></div>
    }`,
})
export class App {
  protected readonly vault = inject(Vault)
  protected readonly version = APP_VERSION
  private readonly i18n = inject(I18n)
  private readonly router = inject(Router)
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
  )
  protected readonly bootError = computed(() => this.vault.state().bootError ?? '')
  protected readonly bootText = computed(() => (DATA_ERRORS.has(this.bootError()) ? errorText(this.bootError(), this.i18n.t) : this.i18n.t('errors.sqlite')))
  private readonly place = computed(() => {
    const url = this.url()
    const { status, lockReason, user } = this.vault.state()
    if (url === undefined || status === 'checking' || status === 'error') return null
    return placeFor(url, status, lockReason, user?.mustChangePassword)
  })
  /** Nothing is shown on a page that this vault status does not allow, not even for the moment before it is left. */
  protected readonly settled = computed(() => this.place() !== null && this.place() === this.url())

  constructor() {
    inject(Theme)
    void clearShared()
    effect(() => {
      const place = this.place()
      const url = this.url()
      if (place !== null && place !== url) untracked(() => void this.router.navigateByUrl(place, { replaceUrl: true }))
    })
  }
}
