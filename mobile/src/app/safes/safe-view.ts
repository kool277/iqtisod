import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { FormsModule } from '@angular/forms'
import { ActivatedRoute, Router } from '@angular/router'
import type { CardItem, ItemKind, SafeInput, SecureItem, SecureItemInput } from '@core/domain/safes'
import type { MessageKey } from '@core/i18n'
import { closeSafe, createItem, listItems, listOpenItems, listSafes, openSafe, setFavorite, trashItems, updateItem, updateSafe } from '@core/services/safe.service'
import { I18n } from '../core/i18n'
import { Safes } from '../core/safes'
import { BackLink } from '../ui/back-link'
import { ErrorNote, SafeGlyph, Sheet } from '../ui/bits'
import { Button, Field } from '../ui/controls'
import { Icon } from '../ui/icon'
import { SafesGate } from './gate'
import { ItemDetail } from './item-detail'
import { ItemForm } from './item-form'
import { ItemLine, KIND_ICONS } from './item-line'
import { SafeForm } from './safe-form'

const ADD: { kind: ItemKind; label: MessageKey; testId: string }[] = [
  { kind: 'CARD', label: 'safes.addCard', testId: 'add-card' },
  { kind: 'SUBSCRIPTION', label: 'safes.addSubscription', testId: 'add-subscription' },
  { kind: 'NOTE', label: 'safes.addNote', testId: 'add-note' },
]

@Component({
  selector: 'jb-safe-contents',
  imports: [Button, ErrorNote, Field, FormsModule, Icon, ItemDetail, ItemForm, ItemLine, SafeForm, SafeGlyph, Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<jb-error [error]="content().error ?? error()" [own]="true" />
    @if (content().data; as data) {
      @if (data.safe?.meta; as meta) {
        <div class="grid gap-5">
          <div class="flex items-center gap-3">
            <jb-safe-glyph [kind]="meta.icon" [tone]="meta.color" />
            <div class="min-w-0 flex-1">
              <h1 data-testid="safe-title" class="break-words font-display text-2xl leading-tight">{{ meta.name }}</h1>
              @if (meta.description) {
                <p class="break-words text-sm text-muted">{{ meta.description }}</p>
              }
            </div>
            @if (data.safe!.open) {
              <button type="button" data-testid="safe-settings" [attr.aria-label]="t('safes.settings')" class="grid size-11 shrink-0 place-items-center rounded-full bg-fill" (click)="settings.set(true)"><jb-icon name="ellipsis" /></button>
            }
          </div>
          @if (meta.archived) {
            <p role="note" data-testid="safe-archived-notice" class="rounded-2xl bg-brass-soft px-4 py-3 text-sm">{{ t('safes.archivedNotice') }}</p>
          }
          @if (!data.safe!.open) {
            <form class="grid gap-4 rounded-[20px] bg-card p-5 shadow-card" data-testid="safe-open-form" (ngSubmit)="open()">
              <p class="text-sm">{{ t('safes.closedSafe') }}</p>
              <label class="block">
                <span class="mb-1.5 block text-sm font-medium">{{ t('login.password') }}</span>
                <input jbField data-testid="safe-open-password" name="password" type="password" autocomplete="current-password" required [(ngModel)]="password" />
              </label>
              <button jbButton type="submit" data-testid="safe-open-submit">{{ t('safes.openSafe') }}</button>
            </form>
          } @else {
            @if (!meta.archived) {
              <div class="grid grid-cols-3 gap-2">
                @for (choice of add; track choice.kind) {
                  <button type="button" [attr.data-testid]="choice.testId" class="grid min-h-18 content-center justify-items-center gap-1.5 rounded-2xl bg-card p-2 text-center text-xs font-medium shadow-card active:bg-fill" (click)="editing.set({ kind: choice.kind, item: null })">
                    <jb-icon [name]="icons[choice.kind]" class="text-accent-ink" />{{ t(choice.label) }}
                  </button>
                }
              </div>
            }
            @if (data.unreadable.length > 0) {
              <p role="note" class="rounded-2xl bg-brass-soft px-4 py-3 text-sm">{{ t('safes.unreadable') }}</p>
            }
            <div data-testid="item-list" class="divide-y divide-line overflow-hidden rounded-[20px] bg-card shadow-card">
              @for (item of data.items; track item.id) {
                <button type="button" data-testid="safe-item" [attr.data-kind]="item.kind" class="block w-full active:bg-fill" (click)="select(item.id)"><jb-item-line [item]="item" /></button>
              } @empty {
                <div class="p-6 text-center">
                  <p class="font-medium">{{ t('safes.empty') }}</p>
                  @if (!meta.archived) {
                    <p class="text-sm text-muted">{{ t('safes.emptyHint') }}</p>
                  }
                </div>
              }
            </div>
          }
        </div>
        @if (selected(); as item) {
          @if (!editing()) {
            <jb-item-detail [item]="item" [cards]="data.cards" [readOnly]="meta.archived" (closed)="select(null)" (edit)="editing.set({ kind: item.kind, item })" (favorite)="favorite(item)" (trash)="trash(item)" />
          }
        }
        @if (settings()) {
          <jb-sheet [heading]="t('safes.settings')" (closed)="settings.set(false)">
            <div class="grid gap-3">
              @if (!meta.archived) {
                <jb-safe-form [initial]="meta" [submitLabel]="t('common.save')" (saved)="update($event)" />
              }
              <jb-error [error]="error()" />
              <button jbButton="quiet" type="button" data-testid="safe-archive" (click)="update({ archived: !meta.archived })"><jb-icon name="archive" [size]="15" />{{ t(meta.archived ? 'safes.unarchive' : 'safes.archive') }}</button>
              @if (meta.requirePassword) {
                <button jbButton="quiet" type="button" data-testid="safe-close" (click)="close()"><jb-icon name="lock" [size]="15" />{{ t('safes.closeSafe') }}</button>
              }
            </div>
          </jb-sheet>
        }
      } @else {
        <p class="text-sm">{{ t('safeErrors.SAFE_NOT_FOUND') }}</p>
      }
      @if (editing(); as draft) {
        <jb-sheet [heading]="t(draft.item ? 'safes.editItem' : addLabel(draft.kind))" (closed)="editing.set(null)">
          <jb-item-form [kind]="draft.kind" [item]="draft.item" [cards]="data.cards" [save]="save" (saved)="editing.set(null)" />
        </jb-sheet>
      }
    } @else if (!content().error) {
      <div role="status" aria-busy="true" class="min-h-40"></div>
    }`,
})
export class SafeContents {
  private readonly safes = inject(Safes)
  private readonly router = inject(Router)
  private readonly route = inject(ActivatedRoute)
  protected readonly t = inject(I18n).t
  protected readonly add = ADD
  protected readonly icons = KIND_ICONS
  private readonly params = toSignal(this.route.paramMap, { requireSync: true })
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true })
  private readonly safeId = computed(() => this.params().get('safeId') ?? '')
  protected readonly editing = signal<{ kind: ItemKind; item: SecureItem | null } | null>(null)
  protected readonly settings = signal(false)
  protected readonly password = signal('')
  protected readonly error = signal<unknown>(null)
  protected readonly content = this.safes.watch(
    async (vault, keyring) => {
      const id = this.safeId()
      const safe = (await listSafes(vault, keyring)).find((entry) => entry.id === id) ?? null
      const contents = safe?.open ? await listItems(vault, keyring, id) : { items: [], unreadable: [] }
      const cards = (await listOpenItems(vault, keyring)).items.filter((item): item is CardItem => item.kind === 'CARD')
      return { safe, ...contents, cards }
    },
    () => this.safeId(),
  )
  protected readonly selected = computed(() => this.content().data?.items.find((item) => item.id === this.query().get('item')) ?? null)

  protected readonly save = async (input: SecureItemInput): Promise<void> => {
    const item = this.editing()?.item
    if (item) await this.safes.withKeyring((vault, keyring) => updateItem(vault, keyring, item.id, item.rev, input), { dirty: true })
    else await this.safes.withKeyring((vault, keyring) => createItem(vault, keyring, this.safeId(), input), { dirty: true })
  }

  protected addLabel(kind: ItemKind): MessageKey {
    return ADD.find((choice) => choice.kind === kind)!.label
  }

  protected select(id: string | null): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { item: id }, replaceUrl: true })
  }

  protected open(): Promise<boolean> {
    return this.act(async () => {
      await this.safes.withKeyring((vault, keyring) => openSafe(vault, keyring, this.safeId(), this.password()))
      this.password.set('')
      this.safes.refresh()
    })
  }

  protected close(): void {
    const keyring = this.safes.keyring()
    if (keyring) closeSafe(keyring, this.safeId())
    void this.router.navigateByUrl('/app/safes')
  }

  protected favorite(item: SecureItem): Promise<boolean> {
    return this.act(() => this.safes.withKeyring((vault, keyring) => setFavorite(vault, keyring, item.id, item.rev, !item.favorite), { dirty: true }))
  }

  protected async trash(item: SecureItem): Promise<void> {
    if (await this.act(() => this.safes.withKeyring((vault, keyring) => trashItems(vault, keyring, [item.id]), { dirty: true }))) this.select(null)
  }

  protected async update(change: Partial<SafeInput> & { archived?: boolean }): Promise<void> {
    if (await this.act(() => this.safes.withKeyring((vault, keyring) => updateSafe(vault, keyring, this.safeId(), change), { dirty: true }))) this.settings.set(false)
  }

  private async act(work: () => Promise<unknown>): Promise<boolean> {
    this.error.set(null)
    try {
      await work()
      return true
    } catch (error) {
      this.error.set(error)
      return false
    }
  }
}

@Component({
  selector: 'jb-safe-view',
  imports: [BackLink, SafeContents, SafesGate],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div data-testid="safe-view" class="grid grid-cols-1 gap-3">
    <jb-back to="/app/safes" [label]="t('safes.title')" />
    <jb-safes-gate><ng-template><jb-safe-contents /></ng-template></jb-safes-gate>
  </div>`,
})
export class SafeView {
  protected readonly t = inject(I18n).t
}
