import { ChangeDetectionStrategy, Component, inject } from '@angular/core'
import { I18n } from '../core/i18n'
import { PRESETS, Period } from '../core/period'
import { Field } from './controls'

@Component({
  selector: 'jb-period-picker',
  imports: [Field],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div class="flex w-max gap-0.5 rounded-xl bg-fill p-0.5" role="group" [attr.aria-label]="t('common.date')">
        @for (item of presets; track item) {
          <button
            type="button"
            [attr.data-testid]="'period-' + item"
            [attr.aria-pressed]="period.preset() === item"
            class="min-h-9 whitespace-nowrap rounded-[10px] px-3 text-sm {{ period.preset() === item ? 'bg-segment font-medium text-ink shadow-segment' : 'text-ink/80' }}"
            (click)="period.preset.set(item)"
          >
            {{ t(labels[item]) }}
          </button>
        }
      </div>
    </div>
    @if (period.preset() === 'custom') {
      <div class="mt-2 grid grid-cols-2 gap-2">
        <label class="min-w-0 text-sm"><span class="mb-1 block text-muted">{{ t('filter.from') }}</span>
          <input jbField data-testid="period-from" type="date" [value]="period.from()" (change)="period.from.set($any($event.target).value)" /></label>
        <label class="min-w-0 text-sm"><span class="mb-1 block text-muted">{{ t('filter.to') }}</span>
          <input jbField data-testid="period-to" type="date" [value]="period.to()" (change)="period.to.set($any($event.target).value)" /></label>
      </div>
    }`,
})
export class PeriodPicker {
  protected readonly period = inject(Period)
  protected readonly t = inject(I18n).t
  protected readonly presets = PRESETS
  protected readonly labels = { day: 'filter.day', week: 'filter.week', month: 'filter.month', lastMonth: 'filter.lastMonth', ytd: 'filter.ytd', custom: 'filter.custom' } as const
}
