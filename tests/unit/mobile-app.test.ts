import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mobileMessages } from '../../mobile/src/app/core/mobile-messages'
import { placeFor } from '../../mobile/src/app/core/navigation'

const MOBILE = join(__dirname, '../../mobile')

describe('mobile navigation', () => {
  it('sends a page left by an idle lock through sign-in and back to it', () => {
    const login = placeFor('/app/transactions', 'locked', 'idle')
    expect(login).toMatch(/^\/login\?/)
    expect(placeFor(login, 'locked', 'idle')).toBe(login)
    expect(placeFor(login, 'ready', null)).toBe('/app/transactions')
  })

  it('forgets the page after Lock', () => {
    expect(placeFor('/app/safes', 'locked', 'manual')).toBe('/login')
  })

  it('never leads out of the app after sign-in', () => {
    for (const target of ['https://example.com', '//example.com', '/login', 'javascript:alert(1)']) {
      expect(placeFor(`/login?next=${encodeURIComponent(target)}`, 'ready', null)).toBe('/app')
      expect(placeFor(`/login?from=${encodeURIComponent(target)}`, 'ready', null)).toBe('/app')
    }
  })

  it('shows only setup and joining before there is a vault, and only the account page until a given password is changed', () => {
    expect(placeFor('/app', 'setup', null)).toBe('/setup')
    expect(placeFor('/register', 'setup', null)).toBe('/register')
    expect(placeFor('/app/safes', 'ready', null, true)).toBe('/app/account')
    expect(placeFor('/register', 'challenge', null)).toBe('/login')
  })
})

describe('mobile texts', () => {
  it('has every text in every language', () => {
    const keys = Object.keys(mobileMessages.en).sort()
    for (const messages of Object.values(mobileMessages)) {
      expect(Object.keys(messages).sort()).toEqual(keys)
      expect(Object.values(messages).every((text) => text.trim() !== '')).toBe(true)
    }
  })

  it('writes Uzbek letters with U+02BB and U+02BC', () => {
    for (const text of Object.values(mobileMessages['uz-Latn'])) expect(text).not.toMatch(/['‘’`]|[^oOgG]\u02BB/)
  })
})

describe('packaged app', () => {
  it('keeps the vault out of cloud backups and shares only its share folder', () => {
    const manifest = readFileSync(join(MOBILE, 'android/app/src/main/AndroidManifest.xml'), 'utf8')
    expect(manifest).toContain('android:allowBackup="false"')
    expect([...manifest.matchAll(/uses-permission android:name="([^"]+)"/g)].map((match) => match[1])).toEqual(['android.permission.INTERNET'])
    const paths = readFileSync(join(MOBILE, 'android/app/src/main/res/xml/file_paths.xml'), 'utf8')
    expect([...paths.matchAll(/<([\w-]+-path)[^>]*path="([^"]+)"/g)].map((match) => match.slice(1))).toEqual([['cache-path', 'share/']])
    expect(readFileSync(join(MOBILE, 'ios/App/App/AppDelegate.swift'), 'utf8')).toContain('isExcludedFromBackup = true')
  })
})
