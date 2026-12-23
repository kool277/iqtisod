import { Injectable, computed, signal } from '@angular/core'
import { rangeForPreset, type PeriodPreset } from '@core/lib/dates'

export const PRESETS: PeriodPreset[] = ['day', 'week', 'month', 'lastMonth', 'ytd', 'custom']

@Injectable({ providedIn: 'root' })
export class Period {
  readonly preset = signal<PeriodPreset>('month')
  readonly from = signal('')
  readonly to = signal('')
  readonly range = computed(() => rangeForPreset(this.preset(), new Date(), { start: this.from(), end: this.to() }))
}
