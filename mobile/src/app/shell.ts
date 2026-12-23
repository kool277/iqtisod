import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core'
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router'
import type { MessageKey } from '@core/i18n'
import { Permission, type PermissionName } from '@core/rbac'
import { I18n } from './core/i18n'
import { Vault } from './core/vault'
import { Notices } from './notices'
import { Icon, type IconName } from './ui/icon'

type Tab = { path: string; exact: boolean; testId: string; icon: IconName; label: MessageKey | null; permission?: PermissionName }

const TABS: Tab[] = [
  { path: '/app', exact: true, testId: 'tab-overview', icon: 'dashboard', label: 'dashboard.title', permission: Permission.READ_DASHBOARD },
  { path: '/app/transactions', exact: false, testId: 'tab-ledger', icon: 'book-open', label: 'timeline.title', permission: Permission.READ_TRANSACTIONS },
  { path: '/app/safes', exact: false, testId: 'tab-safes', icon: 'vault', label: 'nav.safes' },
  { path: '/app/more', exact: false, testId: 'tab-more', icon: 'ellipsis', label: null },
]

const SAVE_LABELS = { saved: 'status.saved', saving: 'status.saving', dirty: 'status.dirty', error: 'status.error', conflict: 'status.conflict' } as const

@Component({
  selector: 'jb-shell',
  imports: [Icon, Notices, RouterLink, RouterLinkActive, RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<header class="sticky top-0 z-20 border-b border-line bg-paper/80 pt-[var(--safe-top)] backdrop-blur-xl backdrop-saturate-150">
      <div class="mx-auto flex h-12 max-w-xl items-center justify-between gap-3 px-4">
        <p class="min-w-0 truncate text-sm font-semibold" data-testid="vault-name">{{ vault.state().vaultName }}</p>
        <div class="flex shrink-0 items-center gap-2">
          <span data-testid="save-status" role="status" [attr.data-state]="save()" class="text-xs {{ save() === 'error' || save() === 'conflict' ? 'font-medium text-clay-ink' : 'text-muted' }}">{{ t(saveLabel()) }}</span>
          <button type="button" data-testid="lock-button" class="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-fill px-3 text-xs font-medium active:bg-fill-strong" (click)="lock()">
            <jb-icon name="lock" [size]="14" />{{ t('nav.lock') }}
          </button>
        </div>
      </div>
    </header>
    <main class="mx-auto grid max-w-xl grid-cols-1 gap-4 px-4 pb-[calc(var(--safe-bottom)+6rem)] pt-4">
      <jb-notices />
      <div><router-outlet /></div>
    </main>
    @if (!forced()) {
      <nav class="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/85 pb-[var(--safe-bottom)] backdrop-blur-xl backdrop-saturate-150" [attr.aria-label]="t('app.name')">
        <div class="mx-auto flex max-w-xl">
          @for (tab of tabs(); track tab.path) {
            <a
              [routerLink]="tab.path"
              routerLinkActive="text-accent-ink"
              ariaCurrentWhenActive="page"
              [routerLinkActiveOptions]="{ exact: tab.exact }"
              [attr.data-testid]="tab.testId"
              class="flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 pb-1.5 pt-2 text-muted"
            >
              <jb-icon [name]="tab.icon" [size]="22" />
              <span class="max-w-full truncate text-[11px] font-medium">{{ tab.label ? t(tab.label) : i18n.m('more') }}</span>
            </a>
          }
        </div>
      </nav>
    }`,
})
export class Shell {
  protected readonly vault = inject(Vault)
  protected readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly forced = computed(() => this.vault.user()?.mustChangePassword === true)
  protected readonly tabs = computed(() => TABS.filter((tab) => !tab.permission || this.vault.can(tab.permission)))
  protected readonly save = computed(() => this.vault.state().saveState)
  protected readonly saveLabel = computed(() => SAVE_LABELS[this.save()])

  protected lock(): void {
    void this.vault.session.lock()
  }
}
