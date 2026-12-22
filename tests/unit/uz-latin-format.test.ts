import { afterEach, describe, expect, it, vi } from 'vitest'

const RealDateTimeFormat = Intl.DateTimeFormat
const spaces = (text: string) => text.replace(/\s/gu, ' ')

/** A browser without Uzbek (Latin) data, as Chromium is: it writes months as "M12". */
async function moneyWithoutUzLatin() {
  vi.stubGlobal('Intl', {
    ...Object.fromEntries(Object.getOwnPropertyNames(Intl).map((name) => [name, Intl[name as keyof typeof Intl]])),
    DateTimeFormat: function (locale: string, options?: Intl.DateTimeFormatOptions) {
      return locale.startsWith('uz-Latn') ? { format: () => 'M12' } : new RealDateTimeFormat(locale, options)
    },
  })
  vi.resetModules()
  return import('../../src/lib/money')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('Uzbek (Latin) formatting', () => {
  it('writes the same dates and months with and without the browser data', async () => {
    const native = await import('../../src/lib/money')
    const months = Array.from({ length: 12 }, (_, index) => `2026-${String(index + 1).padStart(2, '0')}`)
    const read = (money: typeof native) => [
      ...months.map((month) => spaces(money.formatIsoDate(`${month}-05`, 'uz-Latn'))),
      ...months.map((month) => money.formatMonth(month, 'uz-Latn')),
      spaces(money.formatWhen('2026-12-22T09:05:00Z', 'uz-Latn')),
    ]
    const expected = read(native)
    expect(expected[11]).toBe('5-dek, 2026')
    vi.resetModules()
    expect(read(await moneyWithoutUzLatin())).toEqual(expected)
  })

  it('groups digits the Uzbek way and keeps chart units in Latin letters', async () => {
    const native = await import('../../src/lib/money')
    const samples = [950, 4_500, 1_200_000, 3_000_000_000]
    const units = samples.map(native.compactNumber('uz-Latn')).map(spaces)
    const usd = spaces(native.formatMoney(-123_456_750, 'USD', 'uz-Latn'))
    vi.resetModules()
    const money = await moneyWithoutUzLatin()
    expect(samples.map(money.compactNumber('uz-Latn')).map(spaces)).toEqual(units)
    expect(spaces(money.formatMoney(-123_456_750, 'USD', 'uz-Latn'))).toBe(usd)
    expect(usd).toContain('1 234 567,50')
  })

  it('leaves the other languages alone', async () => {
    const money = await moneyWithoutUzLatin()
    expect(money.formatIsoDate('2026-12-22', 'en')).toBe('Dec 22, 2026')
    expect(money.formatMonth('2026-12', 'en')).toBe('Dec')
    expect(money.compactNumber('en')(1_200_000)).toBe('1.2M')
  })
})
