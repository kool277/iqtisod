import { ChangeDetectionStrategy, Component, type OnInit, computed, inject, input, output, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { checkCardNumber, detectBrand, digitsOnly, formatPan } from '@core/domain/cards'
import {
  BILLING_CYCLES,
  CARD_BRANDS,
  SAFE_LIMITS,
  SUBSCRIPTION_STATUSES,
  type BillingCycle,
  type CardBrand,
  type CardItem,
  type ItemKind,
  type SecureItem,
  type SecureItemInput,
  type SubscriptionStatus,
} from '@core/domain/safes'
import { CURRENCIES, isCurrency, type CurrencyCode } from '@core/domain/types'
import { toIsoDate } from '@core/lib/dates'
import { minorToDecimal, parseAmount } from '@core/lib/money'
import { I18n } from '../core/i18n'
import { Vault } from '../core/vault'
import { ErrorNote } from '../ui/bits'
import { Button, Field, Secret } from '../ui/controls'

/** Adds or changes one item. `save` does the writing, so its errors show under the fields. */
@Component({
  selector: 'jb-item-form',
  imports: [Button, ErrorNote, Field, FormsModule, Secret],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<form class="grid grid-cols-1 gap-4" data-testid="item-form" [attr.data-kind]="kind()" (ngSubmit)="submit()">
    <label class="block">
      <span class="mb-1.5 block text-sm font-medium">{{ t('safes.itemTitle') }}</span>
      <input jbField jbSecret data-testid="item-title" name="title" required [attr.maxlength]="limits.title" [(ngModel)]="title" />
    </label>
    @switch (kind()) {
      @case ('CARD') {
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.card.number') }}</span>
          <input jbField jbSecret data-testid="card-number" name="number" inputmode="numeric" maxlength="23" class="font-mono tracking-wider" required [ngModel]="number()" (ngModelChange)="typeNumber($event)" />
        </label>
        @if (luhnWarning()) {
          <p data-testid="card-luhn-warning" class="text-xs text-brass">{{ t('safes.card.luhnWarn') }}</p>
        }
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.card.brand') }}</span>
          <select jbField data-testid="card-brand" name="brand" [ngModel]="brand()" (ngModelChange)="brand.set($event); brandTouched = true">
            @for (item of brands; track item) {
              <option [value]="item">{{ t(\`safes.card.brands.\${item}\`) }}</option>
            }
          </select>
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.card.cardholder') }}</span>
          <input jbField jbSecret data-testid="card-holder" name="cardholder" [attr.maxlength]="limits.cardholder" [(ngModel)]="cardholder" />
        </label>
        <fieldset>
          <legend class="mb-1.5 text-sm font-medium">{{ t('safes.card.expiry') }}</legend>
          <div class="grid grid-cols-2 gap-3">
            <select jbField data-testid="card-exp-month" name="expMonth" required [attr.aria-label]="t('safes.card.expMonth')" [(ngModel)]="expMonth">
              <option value="">{{ t('safes.card.expMonth') }}</option>
              @for (month of months; track month) {
                <option [value]="month">{{ month.padStart(2, '0') }}</option>
              }
            </select>
            <select jbField data-testid="card-exp-year" name="expYear" required [attr.aria-label]="t('safes.card.expYear')" [(ngModel)]="expYear">
              <option value="">{{ t('safes.card.expYear') }}</option>
              @for (year of years; track year) {
                <option [value]="year">{{ year }}</option>
              }
            </select>
          </div>
        </fieldset>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.card.bank') }}</span>
          <input jbField jbSecret data-testid="card-bank" name="bank" [attr.maxlength]="limits.bank" [(ngModel)]="bank" />
        </label>
        @if (showCvv()) {
          <label class="block rounded-2xl border border-brass/50 p-3">
            <span class="mb-1.5 block text-sm font-medium">{{ t('safes.card.cvv') }}</span>
            <input jbField jbSecret data-testid="card-cvv" name="cvv" type="password" inputmode="numeric" maxlength="4" class="font-mono" [(ngModel)]="cvv" />
            <span class="mt-2 block text-xs text-muted">{{ t('safes.card.cvvWarn') }}</span>
          </label>
        } @else {
          <button type="button" data-testid="card-add-cvv" class="min-h-10 justify-self-start text-sm text-accent-ink" (click)="showCvv.set(true)">{{ t('safes.card.addCvv') }}</button>
        }
        <p class="text-xs text-muted">{{ t('safes.card.pinNotStored') }}</p>
      }
      @case ('SUBSCRIPTION') {
        <div class="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
          <label class="block">
            <span class="mb-1.5 block text-sm font-medium">{{ t('safes.sub.amount') }}</span>
            <input jbField jbSecret data-testid="sub-amount" name="amount" inputmode="decimal" required [(ngModel)]="amount" />
          </label>
          <label class="block">
            <span class="mb-1.5 block text-sm font-medium">{{ t('common.currency') }}</span>
            <select jbField data-testid="sub-currency" name="currency" [(ngModel)]="currency">
              @for (item of currencies; track item) {
                <option [value]="item">{{ item }}</option>
              }
            </select>
          </label>
        </div>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.sub.cycle') }}</span>
          <select jbField data-testid="sub-cycle" name="cycle" [(ngModel)]="cycle">
            @for (item of cycles; track item) {
              <option [value]="item">{{ t(\`safes.sub.cycles.\${item}\`) }}</option>
            }
          </select>
        </label>
        @if (cycle() === 'CUSTOM') {
          <label class="block">
            <span class="mb-1.5 block text-sm font-medium">{{ t('safes.sub.customDays') }}</span>
            <input jbField jbSecret data-testid="sub-custom-days" name="customDays" inputmode="numeric" required [(ngModel)]="customDays" />
          </label>
        }
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.sub.anchor') }}</span>
          <input jbField data-testid="sub-anchor" name="anchorDate" type="date" required [(ngModel)]="anchorDate" />
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.sub.status') }}</span>
          <select jbField data-testid="sub-status" name="status" [(ngModel)]="status">
            @for (item of statuses; track item) {
              <option [value]="item">{{ t(\`safes.sub.statuses.\${item}\`) }}</option>
            }
          </select>
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.sub.remind') }}</span>
          <input jbField jbSecret data-testid="sub-remind" name="remind" inputmode="numeric" [(ngModel)]="remindDaysBefore" />
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.sub.trialEnds') }}</span>
          <input jbField data-testid="sub-trial" name="trialEndsOn" type="date" [(ngModel)]="trialEndsOn" />
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.sub.card') }}</span>
          <select jbField data-testid="sub-card" name="card" [(ngModel)]="cardItemId">
            <option value="">{{ t('safes.sub.noCard') }}</option>
            @if (lockedCard()) {
              <option [value]="cardItemId()">{{ t('safes.sub.lockedCard') }}</option>
            }
            @for (card of cards(); track card.id) {
              <option [value]="card.id">{{ card.title }}</option>
            }
          </select>
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.sub.url') }}</span>
          <input jbField jbSecret data-testid="sub-url" name="url" type="url" placeholder="https://" [attr.maxlength]="limits.url" [(ngModel)]="url" />
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.sub.account') }}</span>
          <input jbField jbSecret data-testid="sub-account" name="account" [attr.maxlength]="limits.account" [(ngModel)]="account" />
        </label>
      }
      @case ('NOTE') {
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('safes.note.body') }}</span>
          <textarea jbField jbSecret data-testid="note-body" name="body" rows="9" [attr.maxlength]="limits.noteBody" [(ngModel)]="body"></textarea>
        </label>
      }
    }
    @if (kind() !== 'NOTE') {
      <label class="block">
        <span class="mb-1.5 block text-sm font-medium">{{ t('common.notes') }}</span>
        <textarea jbField jbSecret name="notes" rows="2" [attr.maxlength]="limits.notes" [(ngModel)]="notes"></textarea>
      </label>
    }
    <jb-error [error]="error()" />
    <button jbButton type="submit" data-testid="item-submit" [disabled]="pending()">{{ t('common.save') }}</button>
  </form>`,
})
export class ItemForm implements OnInit {
  readonly kind = input.required<ItemKind>()
  readonly item = input<SecureItem | null>(null)
  readonly cards = input<CardItem[]>([])
  readonly save = input.required<(input: SecureItemInput) => Promise<void>>()
  readonly saved = output<void>()
  private readonly vault = inject(Vault)
  protected readonly t = inject(I18n).t
  protected readonly limits = SAFE_LIMITS
  protected readonly brands = CARD_BRANDS
  protected readonly cycles = BILLING_CYCLES
  protected readonly statuses = SUBSCRIPTION_STATUSES
  protected readonly currencies = CURRENCIES
  protected readonly months = Array.from({ length: 12 }, (_, index) => String(index + 1))
  protected readonly years = Array.from({ length: 21 }, (_, index) => String(new Date().getFullYear() - 5 + index))

  protected readonly title = signal('')
  protected readonly notes = signal('')
  protected readonly body = signal('')

  protected readonly number = signal('')
  protected readonly brand = signal<CardBrand>('OTHER')
  protected brandTouched = false
  protected readonly cardholder = signal('')
  protected readonly expMonth = signal('')
  protected readonly expYear = signal('')
  protected readonly cvv = signal('')
  protected readonly showCvv = signal(false)
  protected readonly bank = signal('')

  protected readonly amount = signal('')
  protected readonly currency = signal<CurrencyCode>('USD')
  protected readonly cycle = signal<BillingCycle>('MONTHLY')
  protected readonly customDays = signal('30')
  protected readonly anchorDate = signal(toIsoDate(new Date()))
  protected readonly status = signal<SubscriptionStatus>('ACTIVE')
  protected readonly trialEndsOn = signal('')
  protected readonly remindDaysBefore = signal('3')
  protected readonly cardItemId = signal('')
  protected readonly url = signal('')
  protected readonly account = signal('')

  protected readonly error = signal<unknown>(null)
  protected readonly pending = signal(false)
  protected readonly lockedCard = computed(() => this.cardItemId() !== '' && !this.cards().some((card) => card.id === this.cardItemId()))
  protected readonly luhnWarning = computed(() => {
    const digits = digitsOnly(this.number())
    const check = checkCardNumber(digits, this.brand())
    return digits.length >= 12 && check.valid && check.luhnWarning
  })

  ngOnInit(): void {
    const currency = this.vault.currency()
    if (isCurrency(currency)) this.currency.set(currency)
    const item = this.item()
    if (!item) return
    this.title.set(item.title)
    if (item.kind === 'NOTE') return this.body.set(item.body)
    this.notes.set(item.notes)
    if (item.kind === 'CARD') {
      this.number.set(formatPan(item.number, item.brand))
      this.brand.set(item.brand)
      this.brandTouched = true
      this.cardholder.set(item.cardholder)
      this.expMonth.set(String(item.expMonth))
      this.expYear.set(String(item.expYear))
      this.cvv.set(item.cvv ?? '')
      this.showCvv.set(item.cvv !== null)
      this.bank.set(item.bank)
      const year = String(item.expYear)
      if (!this.years.includes(year)) this.years.push(year)
      return
    }
    this.amount.set(minorToDecimal(item.amountMinor, item.currency))
    this.currency.set(item.currency)
    this.cycle.set(item.cycle)
    if (item.customDays !== null) this.customDays.set(String(item.customDays))
    this.anchorDate.set(item.anchorDate)
    this.status.set(item.status)
    this.trialEndsOn.set(item.trialEndsOn ?? '')
    this.remindDaysBefore.set(String(item.remindDaysBefore))
    this.cardItemId.set(item.cardItemId ?? '')
    this.url.set(item.url)
    this.account.set(item.account)
  }

  protected typeNumber(value: string): void {
    this.number.set(value)
    if (!this.brandTouched) this.brand.set(detectBrand(digitsOnly(value)))
  }

  protected async submit(): Promise<void> {
    if (this.pending()) return
    this.pending.set(true)
    this.error.set(null)
    try {
      await this.save()(this.build())
      this.saved.emit()
    } catch (error) {
      this.error.set(error)
    } finally {
      this.pending.set(false)
    }
  }

  private build(): SecureItemInput {
    const title = this.title()
    const kind = this.kind()
    if (kind === 'NOTE') return { kind, title, body: this.body() }
    if (kind === 'CARD') {
      return {
        kind,
        title,
        cardholder: this.cardholder(),
        number: digitsOnly(this.number()),
        brand: this.brand(),
        expMonth: Number(this.expMonth()),
        expYear: Number(this.expYear()),
        cvv: this.showCvv() && this.cvv().trim() ? this.cvv().trim() : null,
        bank: this.bank(),
        notes: this.notes(),
      }
    }
    return {
      kind,
      title,
      url: this.url().trim(),
      amountMinor: parseAmount(this.amount(), this.currency()),
      currency: this.currency(),
      cycle: this.cycle(),
      customDays: this.cycle() === 'CUSTOM' ? Number(this.customDays()) : null,
      anchorDate: this.anchorDate(),
      status: this.status(),
      trialEndsOn: this.trialEndsOn() || null,
      remindDaysBefore: Number(this.remindDaysBefore()),
      cardItemId: this.cardItemId() || null,
      account: this.account(),
      notes: this.notes(),
    }
  }
}
