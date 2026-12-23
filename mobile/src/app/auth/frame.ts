import { ChangeDetectionStrategy, Component } from '@angular/core'
import { APP_VERSION } from '@core/lib/version'
import { Brand, Preferences } from '../ui/bits'

@Component({
  selector: 'jb-auth-frame',
  imports: [Brand, Preferences],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<main class="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-[calc(var(--safe-bottom)+1rem)] pt-[calc(var(--safe-top)+0.75rem)]">
    <jb-preferences />
    <ng-content select="[scene]" />
    <div class="mt-6"><jb-brand /></div>
    <ng-content />
    <p class="mt-auto pt-8 text-center text-xs text-muted">v{{ version }}</p>
  </main>`,
})
export class AuthFrame {
  protected readonly version = APP_VERSION
}
