import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { expiryLabel, expiryStatus, formatPan, lastFour } from '@core/domain/cards'
import { DEFAULT_PREFS, type CardItem, type SecureItem } from '@core/domain/safes'
import { nextRenewal, safeUrl } from '@core/domain/subscriptions'
import { copySecret } from '@core/lib/clipboard'
import { toIsoDate } from '@core/lib/dates'
import { cycleText } from '@core/lib/item-text'
import { formatIsoDate, formatMoney, formatWhen } from '@core/lib/money'
import { confirmRecentAuth, hasRecentAuth } from '@core/services/safe.service'
import { I18n } from '../core/i18n'
import { Safes } from '../core/safes'
import { ErrorNote, Sheet } from '../ui/bits'
import { Button, Field } from '../ui/controls'
import { Icon } from '../ui/icon'
import { ExpiryBadge } from './item-line'

/** Asks for the password again before a number or code is shown or copied. */
@Component({
  selector: 'jb-reauth',
  imports: [Button, ErrorNote, Field, FormsModule, Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<jb-sheet [heading]="t('safes.reauthTitle')" (closed)="cancelled.emit()">
    <form class="grid grid-cols-1 gap-4" data-testid="reauth-dialog" (ngSubmit)="submit()">
      <p class="text-sm text-muted">{{ t('safes.reauthBody') }}</p>
      <label class="block">
        <span class="mb-1.5 block text-sm font-medium">{{ t('login.password') }}</span>
        <input jbField data-testid="reauth-password" name="password" type="password" autocomplete="current-password" required [(ngModel)]="password" />
      </label>
      <jb-error [error]="error()" [own]="true" />
      <button jbButton type="submit" data-testid="reauth-submit" [disabled]="pending()">{{ t('safes.reauthSubmit') }}</button>
    </form>
  </jb-sheet>`,
})
export class Reauth {
  readonly confirmed = output<void>()
  readonly cancelled = output<void>()
  private readonly safes = inject(Safes)
  protected readonly t = inject(I18n).t
  protected readonly password = signal('')
  protected readonly error = signal<unknown>(null)
  protected readonly pending = signal(false)

  protected async submit(): Promise<void> {
    if (this.pending()) return
    this.pending.set(true)
    this.error.set(null)
    try {
      await this.safes.withKeyring((vault, keyring) => confirmRecentAuth(vault, keyring, this.password()))
      this.password.set('')
      this.confirmed.emit()
    } catch (error) {
      this.error.set(error)
    } finally {
      this.pending.set(false)
    }
  }
}

/** Copies a value and clears the clipboard later. `ask` runs first for values that need the password. */
@Component({
  selector: 'jb-copy',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<button type="button" [attr.data-testid]="testId()" class="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-fill px-3.5 text-sm font-medium" (click)="ask()(copy)">
    <jb-icon name="copy" [size]="14" />{{ t(state() === 'copied' ? 'safes.copied' : state() === 'failed' ? 'safes.copyFailed' : 'safes.copy') }}
  </button>`,
})
export class Copy {
  readonly value = input.required<string>()
  readonly testId = input.required<string>()
  readonly ask = input<(action: () => void) => void>((action) => action())
  private readonly safes = inject(Safes)
  protected readonly t = inject(I18n).t
  protected readonly state = signal<'copied' | 'failed' | null>(null)
  private timer = 0

  constructor() {
    inject(DestroyRef).onDestroy(() => window.clearTimeout(this.timer))
  }

  protected readonly copy = (): void => {
    copySecret(this.value(), this.safes.keyring()?.meta.clipboardSeconds ?? DEFAULT_PREFS.clipboardSeconds)
      .then(() => this.state.set('copied'), () => this.state.set('failed'))
      .then(() => {
        window.clearTimeout(this.timer)
        this.timer = window.setTimeout(() => this.state.set(null), 3000)
      })
  }
}

/** A masked value that shows for a few seconds. */
@Component({
  selector: 'jb-reveal',
  imports: [Copy, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p class="text-xs text-muted">{{ label() }}</p>
    <p [attr.data-testid]="testId()" translate="no" class="mt-0.5 break-all font-mono text-lg tracking-wider">{{ shown() ? value() : masked() }}</p>
    <div class="mt-1.5 flex flex-wrap items-center gap-2">
      <button type="button" [attr.data-testid]="testId() + '-reveal'" class="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-fill px-3.5 text-sm font-medium" (click)="toggle()">
        <jb-icon [name]="shown() ? 'eye-off' : 'eye'" [size]="14" />{{ t(shown() ? 'safes.hide' : 'safes.reveal') }}
      </button>
      <jb-copy [value]="value()" [testId]="testId() + '-copy'" [ask]="ask()" />
      @if (shown()) {
        <span class="text-xs tabular-nums text-muted">{{ t('safes.hidesIn') }} {{ left() }} {{ t('safes.seconds') }}</span>
      }
    </div>`,
})
export class Reveal {
  readonly label = input.required<string>()
  readonly value = input.required<string>()
  readonly masked = input.required<string>()
  readonly testId = input.required<string>()
  readonly ask = input.required<(action: () => void) => void>()
  readonly revealed = output<boolean>()
  private readonly safes = inject(Safes)
  protected readonly t = inject(I18n).t
  protected readonly shown = signal(false)
  protected readonly left = signal(0)
  private hideAt = 0
  private timer = 0

  constructor() {
    inject(DestroyRef).onDestroy(() => window.clearInterval(this.timer))
  }

  protected toggle(): void {
    if (this.shown()) this.hide()
    else this.ask()(() => this.show())
  }

  private show(): void {
    window.clearInterval(this.timer)
    this.hideAt = Date.now() + (this.safes.keyring()?.meta.revealSeconds ?? DEFAULT_PREFS.revealSeconds) * 1000
    this.timer = window.setInterval(() => this.tick(), 1000)
    this.shown.set(true)
    this.revealed.emit(true)
    this.tick()
  }

  private tick(): void {
    const left = Math.ceil((this.hideAt - Date.now()) / 1000)
    this.left.set(left)
    if (left <= 0) this.hide()
  }

  private hide(): void {
    window.clearInterval(this.timer)
    this.shown.set(false)
    this.revealed.emit(false)
  }
}

/**
 * A picture of the card that turns over. It repeats what the fields under it say, so it is hidden from assistive tech,
 * and it never receives the full number or the CVV: those stay in the fields that ask for the password and hide again.
 */
@Component({
  selector: 'jb-bank-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `<div data-testid="bank-card" [attr.data-flipped]="flipped() ? '' : null" class="bank-card mx-auto w-full max-w-80 select-none" (click)="flip.emit()">
    <div class="bank-card-lean">
      <div class="bank-card-body">
        <div class="bank-card-face flex flex-col justify-between p-5">
          <div class="flex items-start justify-between gap-3 text-sm font-medium"><span class="min-w-0 truncate">{{ bank() }}</span><span class="shrink-0">{{ brand() }}</span></div>
          <span class="h-7 w-10 rounded-md bg-linear-135 from-[#ffe9a8] to-[#d9a520]"></span>
          <div class="font-mono text-lg tracking-wider">•••• {{ last() }}</div>
          <div class="flex items-end justify-between gap-3 text-xs"><span class="min-w-0 truncate">{{ holder() }}</span><span class="shrink-0 tabular-nums">{{ expiry() }}</span></div>
        </div>
        <div class="bank-card-face bank-card-back">
          <div class="mt-6 h-10 bg-black/80"></div>
          <div class="mx-5 mt-5 flex h-9 items-center justify-end rounded bg-white/90 px-3 font-mono text-sm text-black">•••</div>
        </div>
      </div>
    </div>
  </div>`,
})
export class BankCard {
  readonly bank = input.required<string>()
  readonly brand = input.required<string>()
  readonly holder = input.required<string>()
  readonly expiry = input.required<string>()
  readonly last = input.required<string>()
  readonly flipped = input.required<boolean>()
  readonly flip = output<void>()
}

@Component({
  selector: 'jb-item-detail',
  imports: [BankCard, Button, Copy, ExpiryBadge, Icon, Reauth, Reveal, Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<jb-sheet [heading]="item().title" (closed)="closed.emit()">
    <div class="grid grid-cols-1 gap-5" data-testid="item-detail" [attr.data-kind]="item().kind">
      @if (card(); as card) {
        <jb-bank-card
          [bank]="card.bank || card.title"
          [brand]="t(\`safes.card.brands.\${card.brand}\`)"
          [holder]="card.cardholder"
          [expiry]="card.expiry"
          [last]="card.last"
          [flipped]="flipped()"
          (flip)="flipped.set(!flipped())"
        />
        <jb-reveal testId="card-number-value" [label]="t('safes.card.number')" [value]="card.pan" [masked]="'•••• •••• •••• ' + card.last" [ask]="ask" />
        @if (card.cvv) {
          <jb-reveal testId="card-cvv-value" [label]="t('safes.card.cvv')" [value]="card.cvv" masked="•••" [ask]="ask" (revealed)="flipped.set($event)" />
        }
        @if (card.expiryStatus !== 'OK') {
          <jb-expiry-badge class="justify-self-start" [status]="card.expiryStatus" />
        }
      }
      @if (facts().length > 0) {
        <dl class="grid grid-cols-2 gap-4">
          @for (fact of facts(); track fact.label) {
            <div class="min-w-0"><dt class="text-xs text-muted">{{ fact.label }}</dt><dd class="break-words text-sm">{{ fact.value }}</dd></div>
          }
        </dl>
      }
      @if (link(); as href) {
        <a [href]="href" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" class="flex min-w-0 items-center gap-1.5 text-sm text-accent-ink"><span class="truncate">{{ href }}</span><jb-icon name="external-link" [size]="14" /></a>
      }
      @if (account(); as value) {
        <div class="grid justify-items-start gap-1.5"><span class="text-xs text-muted">{{ t('safes.sub.account') }}</span><span class="break-all text-sm">{{ value }}</span><jb-copy testId="sub-account-copy" [value]="value" /></div>
      }
      @if (text(); as value) {
        <div class="grid justify-items-start gap-2">
          <p data-testid="note-body-value" class="w-full whitespace-pre-wrap break-words rounded-2xl bg-inset p-4 text-sm">{{ value }}</p>
          @if (item().kind === 'NOTE') {
            <jb-copy testId="note-copy" [value]="value" />
          }
        </div>
      }
      <p class="text-xs text-muted">{{ updated() }}</p>
      @if (!readOnly()) {
        <div class="grid grid-cols-2 gap-2">
          <button jbButton="quiet" type="button" data-testid="item-edit" (click)="edit.emit()"><jb-icon name="pencil" [size]="15" />{{ t('safes.editItem') }}</button>
          <button jbButton="quiet" type="button" data-testid="item-favorite" [attr.aria-pressed]="item().favorite" (click)="favorite.emit()"><jb-icon name="star" [size]="15" />{{ t(item().favorite ? 'safes.unfavorite' : 'safes.favorite') }}</button>
          <button jbButton="danger" type="button" data-testid="item-trash" class="col-span-2" (click)="trash.emit()"><jb-icon name="trash" [size]="15" />{{ t('safes.moveToTrash') }}</button>
        </div>
      }
    </div>
  </jb-sheet>
  @if (waiting(); as action) {
    <jb-reauth (cancelled)="waiting.set(null)" (confirmed)="waiting.set(null); action.run()" />
  }`,
})
export class ItemDetail {
  readonly item = input.required<SecureItem>()
  readonly cards = input.required<CardItem[]>()
  readonly readOnly = input.required<boolean>()
  readonly closed = output<void>()
  readonly edit = output<void>()
  readonly favorite = output<void>()
  readonly trash = output<void>()
  private readonly safes = inject(Safes)
  private readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly flipped = signal(false)
  /** What to do once the password is confirmed. */
  protected readonly waiting = signal<{ run: () => void } | null>(null)
  private readonly today = toIsoDate(new Date())

  protected readonly ask = (run: () => void): void => {
    const keyring = this.safes.keyring()
    if (keyring && hasRecentAuth(keyring)) run()
    else this.waiting.set({ run })
  }

  protected readonly card = computed(() => {
    const item = this.item()
    if (item.kind !== 'CARD') return null
    return {
      title: item.title,
      bank: item.bank,
      brand: item.brand,
      cardholder: item.cardholder,
      cvv: item.cvv,
      pan: formatPan(item.number, item.brand),
      last: lastFour(item.number),
      expiry: expiryLabel(item.expMonth, item.expYear),
      expiryStatus: expiryStatus(item.expMonth, item.expYear, this.today),
    }
  })
  protected readonly facts = computed(() => {
    const item = this.item()
    const locale = this.i18n.locale()
    if (item.kind === 'CARD') {
      return [
        { label: this.t('safes.card.expiry'), value: expiryLabel(item.expMonth, item.expYear) },
        { label: this.t('safes.card.brand'), value: this.t(`safes.card.brands.${item.brand}`) },
        { label: this.t('safes.card.cardholder'), value: item.cardholder },
        { label: this.t('safes.card.bank'), value: item.bank },
      ].filter((fact) => fact.value)
    }
    if (item.kind === 'NOTE') return []
    const card = item.cardItemId ? (this.cards().find((entry) => entry.id === item.cardItemId)?.title ?? this.t('safes.sub.lockedCard')) : this.t('safes.sub.noCard')
    return [
      { label: this.t('safes.sub.amount'), value: `${formatMoney(item.amountMinor, item.currency, locale)} · ${cycleText(item, this.t)}` },
      { label: this.t('safes.sub.status'), value: this.t(`safes.sub.statuses.${item.status}`) },
      ...(item.status === 'ACTIVE' ? [{ label: this.t('safes.sub.nextRenewal'), value: formatIsoDate(nextRenewal(item.anchorDate, item.cycle, item.customDays, this.today), locale) }] : []),
      ...(item.trialEndsOn ? [{ label: this.t('safes.sub.trialEnds'), value: formatIsoDate(item.trialEndsOn, locale) }] : []),
      { label: this.t('safes.sub.card'), value: card },
      { label: this.t('safes.sub.remind'), value: String(item.remindDaysBefore) },
    ]
  })
  protected readonly link = computed(() => {
    const item = this.item()
    return item.kind === 'SUBSCRIPTION' && item.url ? safeUrl(item.url) : null
  })
  protected readonly account = computed(() => {
    const item = this.item()
    return item.kind === 'SUBSCRIPTION' ? item.account : ''
  })
  protected readonly text = computed(() => {
    const item = this.item()
    return item.kind === 'NOTE' ? item.body : item.notes
  })
  protected readonly updated = computed(() => formatWhen(this.item().updatedAt, this.i18n.locale()))
}
