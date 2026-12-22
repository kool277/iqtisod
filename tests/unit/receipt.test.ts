import { describe, expect, it } from 'vitest'
import { AppError } from '../../src/domain/errors'
import { LIMITS } from '../../src/lib/limits'
import {
  DEFAULT_RECEIPT_POLICY,
  assertReceipt,
  canPreviewReceipt,
  cleanReceiptName,
  parseReceiptPolicy,
  parseReceiptTypes,
  receiptAccept,
  receiptBytes,
  receiptDataUrl,
  receiptFileName,
  receiptInfo,
} from '../../src/lib/receipt'

const ascii = (text: string): number[] => [...text].map((char) => char.charCodeAt(0))

const MAGIC = {
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, ...ascii('IHDR')],
  jpeg: [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...ascii('JFIF')],
  gif89: ascii('GIF89a'),
  gif87: ascii('GIF87a'),
  webp: [...ascii('RIFF'), 0x24, 0, 0, 0, ...ascii('WEBPVP8 ')],
}

function dataUrl(type: string, bytes: number[] | Uint8Array, size = 0): string {
  const body = new Uint8Array(Math.max(size, bytes.length))
  body.set(bytes)
  return `data:${type};base64,${Buffer.from(body).toString('base64')}`
}

function codeOf(fn: () => unknown): string | null {
  try {
    fn()
    return null
  } catch (error) {
    return error instanceof AppError ? error.code : 'unexpected'
  }
}

const text = (value: string) => [...Buffer.from(value)]
const only = (...types: string[]) => ({ maxMb: 10, types })

describe('assertReceipt', () => {
  it('accepts every file type by default, with or without a name', () => {
    for (const [name, mime] of [
      ['scan.png', 'image/png'],
      ['invoice.pdf', 'application/pdf'],
      ['page.html', 'text/html'],
      ['drawing.svg', 'image/svg+xml'],
      ['bill.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['Чек №5 — ʻoʼ.heic', ''],
      ['noextension', 'Text/Plain;charset=utf-8'],
    ]) {
      for (const size of [1, 2, 3, 64]) {
        const url = receiptDataUrl(name, mime, Buffer.alloc(size, 7).toString('base64'))
        expect(codeOf(() => assertReceipt(url)), `${name}/${size}`).toBeNull()
        expect(receiptInfo(url)).toMatchObject({ name, bytes: size })
      }
    }
    expect(codeOf(() => assertReceipt(dataUrl('image/png', MAGIC.png)))).toBeNull()
  })

  it('refuses anything that is not a base64 data URL', () => {
    const good = Buffer.from(MAGIC.png).toString('base64')
    for (const url of [
      dataUrl('IMAGE/PNG', MAGIC.png),
      `data:image/png;charset=utf-8;base64,${good}`,
      `data:image/png;name=a"b;base64,${good}`,
      `data:image/png,${good}`,
      'data:image/svg+xml;utf8,<svg/>',
      'https://example.com/receipt.png',
      'javascript:alert(1)',
      '',
      ...[`${good}!`, `${good} `, `${good}\n`, good.slice(0, -1), '@@@@', `AA=A${good}`, `${good}===`, ''].map((body) => `data:image/png;base64,${body}`),
    ]) {
      expect(codeOf(() => assertReceipt(url)), url.slice(0, 60)).toBe('RECEIPT_INVALID')
    }
  })

  it('takes receipts of exactly 10 MB and refuses larger ones', () => {
    expect(LIMITS.receiptBytes).toBe(10 * 1024 * 1024)
    expect(codeOf(() => assertReceipt(dataUrl('application/pdf', [], LIMITS.receiptBytes)))).toBeNull()
    expect(codeOf(() => assertReceipt(dataUrl('application/pdf', [], LIMITS.receiptBytes + 1)))).toBe('RECEIPT_SIZE')
    expect(codeOf(() => assertReceipt(dataUrl('application/pdf', [], 2 * LIMITS.receiptBytes)))).toBe('RECEIPT_SIZE')
  })

  it('applies the policy: size and types', () => {
    const small = { maxMb: 1, types: null }
    expect(codeOf(() => assertReceipt(dataUrl('image/png', [], 1024 * 1024), small))).toBeNull()
    expect(codeOf(() => assertReceipt(dataUrl('image/png', [], 1024 * 1024 + 1), small))).toBe('RECEIPT_SIZE')
    expect(codeOf(() => assertReceipt(receiptDataUrl('A.JPEG', 'image/jpeg', 'AAAA'), only('jpg')))).toBeNull()
    expect(codeOf(() => assertReceipt(receiptDataUrl('a.pdf', 'application/pdf', 'AAAA'), only('jpg')))).toBe('RECEIPT_TYPE')
    expect(codeOf(() => assertReceipt(receiptDataUrl('a.pdf.exe', 'application/pdf', 'AAAA'), only('pdf')))).toBe('RECEIPT_TYPE')
    expect(codeOf(() => assertReceipt(receiptDataUrl('pdf', 'application/pdf', 'AAAA'), only('pdf')))).toBe('RECEIPT_TYPE')
    expect(codeOf(() => assertReceipt('data:image/jpeg;base64,AAAA', only('jpg')))).toBeNull()
    expect(codeOf(() => assertReceipt('data:application/pdf;base64,AAAA', only('pdf')))).toBe('RECEIPT_TYPE')
  })
})

describe('canPreviewReceipt', () => {
  it('shows only raster images whose bytes match their type', () => {
    for (const [type, magic] of [['image/png', MAGIC.png], ['image/jpeg', MAGIC.jpeg], ['image/webp', MAGIC.webp], ['image/gif', MAGIC.gif89], ['image/gif', MAGIC.gif87]] as [string, number[]][]) {
      expect(canPreviewReceipt(dataUrl(type, magic)), type).toBe(true)
      expect(canPreviewReceipt(receiptDataUrl('x', type, Buffer.from(magic).toString('base64'))), type).toBe(true)
    }
    for (const url of [
      dataUrl('image/svg+xml', text('<svg onload="alert(1)"/>')),
      dataUrl('text/html', text('<script>alert(1)</script>')),
      dataUrl('image/png', text('<svg onload="alert(1)">')),
      dataUrl('image/png', MAGIC.jpeg),
      dataUrl('image/png', MAGIC.png.slice(0, 7)),
      dataUrl('image/webp', [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WAVE')]),
      dataUrl('application/octet-stream', MAGIC.png),
      'data:image/png;base64,@@@@',
      '',
    ]) {
      expect(canPreviewReceipt(url), url.slice(0, 40)).toBe(false)
    }
  })
})

describe('receipt names', () => {
  it('removes paths, control characters and direction marks, and keeps the extension when shortening', () => {
    expect(cleanReceiptName('../../etc/a\u0000b.pdf')).toBe('.._.._etc_a_b.pdf')
    expect(cleanReceiptName('invoice\u202Efdp.exe')).toBe('invoice_fdp.exe')
    expect(cleanReceiptName('\uD800.png')).toBe('_.png')
    const long = cleanReceiptName(`${'я'.repeat(400)}.pdf`)
    expect([...long]).toHaveLength(120)
    expect(long.endsWith('.pdf')).toBe(true)
    const longest = receiptDataUrl('😀'.repeat(400), 'application/pdf', 'AAAA')
    expect(codeOf(() => assertReceipt(longest))).toBeNull()
    expect(receiptInfo(longest).name).toBe('😀'.repeat(120))
  })

  it('falls back when a receipt has no usable name', () => {
    expect(receiptFileName('data:image/jpeg;base64,AAAA')).toBe('receipt.jpg')
    expect(receiptFileName('data:application/pdf;base64,AAAA')).toBe('receipt')
    expect(receiptFileName('data:application/pdf;name=%E0%A4%A;base64,AAAA')).toBe('receipt')
  })
})

describe('receipt policy', () => {
  it('reads extension lists and refuses bad ones', () => {
    expect(parseReceiptTypes('PDF, .jpeg *.png;docx pdf')).toEqual(['pdf', 'jpg', 'png', 'docx'])
    for (const bad of ['', ' , ', 'p/df', 'a.b', 'пдф', 'abcdefghijk', Array.from({ length: 51 }, (_, i) => `a${i}`).join(',')]) {
      expect(codeOf(() => parseReceiptTypes(bad)), bad).toBe('RECEIPT_TYPES')
    }
    expect(receiptAccept(DEFAULT_RECEIPT_POLICY)).toBeUndefined()
    expect(receiptAccept(only('pdf', 'jpg'))).toBe('.pdf,.jpg,.jpeg')
  })

  it('uses the default for a missing or damaged setting', () => {
    expect(DEFAULT_RECEIPT_POLICY).toEqual({ maxMb: 10, types: null })
    expect(parseReceiptPolicy('{"maxMb":3,"types":["pdf"]}')).toEqual({ maxMb: 3, types: ['pdf'] })
    for (const bad of [null, '', '{', 'null', '[]', '{"maxMb":11,"types":null}', '{"maxMb":1.5,"types":null}', '{"maxMb":2}', '{"maxMb":2,"types":[1]}', '{"maxMb":2,"types":[]}', '{"__proto__":1}']) {
      expect(parseReceiptPolicy(bad), String(bad)).toEqual(DEFAULT_RECEIPT_POLICY)
    }
  })
})

describe('receiptBytes', () => {
  it('computes the decoded size from the base64 length and padding', () => {
    expect(receiptBytes('data:image/png;base64,AAAA')).toBe(3)
    expect(receiptBytes('data:image/png;base64,AAA=')).toBe(2)
    expect(receiptBytes('data:image/png;base64,AA==')).toBe(1)
    expect(receiptBytes('data:image/png;base64,')).toBe(0)
    for (const size of [1, 2, 3, 4, 5, 100, 1001, LIMITS.receiptBytes]) {
      expect(receiptBytes(dataUrl('image/png', MAGIC.png, size)), String(size)).toBe(Math.max(size, MAGIC.png.length))
    }
  })
})
