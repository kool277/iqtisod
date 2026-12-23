import { ChangeDetectionStrategy, Component, inject, input, linkedSignal, output } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { SAFE_COLORS, SAFE_ICONS, SAFE_LIMITS, type SafeColor, type SafeInput } from '@core/domain/safes'
import { I18n } from '../core/i18n'
import { Button, Field, Secret } from '../ui/controls'
import { Icon } from '../ui/icon'

const SWATCHES: Record<SafeColor, string> = { pine: 'bg-rise', brass: 'bg-brass', clay: 'bg-clay', slate: 'bg-muted' }

export const EMPTY_SAFE: SafeInput = { name: '', description: '', icon: 'vault', color: 'pine', requirePassword: false }

@Component({
  selector: 'jb-safe-form',
  imports: [Button, Field, FormsModule, Icon, Secret],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<form class="grid grid-cols-1 gap-4" data-testid="safe-form" (ngSubmit)="saved.emit(draft())">
    <label class="block">
      <span class="mb-1.5 block text-sm font-medium">{{ t('safes.safeName') }}</span>
      <input jbField jbSecret data-testid="safe-name" name="name" required [attr.maxlength]="limits.safeName" [ngModel]="draft().name" (ngModelChange)="patch({ name: $event })" />
    </label>
    <label class="block">
      <span class="mb-1.5 block text-sm font-medium">{{ t('safes.description') }}</span>
      <textarea jbField jbSecret data-testid="safe-description" name="description" rows="2" [attr.maxlength]="limits.description" [ngModel]="draft().description" (ngModelChange)="patch({ description: $event })"></textarea>
    </label>
    <fieldset>
      <legend class="mb-1.5 text-sm font-medium">{{ t('safes.icon') }}</legend>
      <div class="flex flex-wrap gap-2">
        @for (icon of icons; track icon) {
          <label class="grid size-11 place-items-center rounded-xl border {{ draft().icon === icon ? 'border-accent-ink bg-accent/10 text-accent-ink' : 'border-line text-muted' }}">
            <input type="radio" name="safe-icon" class="sr-only" [checked]="draft().icon === icon" (change)="patch({ icon })" />
            <jb-icon [name]="icon" />
            <span class="sr-only">{{ t(\`safes.icons.\${icon}\`) }}</span>
          </label>
        }
      </div>
    </fieldset>
    <fieldset>
      <legend class="mb-1.5 text-sm font-medium">{{ t('safes.color') }}</legend>
      <div class="flex flex-wrap gap-2">
        @for (color of colors; track color) {
          <label class="flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm {{ draft().color === color ? 'border-accent-ink' : 'border-line' }}">
            <input type="radio" name="safe-color" class="sr-only" [checked]="draft().color === color" (change)="patch({ color })" />
            <span class="size-4 rounded-full {{ swatches[color] }}"></span>{{ t(\`safes.colors.\${color}\`) }}
          </label>
        }
      </div>
    </fieldset>
    <label class="flex items-start gap-3 text-sm">
      <input type="checkbox" class="mt-0.5" data-testid="safe-require-password" [checked]="draft().requirePassword" (change)="patch({ requirePassword: $any($event.target).checked })" />
      <span>{{ t('safes.requirePassword') }}</span>
    </label>
    <ng-content />
    <button jbButton type="submit" data-testid="safe-submit" [disabled]="pending()">{{ submitLabel() }}</button>
  </form>`,
})
export class SafeForm {
  readonly initial = input<SafeInput>(EMPTY_SAFE)
  readonly submitLabel = input.required<string>()
  readonly pending = input(false)
  readonly saved = output<SafeInput>()
  private readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly limits = SAFE_LIMITS
  protected readonly icons = SAFE_ICONS
  protected readonly colors = SAFE_COLORS
  protected readonly swatches = SWATCHES
  protected readonly draft = linkedSignal<SafeInput>(() => this.initial())

  protected patch(change: Partial<SafeInput>): void {
    this.draft.update((draft) => ({ ...draft, ...change }))
  }
}
