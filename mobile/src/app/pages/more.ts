import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core'
import { RouterLink } from '@angular/router'
import type { MessageKey } from '@core/i18n'
import { APP_VERSION } from '@core/lib/version'
import { Permission } from '@core/rbac'
import { I18n } from '../core/i18n'
import { Vault } from '../core/vault'
import { Preferences } from '../ui/bits'
import { Icon, type IconName } from '../ui/icon'

type Row = { path: string; testId: string; icon: IconName; tint: string; label: MessageKey }

@Component({
  selector: 'jb-more',
  imports: [Icon, Preferences, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="grid grid-cols-1 gap-5">
    <h1 class="font-display text-3xl">{{ i18n.m('more') }}</h1>
    <p class="-mt-3 break-all text-sm text-muted">{{ vault.user()?.email }}</p>
    <nav class="divide-y divide-line overflow-hidden rounded-[20px] bg-card shadow-card">
      @for (row of rows(); track row.path) {
        <a [routerLink]="row.path" [attr.data-testid]="row.testId" class="flex min-h-13 items-center gap-3 px-4 active:bg-fill">
          <span class="grid size-7 place-items-center rounded-[8px] text-white {{ row.tint }}"><jb-icon [name]="row.icon" [size]="16" /></span>
          <span class="min-w-0 flex-1 text-[15px]">{{ t(row.label) }}</span>
          <jb-icon name="chevron-right" class="text-muted" />
        </a>
      }
    </nav>
    <jb-preferences />
    <section class="rounded-[20px] bg-card p-4 text-sm shadow-card">
      @if (native) {
        <p class="text-muted">{{ i18n.m('nativeBody') }}</p>
      } @else {
        <p class="text-muted">{{ i18n.m('fullBody') }}</p>
        <a href="../" data-testid="full-version" class="mt-2 inline-flex min-h-11 items-center gap-1.5 font-medium text-accent-ink">{{ i18n.m('fullTitle') }}<jb-icon name="external-link" [size]="15" /></a>
      }
    </section>
    <p class="text-center text-xs text-muted">Jaybi {{ version }}</p>
  </div>`,
})
export class More {
  protected readonly vault = inject(Vault)
  protected readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly native = __NATIVE__
  protected readonly version = APP_VERSION
  protected readonly rows = computed<Row[]>(() => [
    { path: '/app/account', testId: 'nav-account', icon: 'user', tint: 'bg-sys-cyan', label: 'nav.account' },
    { path: '/app/rates', testId: 'nav-rates', icon: 'arrow-left-right', tint: 'bg-sys-green', label: 'fx.title' },
    ...(this.vault.can(Permission.EXPORT_VAULT) ? [{ path: '/app/backup', testId: 'nav-backup', icon: 'archive', tint: 'bg-sys-purple', label: 'nav.backup' } satisfies Row] : []),
  ])
}
