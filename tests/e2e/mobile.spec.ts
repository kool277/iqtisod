import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { watchViolations } from '../support/csp'
import { finishSetup, KEYS_BUILD } from '../support/keys'

const ADMIN = { email: 'admin@example.com', password: 'Correct horse lantern 7' }
const CARD_NUMBER = '4111111111111111'

test.skip(process.env.E2E_TARGET !== 'preview', 'The mobile app is served beside the site only in the production build')
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

async function createVault(page: Page, path: '/' | '/m/') {
  await page.goto(path)
  await page.getByTestId('setup-name').fill('Home')
  await page.getByTestId('setup-email').fill(ADMIN.email)
  await page.getByTestId('setup-password').fill(ADMIN.password)
  await page.getByTestId('setup-confirm').fill(ADMIN.password)
  await page.getByTestId('setup-submit').click()
  await finishSetup(page)
}

async function signIn(page: Page, who = ADMIN) {
  await page.getByTestId('login-email').fill(who.email)
  await page.getByTestId('login-password').fill(who.password)
  await page.getByTestId('login-submit').click()
}

async function addRecord(page: Page, type: 'INCOME' | 'EXPENSE', amount: string, notes: string) {
  await page.getByTestId('tab-ledger').click()
  await page.getByTestId('add-transaction').click()
  await page.getByTestId(`tx-type-${type}`).click()
  await page.getByTestId('tx-amount').fill(amount)
  await page.getByTestId('tx-notes').fill(notes)
  await page.getByTestId('tx-save').click()
  await expect(page.getByTestId('tx-form')).toHaveCount(0)
  await expect(page.getByTestId('tx-row').filter({ hasText: notes })).toBeVisible()
}

async function saved(page: Page) {
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved')
}

test('keeps a ledger on a phone, and the full version opens the same vault', async ({ page }) => {
  const violations = await watchViolations(page)
  await createVault(page, '/m/')
  await addRecord(page, 'INCOME', '1000', 'Salary')
  await addRecord(page, 'EXPENSE', '200', 'Groceries')

  await page.getByTestId('tx-row').filter({ hasText: 'Groceries' }).click()
  await page.getByTestId('tx-receipt').setInputFiles({ name: 'check.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 receipt') })
  await expect(page.getByTestId('tx-receipt-name')).toBeVisible()
  await page.getByTestId('tx-amount').fill('250')
  await page.getByTestId('tx-save').click()
  await expect(page.getByTestId('tx-form')).toHaveCount(0)

  await page.getByTestId('tx-row').filter({ hasText: 'Groceries' }).click()
  const download = page.waitForEvent('download')
  await page.getByTestId('tx-receipt-download').click()
  expect(readFileSync((await (await download).path())!, 'utf8')).toBe('%PDF-1.4 receipt')
  await page.getByTestId('sheet-close').click()

  await page.getByTestId('tab-overview').click()
  await expect(page.getByTestId('kpi-net')).toHaveAttribute('data-amount', '750')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await saved(page)
  expect(await violations()).toEqual([])

  await page.goto('/')
  await signIn(page)
  await expect(page.getByTestId('kpi-net')).toHaveAttribute('data-amount', '750', { timeout: 60_000 })
})

test('opens a vault made in the full version, page by page, and returns to it after a lock', async ({ page }) => {
  await createVault(page, '/')
  await page.goto('/m/#/app/transactions')
  await signIn(page)
  await expect(page.getByTestId('add-transaction')).toBeVisible({ timeout: 60_000 })
  if (!KEYS_BUILD) await expect(page.getByTestId('upgrade-offer')).toHaveCount(0)

  await page.getByTestId('tab-more').click()
  await page.getByTestId('nav-account').click()
  await expect(page.getByTestId('idle-minutes')).toBeVisible()
  await page.getByTestId('back').click()
  await page.getByTestId('nav-rates').click()
  await expect(page.getByTestId('fx-panel')).toBeVisible()
  await page.getByTestId('lock-button').click()
  await expect(page).toHaveURL(/#\/login$/)
  await signIn(page)
  await expect(page.getByTestId('kpi-net')).toBeVisible({ timeout: 60_000 })
})

test('keeps a card in a safe, and shows its number only after the password', async ({ page }) => {
  const violations = await watchViolations(page)
  await createVault(page, '/m/')
  await page.getByTestId('tab-safes').click()
  await page.getByTestId('safes-setup-password').fill(ADMIN.password)
  await page.getByTestId('safes-setup-submit').click()
  const code = (await page.getByTestId('recovery-code').textContent({ timeout: 60_000 }))!
  await page.getByTestId('recovery-confirm').fill('0000')
  await page.getByTestId('recovery-done').click()
  await expect(page.getByTestId('form-error')).toBeVisible()
  await page.getByTestId('recovery-confirm').fill(code.replace(/[^0-9A-Z]/gi, '').slice(-4))
  await page.getByTestId('recovery-done').click()

  await page.getByTestId('safe-card').first().click()
  await page.getByTestId('add-card').click()
  await page.getByTestId('item-title').fill('Family Visa')
  await page.getByTestId('card-number').fill(CARD_NUMBER)
  await expect(page.getByTestId('card-brand')).toHaveValue('VISA')
  await page.getByTestId('card-exp-month').selectOption('8')
  await page.getByTestId('card-exp-year').selectOption(String(new Date().getFullYear() + 3))
  await page.getByTestId('item-submit').click()
  await expect(page.getByTestId('item-form')).toHaveCount(0)
  await saved(page)

  // A lock and a new sign-in to the safes, long enough after which a number asks for the password.
  await page.getByTestId('back').click()
  await page.getByTestId('safes-lock').click()
  await page.getByTestId('safes-unlock-password').fill('not the password 1')
  await page.getByTestId('safes-unlock-submit').click()
  await expect(page.getByTestId('form-error')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('safes-unlock-password').fill(ADMIN.password)
  await page.getByTestId('safes-unlock-submit').click()
  await expect(page.getByTestId('safe-card').first()).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('safe-card').first().click()
  await page.getByTestId('safe-item').click()
  await expect(page.getByTestId('card-number-value')).toHaveText('•••• •••• •••• 1111')
  expect(await page.content()).not.toContain(CARD_NUMBER)

  await page.clock.install({ time: Date.now() + 3 * 60_000 })
  await page.getByTestId('card-number-value-reveal').click()
  await page.getByTestId('reauth-password').fill(ADMIN.password)
  await page.getByTestId('reauth-submit').click()
  await expect(page.getByTestId('card-number-value')).toHaveText('4111 1111 1111 1111', { timeout: 30_000 })
  await page.clock.fastForward(61_000)
  await expect(page.getByTestId('card-number-value')).toHaveText('•••• •••• •••• 1111')

  await page.getByTestId('item-trash').click()
  await expect(page.getByTestId('safe-item')).toHaveCount(0)
  await page.getByTestId('back').click()
  await page.getByTestId('safes-trash-link').click()
  await page.getByTestId('trash-restore-item').click()
  await expect(page.getByTestId('trash-item')).toHaveCount(0)
  expect(await violations()).toEqual([])
})

test('backs a vault up and restores it on another phone', async ({ page, browser }, testInfo) => {
  await createVault(page, '/m/')
  await addRecord(page, 'INCOME', '777', 'Bonus')
  await page.getByTestId('tab-more').click()
  await page.getByTestId('nav-backup').click()
  const download = page.waitForEvent('download')
  await page.getByTestId('export-backup').click()
  const file = testInfo.outputPath('backup.moliya')
  await (await download).saveAs(file)
  await expect(page.getByTestId('last-backup')).not.toHaveText('Never')

  const other = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const phone = await other.newPage()
  await phone.goto('/m/')
  await phone.getByTestId('import-file').setInputFiles(file)
  await phone.getByTestId('confirm-import').click()
  await signIn(phone)
  if (KEYS_BUILD) await phone.getByTestId('trust-confirm').click({ timeout: 60_000 })
  await expect(phone.getByTestId('kpi-net')).toBeVisible({ timeout: 60_000 })
  await phone.getByTestId('tab-ledger').click()
  await expect(phone.getByTestId('tx-row').filter({ hasText: 'Bonus' })).toBeVisible()
  await other.close()
})

test('restores a backup of version 1.0.0 and keeps it as it is until its admin upgrades the keys', async ({ page }) => {
  const admin = { email: 'admin@golden.test', password: 'golden-admin-v1' }
  await page.goto('/m/')
  await page.getByTestId('import-file').setInputFiles(resolve(dirname(fileURLToPath(import.meta.url)), '../fixtures/backups/v1/household-usd.moliya'))
  await page.getByTestId('confirm-import').click()
  await signIn(page, admin)
  await expect(page.getByTestId('kpi-net')).toBeVisible({ timeout: 60_000 })
  if (KEYS_BUILD) {
    await page.getByTestId('upgrade-password').fill(admin.password)
    await page.getByTestId('upgrade-confirm').click()
    await page.getByTestId('fingerprint-done').click({ timeout: 60_000 })
    await saved(page)
    await page.reload()
    await signIn(page, admin)
    await expect(page.getByTestId('kpi-net')).toBeVisible({ timeout: 60_000 })
  }
  await expect(page.getByTestId('upgrade-offer')).toHaveCount(0)
})
