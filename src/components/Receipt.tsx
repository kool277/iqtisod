import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { Dialog } from './Dialog'
import { Button } from './ui'
import { useI18n } from '../context/I18nContext'
import { useVault } from '../context/VaultContext'
import { base64ToBytes } from '../crypto/encoding'
import { AppError, ValidationError } from '../domain/errors'
import { downloadFile } from '../lib/download'
import { textForError } from '../lib/errors'
import { allowsReceiptFile, canPreviewReceipt, receiptAccept, receiptDataUrl, receiptFileName, receiptInfo } from '../lib/receipt'
import { fillTemplate } from '../lib/template'
import { readReceipt, receiptPolicy } from '../services/finance.service'

const KIB = 1024
const MIB = KIB * KIB

/** Always `application/octet-stream`: a stored HTML or SVG file must never open as a page of this origin. */
export function downloadReceipt(receipt: string): void {
  downloadFile(base64ToBytes(receipt.slice(receipt.indexOf(',') + 1)), receiptFileName(receipt), 'application/octet-stream')
}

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

function sizeText(bytes: number): string {
  return bytes < MIB ? `${Math.max(1, Math.round(bytes / KIB))} KB` : `${(bytes / MIB).toFixed(1)} MB`
}

export function ReceiptPreview({ receipt, onClose }: { receipt: string; onClose: () => void }) {
  const { t } = useI18n()
  return (
    <Dialog title={receiptFileName(receipt)} onClose={onClose} testId="receipt-preview" wide>
      <div className="grid justify-items-center gap-4">
        <img src={receipt} alt={t('tx.receipt')} className="max-h-[65vh] max-w-full rounded-2xl" />
        <Button variant="quiet" onClick={() => downloadReceipt(receipt)}>
          {t('tx.downloadReceipt')}
        </Button>
      </div>
    </Dialog>
  )
}

/** `value` is `undefined` while the stored receipt of `entryId` is unchanged. */
export function ReceiptField({
  entryId,
  value,
  onChange,
  onError,
  onReading,
}: {
  entryId: string | null
  value: string | null | undefined
  onChange: (receipt: string | null) => void
  onError: (message: string | null) => void
  onReading: (reading: boolean) => void
}) {
  const { t } = useI18n()
  const { query } = useVault()
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef(0)
  const [preview, setPreview] = useState(false)
  const closePreview = useCallback(() => setPreview(false), [])
  const policy = useMemo(() => query((vault) => receiptPolicy(vault)), [query])
  const stored = useMemo(() => (entryId ? query((vault) => readReceipt(vault, entryId)) : null), [query, entryId])
  const receipt = value === undefined ? stored : value
  const details = useMemo(() => (receipt ? { ...receiptInfo(receipt), fileName: receiptFileName(receipt), image: canPreviewReceipt(receipt) } : null), [receipt])

  async function onFile(file: File | undefined) {
    // Cleared so that the same file can be picked again and a refused file is not shown as attached.
    if (input.current) input.current.value = ''
    if (!file) return
    const turn = (latest.current += 1)
    onError(null)
    onReading(true)
    try {
      if (file.size > policy.maxMb * MIB) throw new ValidationError('RECEIPT_SIZE')
      if (file.size === 0) throw new ValidationError('RECEIPT_INVALID')
      if (!allowsReceiptFile(policy, file.name, file.type)) throw new ValidationError('RECEIPT_TYPE')
      const base64 = await readBase64(file)
      if (turn === latest.current) onChange(receiptDataUrl(file.name, file.type, base64))
    } catch (caught) {
      if (!(caught instanceof AppError)) throw caught
      if (turn === latest.current) onError(textForError(caught, t))
    } finally {
      if (turn === latest.current) onReading(false)
    }
  }

  function remove() {
    latest.current += 1
    onReading(false)
    onChange(null)
  }

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {t('tx.receipt')}
      </label>
      <input
        ref={input}
        id={id}
        data-testid="tx-receipt"
        type="file"
        accept={receiptAccept(policy)}
        aria-describedby={`${id}-hint`}
        // The field is cleared after each pick; its own "no file chosen" would contradict the name shown below.
        className={`block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-xl file:border file:border-solid file:border-line file:bg-card file:px-3 file:py-2 file:text-ink ${receipt ? 'text-transparent' : ''}`}
        onChange={(event) => void onFile(event.target.files?.[0])}
      />
      <p id={`${id}-hint`} className="mt-1 break-words text-xs text-muted">
        {fillTemplate(t(policy.types ? 'tx.receiptHintTypes' : 'tx.receiptHintAll'), { types: policy.types?.join(', ') ?? '', max: String(policy.maxMb) })}
      </p>
      {receipt && details ? (
        <div className="mt-2 grid gap-2">
          <p data-testid="tx-receipt-name" className="break-all text-sm">
            {details.fileName} · {sizeText(details.bytes)}
          </p>
          <div className="flex flex-wrap gap-2">
            {details.image ? (
              <Button variant="quiet" data-testid="tx-receipt-view" onClick={() => setPreview(true)}>
                {t('tx.viewReceipt')}
              </Button>
            ) : null}
            <Button variant="quiet" data-testid="tx-receipt-download" onClick={() => downloadReceipt(receipt)}>
              {t('tx.downloadReceipt')}
            </Button>
            <Button variant="ghost" data-testid="tx-receipt-remove" onClick={remove}>
              {t('tx.removeReceipt')}
            </Button>
          </div>
        </div>
      ) : null}
      {preview && receipt ? <ReceiptPreview receipt={receipt} onClose={closePreview} /> : null}
    </div>
  )
}
