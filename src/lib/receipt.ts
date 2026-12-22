import { ValidationError } from '../domain/errors'
import { LIMITS } from './limits'
import { UnsafeJsonError, parseJsonSafely } from './safe-json'

const MIB = 1024 * 1024

export const RECEIPT_MAX_MB = LIMITS.receiptBytes / MIB
export const RECEIPT_MAX_TYPES = 50
const NAME_CHARS = 120

/** Admin choice, stored in `settings`. `types` are canonical file extensions; `null` allows every file. */
export type ReceiptPolicy = { maxMb: number; types: string[] | null }

export const DEFAULT_RECEIPT_POLICY: ReceiptPolicy = { maxMb: RECEIPT_MAX_MB, types: null }

export type ReceiptInfo = { name: string | null; mime: string; bytes: number }

const STRICT_HEADER = /^data:([a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*)(?:;name=([A-Za-z0-9%_.!~*'()-]+))?;base64,/
const HEADER = /^data:([^;,]*)(?:;name=([^;,]*))?;base64,/
const MIME = /^[a-z0-9][a-z0-9.+-]{0,63}\/[a-z0-9][a-z0-9.+-]{0,126}$/
/** Longer than any header {@link receiptDataUrl} writes: the MIME type plus a name of up to 12 encoded characters each. */
const HEADER_CHARS = 2048

const IMAGE_EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
const ALIASES: Record<string, string> = { jpeg: 'jpg', tiff: 'tif', htm: 'html' }

function startsWith(bytes: Uint8Array, prefix: number[], offset = 0): boolean {
  return prefix.every((value, index) => bytes[offset + index] === value)
}

const ascii = (text: string): number[] => [...text].map((char) => char.charCodeAt(0))

function matchesMagic(mime: string, head: Uint8Array): boolean {
  switch (mime) {
    case 'image/png':
      return startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    case 'image/jpeg':
      return startsWith(head, [0xff, 0xd8, 0xff])
    case 'image/gif':
      return startsWith(head, ascii('GIF87a')) || startsWith(head, ascii('GIF89a'))
    case 'image/webp':
      return startsWith(head, ascii('RIFF')) && startsWith(head, ascii('WEBP'), 8)
    default:
      return false
  }
}

/** Drops path separators, control characters and invisible marks that can disguise an extension; keeps the extension when shortening. */
export function cleanReceiptName(name: string): string {
  const chars = [...name.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Cs}\\/:*?"<>|]/gu, '_').trim()]
  if (chars.length <= NAME_CHARS) return chars.join('')
  const extension = /\.[^.]{1,16}$/u.exec(chars.join(''))?.[0] ?? ''
  return chars.slice(0, NAME_CHARS - [...extension].length).join('') + extension
}

export function receiptDataUrl(name: string, mime: string, base64: string): string {
  const type = mime.toLowerCase().split(';')[0].trim()
  const clean = cleanReceiptName(name)
  return `data:${MIME.test(type) ? type : 'application/octet-stream'}${clean ? `;name=${encodeURIComponent(clean)}` : ''};base64,${base64}`
}

function decodeName(encoded: string | undefined): string | null {
  if (!encoded) return null
  try {
    return cleanReceiptName(decodeURIComponent(encoded)) || null
  } catch {
    return null
  }
}

/** Decoded size of a base64 data URL. */
export function receiptBytes(dataUrl: string): number {
  const start = dataUrl.indexOf(',') + 1
  const padding = dataUrl.endsWith('==') ? 2 : dataUrl.endsWith('=') ? 1 : 0
  return ((dataUrl.length - start) / 4) * 3 - padding
}

export function receiptInfo(dataUrl: string): ReceiptInfo {
  const match = HEADER.exec(dataUrl.slice(0, HEADER_CHARS))
  return { name: decodeName(match?.[2]), mime: match?.[1] ?? 'application/octet-stream', bytes: receiptBytes(dataUrl) }
}

/** Only raster images whose bytes match their type are ever shown in the page; everything else is download-only. */
export function canPreviewReceipt(dataUrl: string): boolean {
  const { mime } = receiptInfo(dataUrl)
  if (!(mime in IMAGE_EXTENSIONS)) return false
  const start = dataUrl.indexOf(',') + 1
  try {
    return matchesMagic(mime, Uint8Array.from(atob(dataUrl.slice(start, start + 16)), (char) => char.charCodeAt(0)))
  } catch {
    return false
  }
}

export function receiptFileName(dataUrl: string): string {
  const { name, mime } = receiptInfo(dataUrl)
  if (name) return name
  const extension = IMAGE_EXTENSIONS[mime]
  return extension ? `receipt.${extension}` : 'receipt'
}

function canonicalType(extension: string): string {
  return ALIASES[extension] ?? extension
}

function extensionOf(name: string | null, mime: string): string | null {
  if (name == null) return IMAGE_EXTENSIONS[mime] ?? null
  const dot = name.lastIndexOf('.')
  return dot < 0 ? null : canonicalType(name.slice(dot + 1).toLowerCase())
}

export function allowsReceiptFile(policy: ReceiptPolicy, name: string | null, mime: string): boolean {
  if (policy.types === null) return true
  const extension = extensionOf(name, mime)
  return extension !== null && policy.types.includes(extension)
}

/** What the file picker offers; `undefined` offers every file. */
export function receiptAccept(policy: ReceiptPolicy): string | undefined {
  if (policy.types === null) return undefined
  const aliases = Object.entries(ALIASES).filter(([, canonical]) => policy.types?.includes(canonical)).map(([alias]) => alias)
  return [...policy.types, ...aliases].map((extension) => `.${extension}`).join(',')
}

/** "PDF, .jpeg *.png" → `['pdf', 'jpg', 'png']`. */
export function parseReceiptTypes(text: string): string[] {
  const types = new Set<string>()
  for (const part of text.split(/[\s,;]+/)) {
    if (!part) continue
    const extension = part.toLowerCase().replace(/^\*?\./, '')
    if (!/^[a-z0-9]{1,10}$/.test(extension)) throw new ValidationError('RECEIPT_TYPES')
    types.add(canonicalType(extension))
  }
  if (types.size === 0 || types.size > RECEIPT_MAX_TYPES) throw new ValidationError('RECEIPT_TYPES')
  return [...types]
}

export function assertReceiptPolicy(policy: ReceiptPolicy): ReceiptPolicy {
  if (!Number.isInteger(policy.maxMb) || policy.maxMb < 1 || policy.maxMb > RECEIPT_MAX_MB) throw new ValidationError('RECEIPT_LIMIT')
  return { maxMb: policy.maxMb, types: policy.types === null ? null : parseReceiptTypes(policy.types.join(',')) }
}

/** A missing or unreadable setting means the default, which the hard limits still bound. */
export function parseReceiptPolicy(stored: string | null): ReceiptPolicy {
  if (stored == null) return DEFAULT_RECEIPT_POLICY
  try {
    const value = parseJsonSafely(stored, { maxChars: 4096 }) as Partial<Record<keyof ReceiptPolicy, unknown>> | null
    const types = value?.types
    if (types !== null && !(Array.isArray(types) && types.every((type) => typeof type === 'string'))) return DEFAULT_RECEIPT_POLICY
    return assertReceiptPolicy({ maxMb: Number(value?.maxMb), types })
  } catch (error) {
    if (error instanceof UnsafeJsonError || error instanceof ValidationError) return DEFAULT_RECEIPT_POLICY
    throw error
  }
}

/** A scan for a wrong character, not one greedy match: that keeps a backtrack entry per character, millions for a large file. */
function isBase64(text: string): boolean {
  if (text.length === 0 || text.length % 4 !== 0) return false
  return !/[^A-Za-z0-9+/]/.test(text.endsWith('==') ? text.slice(0, -2) : text.endsWith('=') ? text.slice(0, -1) : text)
}

export function assertReceipt(dataUrl: string, policy: ReceiptPolicy = DEFAULT_RECEIPT_POLICY): void {
  const maxBytes = Math.min(policy.maxMb * MIB, LIMITS.receiptBytes)
  if (dataUrl.length > Math.ceil(maxBytes / 3) * 4 + HEADER_CHARS) throw new ValidationError('RECEIPT_SIZE')
  const match = STRICT_HEADER.exec(dataUrl.slice(0, HEADER_CHARS))
  if (!match || !isBase64(dataUrl.slice(match[0].length))) throw new ValidationError('RECEIPT_INVALID')
  if (receiptBytes(dataUrl) > maxBytes) throw new ValidationError('RECEIPT_SIZE')
  if (!allowsReceiptFile(policy, decodeName(match[2]), match[1])) throw new ValidationError('RECEIPT_TYPE')
}
