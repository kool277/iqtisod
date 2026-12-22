import { ValidationError } from '../domain/errors'
import type { CurrencyCode } from '../domain/types'
import type { Locale } from '../i18n'

export const CURRENCY_MINOR_UNITS: Readonly<Record<CurrencyCode, number>> = {
  USD: 2,
  UZS: 2,
  EUR: 2,
  RUB: 2,
}

export const MAX_AMOUNT_MINOR = 999_999_999_999_999

export function minorUnitOf(currency: string): number {
  const exponent = (CURRENCY_MINOR_UNITS as Record<string, number | undefined>)[currency]
  if (exponent === undefined) throw new ValidationError('CURRENCY')
  return exponent
}

export function roundHalfEven(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n !== denominator < 0n
  const n = numerator < 0n ? -numerator : numerator
  const d = denominator < 0n ? -denominator : denominator
  let quotient = n / d
  const twice = (n % d) * 2n
  if (twice > d || (twice === d && quotient % 2n === 1n)) quotient += 1n
  return negative ? -quotient : quotient
}

// /0+$/ backtracks quadratically on long runs of zeros followed by another digit.
function trimTrailingZeros(digits: string): string {
  let end = digits.length
  while (end > 0 && digits.charCodeAt(end - 1) === 48) end -= 1
  return digits.slice(0, end)
}

export function parseAmount(text: string, currency: string): number {
  const exponent = minorUnitOf(currency)
  const compact = text.replace(/[\s\u00a0\u202f]/g, '')
  const match = /^(\d+)(?:[.,](\d+))?$/.exec(compact)
  if (!match) throw new ValidationError('AMOUNT')
  const fraction = trimTrailingZeros(match[2] ?? '')
  if (fraction.length > exponent) throw new ValidationError('AMOUNT_PRECISION')
  const minor = BigInt(match[1]) * 10n ** BigInt(exponent) + BigInt(fraction.padEnd(exponent, '0') || '0')
  if (minor <= 0n) throw new ValidationError('AMOUNT')
  if (minor > BigInt(MAX_AMOUNT_MINOR)) throw new ValidationError('AMOUNT_LIMIT')
  return Number(minor)
}

export function legacyAmountToMinor(value: number, exponent: number): number {
  if (!Number.isFinite(value)) throw new Error(`Amount ${value} is not finite`)
  const [mantissa, power] = value.toExponential(14).split('e')
  const negative = mantissa.startsWith('-')
  const digits = BigInt(mantissa.replace(/[-.]/g, ''))
  const scale = Number(power) - 14 + exponent
  const magnitude = scale >= 0 ? digits * 10n ** BigInt(scale) : roundHalfEven(digits, 10n ** BigInt(-scale))
  const minor = negative ? -magnitude : magnitude
  if (minor > BigInt(Number.MAX_SAFE_INTEGER) || minor < -BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`Amount ${value} exceeds the exact integer range`)
  }
  return Number(minor)
}

function splitMinor(minor: number, exponent: number): { sign: string; whole: string; fraction: string } {
  const digits = Math.abs(minor).toString().padStart(exponent + 1, '0')
  return {
    sign: minor < 0 ? '-' : '',
    whole: digits.slice(0, digits.length - exponent),
    fraction: digits.slice(digits.length - exponent),
  }
}

export function minorToFixed(minor: number, currency: string): string {
  const exponent = minorUnitOf(currency)
  const { sign, whole, fraction } = splitMinor(minor, exponent)
  return exponent === 0 ? `${sign}${whole}` : `${sign}${whole}.${fraction}`
}

export function minorToDecimal(minor: number, currency: string): string {
  const exponent = minorUnitOf(currency)
  const { sign, whole, fraction } = splitMinor(minor, exponent)
  const trimmed = trimTrailingZeros(fraction)
  return trimmed ? `${sign}${whole}.${trimmed}` : `${sign}${whole}`
}

export function toMajor(minor: number, currency: string): number {
  return minor / 10 ** minorUnitOf(currency)
}

export function percentOf(numerator: number, denominator: number, decimals = 1): number {
  if (denominator === 0) return 0
  const scale = 10n ** BigInt(decimals)
  const scaled = roundHalfEven(BigInt(numerator) * 100n * scale, BigInt(denominator))
  return Number(scaled) / Number(scale)
}

// CLDR's Uzbek (Latin) abbreviations, as they stand inside a date.
const UZ_LATIN_MONTHS = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek']
const UZ_LATIN_COMPACT: Record<string, string> = { 'минг': 'ming', 'млн': 'mln', 'млрд': 'mlrd', 'трлн': 'trln' }

let lacksUzLatin: boolean | undefined

/** Chromium ships no Uzbek (Latin) data yet claims to support it, and writes "2026 M12 22" and "1,234.5". */
function uzLatinMissing(): boolean {
  lacksUzLatin ??= /\d/.test(new Intl.DateTimeFormat('uz-Latn-UZ', { month: 'short' }).format(new Date(2026, 11, 1)))
  return lacksUzLatin
}

/** For numbers and sorting. Dates go through the functions below. */
export function intlLocale(locale: Locale): string {
  switch (locale) {
    case 'ru':
      return 'ru-RU'
    case 'uz-Latn':
      // Uzbek (Cyrillic) groups digits and places currencies the same way, and Chromium has its data.
      return uzLatinMissing() ? 'uz-Cyrl-UZ' : 'uz-Latn-UZ'
    case 'uz-Cyrl':
      return 'uz-Cyrl-UZ'
    default:
      return 'en-US'
  }
}

export function formatMoney(minor: number, currency: string, locale: Locale): string {
  const exponent = (CURRENCY_MINOR_UNITS as Record<string, number | undefined>)[currency] ?? 2
  const fraction = minor % 10 ** exponent === 0 ? 0 : exponent
  const value = minor / 10 ** exponent
  try {
    return new Intl.NumberFormat(intlLocale(locale), {
      style: 'currency',
      currency,
      minimumFractionDigits: fraction,
      maximumFractionDigits: exponent,
    }).format(value)
  } catch {
    return `${minorToDecimal(minor, 'USD')} ${currency}`
  }
}

export function formatIsoDate(iso: string, locale: Locale): string {
  const [year, month, day] = iso.split('-').map(Number)
  const date = new Date(year, (month ?? 1) - 1, day ?? 1)
  return mediumDate(date, locale)
}

function mediumDate(date: Date, locale: Locale): string {
  if (locale === 'uz-Latn' && uzLatinMissing()) return `${date.getDate()}-${UZ_LATIN_MONTHS[date.getMonth()]}, ${date.getFullYear()}`
  return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: 'medium' }).format(date)
}

/** The short name of a `YYYY-MM` month, for chart axes. */
export function formatMonth(month: string, locale: Locale): string {
  const [year, number] = month.split('-').map(Number)
  if (locale === 'uz-Latn' && uzLatinMissing()) {
    const name = UZ_LATIN_MONTHS[number - 1]
    return name[0].toUpperCase() + name.slice(1)
  }
  return new Intl.DateTimeFormat(intlLocale(locale), { month: 'short' }).format(new Date(year, number - 1, 1))
}

/** Short numbers for chart axes, such as "1.2M". */
export function compactNumber(locale: Locale): (value: number) => string {
  const format = new Intl.NumberFormat(intlLocale(locale), { notation: 'compact', maximumFractionDigits: 1 })
  if (locale !== 'uz-Latn' || !uzLatinMissing()) return (value) => format.format(value)
  return (value) =>
    format
      .formatToParts(value)
      .map((part) => (part.type === 'compact' ? ` ${UZ_LATIN_COMPACT[part.value] ?? part.value}` : part.type === 'literal' ? '' : part.value))
      .join('')
}

export function formatWhen(value: string, locale: Locale): string {
  const date = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z')
  if (Number.isNaN(date.getTime())) return value
  if (locale === 'uz-Latn' && uzLatinMissing()) {
    const time = [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':')
    return `${mediumDate(date, locale)}, ${time}`
  }
  return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}
