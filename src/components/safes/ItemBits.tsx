import { CreditCard, Repeat, Star, StickyNote } from 'lucide-react'
import { useI18n } from '../../context/I18nContext'
import { expiryStatus } from '../../domain/cards'
import type { ItemKind, SecureItem } from '../../domain/safes'
import { itemSubtitle } from '../../lib/item-text'

export { cycleText, itemSubtitle } from '../../lib/item-text'

export const KIND_ICONS: Record<ItemKind, typeof CreditCard> = { CARD: CreditCard, SUBSCRIPTION: Repeat, NOTE: StickyNote }

export function ItemBadge({ item, today }: { item: SecureItem; today: string }) {
  if (item.kind !== 'CARD') return null
  const status = expiryStatus(item.expMonth, item.expYear, today)
  if (status === 'OK') return null
  return <ExpiryBadge status={status} />
}

export function ExpiryBadge({ status }: { status: 'SOON' | 'EXPIRED' }) {
  const { t } = useI18n()
  return (
    <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${status === 'EXPIRED' ? 'bg-clay/15 text-clay-ink' : 'bg-brass-soft text-brass'}`}>
      {status === 'EXPIRED' ? t('safes.card.expired') : t('safes.card.expiresSoon')}
    </span>
  )
}

export function ItemLine({
  item,
  today,
  selected,
  onOpen,
  extra,
}: {
  item: SecureItem
  today: string
  selected?: boolean
  onOpen: () => void
  extra?: string
}) {
  const { t, locale } = useI18n()
  const Icon = KIND_ICONS[item.kind]
  return (
    <button
      type="button"
      data-testid="safe-item"
      data-kind={item.kind}
      onClick={onOpen}
      className={`flex w-full min-w-0 items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition ${selected ? 'border-accent-ink bg-accent/5' : 'border-line bg-card hover:bg-fill'}`}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-inset text-muted" aria-hidden="true">
        <Icon size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-sm font-medium">{item.title}</span>
          {item.favorite ? <Star size={12} className="shrink-0 fill-brass text-brass" aria-label={t('safes.favorites')} /> : null}
        </span>
        <span className="block truncate text-xs text-muted">{extra ? `${extra} · ` : ''}{itemSubtitle(item, t, locale, today)}</span>
      </span>
      <ItemBadge item={item} today={today} />
    </button>
  )
}
