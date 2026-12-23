import { Directive, computed, input } from '@angular/core'

const FIELD = 'w-full min-h-11 rounded-xl border border-line bg-card px-3 py-2.5 outline-none transition focus:border-accent-ink focus:ring-2 focus:ring-accent-ink/30'

/** A text field, list or text area. */
@Directive({ selector: '[jbField]', host: { class: FIELD } })
export class Field {}

/** For secrets: the browser must neither remember, correct nor send them to a spelling service. */
@Directive({ selector: '[jbSecret]', host: { autocomplete: 'off', spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' } })
export class Secret {}

const VARIANTS = {
  primary: 'bg-accent text-on-accent active:brightness-90',
  quiet: 'bg-fill text-ink active:bg-fill-strong',
  danger: 'bg-clay/10 text-clay-ink active:bg-clay/20',
} as const

@Directive({ selector: 'button[jbButton]', host: { '[class]': 'classes()' } })
export class Button {
  readonly jbButton = input<keyof typeof VARIANTS | ''>('')
  protected readonly classes = computed(
    () =>
      `inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[this.jbButton() || 'primary']}`,
  )
}
