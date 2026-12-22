import { useI18n } from '../../context/I18nContext'
import { expiryLabel, lastFour } from '../../domain/cards'
import type { CardItem } from '../../domain/safes'
import { useTilt } from '../motion/useTilt'

/**
 * A picture of the card that turns over. It repeats what the fields beside it say, so it is hidden from assistive tech,
 * and it never receives the full number or the CVV: those stay in the fields that ask for the password and hide again.
 */
export function BankCard({ card, flipped, onFlip }: { card: CardItem; flipped: boolean; onFlip: () => void }) {
  const { t } = useI18n()
  const tilt = useTilt(12)
  return (
    <div
      aria-hidden="true"
      data-testid="bank-card"
      data-flipped={flipped ? '' : undefined}
      className="bank-card mx-auto mb-5 w-full max-w-80 cursor-pointer select-none"
      onClick={onFlip}
      {...tilt}
    >
      <div className="bank-card-lean">
        <div className="bank-card-body">
          <div className="bank-card-face flex flex-col justify-between p-5">
            <div className="flex items-start justify-between gap-3 text-sm font-medium">
              <span className="min-w-0 truncate">{card.bank || card.title}</span>
              <span className="shrink-0">{t(`safes.card.brands.${card.brand}`)}</span>
            </div>
            <span className="h-7 w-10 rounded-md bg-linear-135 from-[#ffe9a8] to-[#d9a520]" />
            <div className="font-mono text-lg tracking-wider">•••• {lastFour(card.number)}</div>
            <div className="flex items-end justify-between gap-3 text-xs">
              <span className="min-w-0 truncate">{card.cardholder}</span>
              <span className="shrink-0 tabular-nums">{expiryLabel(card.expMonth, card.expYear)}</span>
            </div>
          </div>
          <div className="bank-card-face bank-card-back">
            <div className="mt-6 h-10 bg-black/80" />
            <div className="mx-5 mt-5 flex h-9 items-center justify-end rounded bg-white/90 px-3 font-mono text-sm text-black">•••</div>
          </div>
        </div>
      </div>
    </div>
  )
}
