import { expiryLabel, lastFour } from '../domain/cards'
import type { SecureItem, SubscriptionItem } from '../domain/safes'
import { nextRenewal } from '../domain/subscriptions'
import type { Locale, MessageKey } from '../i18n'
import { formatIsoDate, formatMoney } from './money'

type T = (key: MessageKey) => string

export function cycleText(item: Pick<SubscriptionItem, 'cycle' | 'customDays'>, t: T): string {
  if (item.cycle === 'CUSTOM') return `${item.customDays ?? 0} ${t('safes.sub.inDays')}`
  return t(`safes.sub.cycles.${item.cycle}`)
}

export function itemSubtitle(item: SecureItem, t: T, locale: Locale, today: string): string {
  if (item.kind === 'CARD') return `${t(`safes.card.brands.${item.brand}`)} •••• ${lastFour(item.number)} · ${expiryLabel(item.expMonth, item.expYear)}`
  if (item.kind === 'SUBSCRIPTION') {
    const price = `${formatMoney(item.amountMinor, item.currency, locale)} · ${cycleText(item, t)}`
    if (item.status !== 'ACTIVE') return `${price} · ${t(`safes.sub.statuses.${item.status}`)}`
    return `${price} · ${formatIsoDate(nextRenewal(item.anchorDate, item.cycle, item.customDays, today), locale)}`
  }
  return t('safes.kinds.NOTE')
}
