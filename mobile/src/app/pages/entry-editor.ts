import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { base64ToBytes } from '@core/crypto/encoding'
import { AppError, ValidationError } from '@core/domain/errors'
import { CURRENCIES, type Category, type EntryType, type LedgerEntry } from '@core/domain/types'
import { toIsoDate } from '@core/lib/dates'
import { LIMITS } from '@core/lib/limits'
import { formatWhen, minorToDecimal } from '@core/lib/money'
import { allowsReceiptFile, canPreviewReceipt, receiptAccept, receiptDataUrl, receiptFileName } from '@core/lib/receipt'
import { fillTemplate } from '@core/lib/template'
import { Permission } from '@core/rbac'
import { categoryLabel, createTransaction, deleteTransaction, listCategories, readReceipt, receiptPolicy, updateTransaction } from '@core/services/finance.service'
import { listGroups } from '@core/services/group.service'
import { deliverFile } from '../core/deliver'
import { I18n } from '../core/i18n'
import { Vault } from '../core/vault'
import { ErrorNote, Sheet } from '../ui/bits'
import { Button, Field } from '../ui/controls'

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result)
      resolve(result.slice(result.indexOf(',') + 1))
    }
    reader.onerror = () => reject(new ValidationError('RECEIPT_INVALID'))
    reader.readAsDataURL(file)
  })
}

/** Adds, shows, changes or deletes one record. Someone who may not change records sees it read-only. */
@Component({
  selector: 'jb-entry-editor',
  imports: [Button, ErrorNote, Field, FormsModule, Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<jb-sheet [heading]="t(entry() ? 'tx.edit' : 'tx.add')" (closed)="closed.emit()">
    <form class="grid grid-cols-1 gap-4" data-testid="tx-form" (ngSubmit)="save()">
      <fieldset class="contents" [disabled]="readOnly()">
        <div class="flex rounded-xl bg-fill p-0.5" role="group" [attr.aria-label]="t('common.type')">
          @for (item of types; track item) {
            <button
              type="button"
              [attr.data-testid]="'tx-type-' + item"
              [attr.aria-pressed]="type() === item"
              class="min-h-10 flex-1 rounded-[10px] text-sm {{ type() === item ? 'bg-segment font-medium shadow-segment' : 'text-ink/80' }}"
              (click)="type.set(item)"
            >
              {{ t(item === 'INCOME' ? 'tx.income' : 'tx.expense') }}
            </button>
          }
        </div>
        <div class="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
          <label class="block">
            <span class="mb-1.5 block text-sm font-medium">{{ t('common.amount') }}</span>
            <input jbField data-testid="tx-amount" name="amount" inputmode="decimal" autocomplete="off" class="text-xl! font-medium tabular-nums" required [(ngModel)]="amount" />
          </label>
          <label class="block">
            <span class="mb-1.5 block text-sm font-medium">{{ t('common.currency') }}</span>
            <select jbField data-testid="tx-currency" name="currency" [(ngModel)]="currency">
              @for (item of currencies; track item) {
                <option [value]="item">{{ item }}</option>
              }
            </select>
          </label>
        </div>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('common.category') }}</span>
          <select jbField data-testid="tx-category" name="category" [(ngModel)]="categoryId">
            @for (category of matching(); track category.id) {
              <option [ngValue]="category.id">{{ label(category) }}</option>
            }
          </select>
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('common.date') }}</span>
          <input jbField data-testid="tx-date" name="date" type="date" required [(ngModel)]="date" />
        </label>
        @if (groups().length > 1) {
          <label class="block">
            <span class="mb-1.5 block text-sm font-medium">{{ t('common.group') }}</span>
            <select jbField data-testid="tx-group" name="group" [(ngModel)]="groupId">
              @for (group of groups(); track group.id) {
                <option [ngValue]="group.id">{{ group.name }}</option>
              }
            </select>
          </label>
        }
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium">{{ t('common.notes') }}</span>
          <textarea jbField data-testid="tx-notes" name="notes" rows="2" [attr.maxlength]="limits.notesChars" [(ngModel)]="notes"></textarea>
        </label>
        @if (!readOnly()) {
          <label class="block">
            <span class="mb-1.5 block text-sm font-medium">{{ t('tx.receipt') }}</span>
            <input data-testid="tx-receipt" type="file" [attr.accept]="accept()" class="block w-full text-sm {{ receipt() ? 'text-transparent' : '' }}" (change)="attach($any($event.target))" />
            <span class="mt-1 block text-xs text-muted">{{ receiptHint() }}</span>
          </label>
        }
      </fieldset>
      @if (receipt(); as file) {
        <div class="grid gap-3 rounded-2xl bg-inset p-3">
          @if (picture()) {
            <img [src]="file" [alt]="t('tx.receipt')" data-testid="receipt-picture" class="mx-auto max-h-64 max-w-full rounded-xl" />
          }
          <p data-testid="tx-receipt-name" class="break-all text-sm">{{ fileName() }}</p>
          <div class="flex flex-wrap gap-2">
            <button jbButton="quiet" type="button" data-testid="tx-receipt-download" (click)="download(file)">{{ t('tx.downloadReceipt') }}</button>
            @if (!readOnly()) {
              <button jbButton="quiet" type="button" data-testid="tx-receipt-remove" (click)="detach()">{{ t('tx.removeReceipt') }}</button>
            }
          </div>
        </div>
      }
      @if (entry(); as record) {
        <p class="break-words text-xs text-muted">{{ record.userEmail }} · {{ when(record.updatedAt) }}</p>
      }
      <jb-error [error]="error()" />
      @if (!readOnly()) {
        <button jbButton type="submit" data-testid="tx-save" [disabled]="pending() || reading()">{{ t(entry() ? 'tx.update' : 'common.save') }}</button>
      }
      @if (entry() && canDelete()) {
        @if (!deleting()) {
          <button jbButton="danger" type="button" data-testid="tx-delete" (click)="deleting.set(true)">{{ t('common.delete') }}</button>
        } @else {
          <div class="grid gap-2 rounded-2xl bg-clay/10 p-3 text-sm">
            <p>{{ t('tx.deleteConfirm') }}</p>
            <button jbButton="danger" type="button" data-testid="confirm-delete" [disabled]="pending()" (click)="remove()">{{ t('common.delete') }}</button>
            <button jbButton="quiet" type="button" (click)="deleting.set(false)">{{ t('common.cancel') }}</button>
          </div>
        }
      }
    </form>
  </jb-sheet>`,
})
export class EntryEditor {
  readonly entry = input.required<LedgerEntry | null>()
  readonly closed = output<void>()
  private readonly vault = inject(Vault)
  private readonly i18n = inject(I18n)
  protected readonly t = this.i18n.t
  protected readonly types: EntryType[] = ['EXPENSE', 'INCOME']
  protected readonly currencies = CURRENCIES
  protected readonly limits = LIMITS
  protected readonly groups = computed(() => this.vault.read((vault) => listGroups(vault), []))
  private readonly categories = computed(() => this.vault.read((vault) => listCategories(vault), []))
  private readonly policy = computed(() => this.vault.read((vault) => receiptPolicy(vault), null))

  protected readonly type = linkedSignal<EntryType>(() => this.entry()?.type ?? 'EXPENSE')
  protected readonly amount = linkedSignal(() => {
    const entry = this.entry()
    return entry ? minorToDecimal(entry.amountMinor, entry.currency) : ''
  })
  protected readonly currency = linkedSignal(() => this.entry()?.currency ?? this.vault.currency())
  protected readonly date = linkedSignal(() => this.entry()?.date ?? toIsoDate(new Date()))
  protected readonly notes = linkedSignal(() => this.entry()?.notes ?? '')
  protected readonly groupId = linkedSignal(() => this.entry()?.groupId ?? this.groups()[0]?.id ?? 0)
  protected readonly matching = computed(() => this.categories().filter((category) => category.type === this.type()))
  /** The first category of the type, until the person picks one of that type. */
  protected readonly categoryId = linkedSignal<Category[], number>({
    source: this.matching,
    computation: (matching, previous) => {
      const wanted = previous?.value ?? this.entry()?.categoryId
      return matching.some((category) => category.id === wanted) ? (wanted as number) : (matching[0]?.id ?? 0)
    },
  })

  /** `undefined` while the stored receipt is unchanged. */
  private readonly newReceipt = signal<string | null | undefined>(undefined)
  private readonly stored = computed(() => {
    const entry = this.entry()
    return entry?.hasReceipt ? this.vault.read((vault) => readReceipt(vault, entry.id), null) : null
  })
  protected readonly receipt = computed(() => (this.newReceipt() === undefined ? this.stored() : this.newReceipt()))
  /** Only raster images whose bytes match their type are shown; everything else can only be downloaded. */
  protected readonly picture = computed(() => canPreviewReceipt(this.receipt() ?? ''))
  protected readonly fileName = computed(() => receiptFileName(this.receipt() ?? ''))
  protected readonly accept = computed(() => {
    const policy = this.policy()
    return policy ? (receiptAccept(policy) ?? null) : null
  })
  protected readonly receiptHint = computed(() => {
    const policy = this.policy()
    return policy ? fillTemplate(this.t(policy.types ? 'tx.receiptHintTypes' : 'tx.receiptHintAll'), { types: policy.types?.join(', ') ?? '', max: String(policy.maxMb) }) : ''
  })
  private turn = 0

  protected readonly error = signal<unknown>(null)
  protected readonly pending = signal(false)
  protected readonly reading = signal(false)
  protected readonly deleting = signal(false)
  protected readonly readOnly = computed(() => !this.vault.can(this.entry() ? Permission.UPDATE_TRANSACTION : Permission.CREATE_TRANSACTION))
  protected readonly canDelete = computed(() => this.vault.can(Permission.DELETE_TRANSACTION))

  protected label(category: Category): string {
    return categoryLabel(category, this.i18n.locale())
  }

  protected when(value: string): string {
    return formatWhen(value, this.i18n.locale())
  }

  protected async attach(field: HTMLInputElement): Promise<void> {
    const file = field.files?.[0]
    const policy = this.policy()
    if (!file || !policy) return
    const turn = (this.turn += 1)
    this.error.set(null)
    this.reading.set(true)
    try {
      if (file.size > policy.maxMb * 1024 * 1024) throw new ValidationError('RECEIPT_SIZE')
      if (file.size === 0) throw new ValidationError('RECEIPT_INVALID')
      if (!allowsReceiptFile(policy, file.name, file.type)) throw new ValidationError('RECEIPT_TYPE')
      const base64 = await readBase64(file)
      if (turn === this.turn) this.newReceipt.set(receiptDataUrl(file.name, file.type, base64))
    } catch (error) {
      if (!(error instanceof AppError)) throw error
      if (turn === this.turn) this.error.set(error)
    } finally {
      // Cleared so that the same file can be picked again and a refused file is not shown as attached.
      field.value = ''
      if (turn === this.turn) this.reading.set(false)
    }
  }

  protected detach(): void {
    this.turn += 1
    this.reading.set(false)
    this.newReceipt.set(null)
  }

  /** Always `application/octet-stream`: a stored HTML or SVG file must never open as a page of this origin. */
  protected download(receipt: string): void {
    void deliverFile(base64ToBytes(receipt.slice(receipt.indexOf(',') + 1)), receiptFileName(receipt), 'application/octet-stream').catch((error: unknown) => this.error.set(error))
  }

  protected save(): Promise<void> {
    const input = {
      type: this.type(),
      amount: this.amount(),
      currency: this.currency(),
      categoryId: this.categoryId(),
      groupId: this.groupId(),
      date: this.date(),
      notes: this.notes(),
      receiptData: this.newReceipt(),
    }
    return this.finish((vault) => {
      const entry = this.entry()
      if (entry) updateTransaction(vault, entry.id, input)
      else createTransaction(vault, input)
    })
  }

  protected remove(): Promise<void> {
    return this.finish((vault) => {
      const entry = this.entry()
      if (entry) deleteTransaction(vault, entry.id)
    })
  }

  private async finish(change: Parameters<Vault['session']['run']>[0]): Promise<void> {
    if (this.pending() || this.reading()) return
    this.pending.set(true)
    this.error.set(null)
    try {
      await this.vault.session.run(change, { dirty: true })
      this.closed.emit()
    } catch (error) {
      this.error.set(error)
    } finally {
      this.pending.set(false)
    }
  }
}
