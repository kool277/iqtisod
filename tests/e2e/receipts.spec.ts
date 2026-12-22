import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { watchViolations } from '../support/csp'
import { finishSetup } from '../support/keys'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const MIB = 1024 * 1024

async function openForm(page: Page) {
  await page.getByTestId('nav-transactions').click()
  await page.getByTestId('add-transaction').click()
}

test('receipts of any type up to 10 MB are saved and downloaded, and an admin can narrow types and size', async ({ page }) => {
  const violations = await watchViolations(page)
  await page.goto('/')
  await page.getByTestId('setup-name').fill('Home')
  await page.getByTestId('setup-email').fill('admin@example.com')
  await page.getByTestId('setup-password').fill('Correct horse lantern 7')
  await page.getByTestId('setup-confirm').fill('Correct horse lantern 7')
  await page.getByTestId('setup-submit').click()
  await finishSetup(page)

  await openForm(page)
  const file = page.getByTestId('tx-receipt')
  await file.setInputFiles({ name: 'too-large.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(10 * MIB + 1) })
  await expect(page.getByTestId('form-error')).toBeVisible()
  await expect(page.getByTestId('tx-receipt-name')).toHaveCount(0)

  const pdf = Buffer.alloc(10 * MIB, 0x25)
  await file.setInputFiles({ name: 'Чек №5.pdf', mimeType: 'application/pdf', buffer: pdf })
  await expect(page.getByTestId('tx-receipt-name')).toHaveText('Чек №5.pdf · 10.0 MB')
  await expect(page.getByTestId('form-error')).toHaveCount(0)
  await expect(page.getByTestId('tx-receipt-view'), 'only images are shown in the page').toHaveCount(0)
  await page.getByTestId('tx-amount').fill('12')
  await page.getByTestId('tx-save').click()

  const row = page.locator('[data-testid="tx-row"][data-amount="12"]')
  await row.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByTestId('tx-receipt-name')).toHaveText('Чек №5.pdf · 10.0 MB')
  const download = page.waitForEvent('download')
  await page.getByTestId('tx-receipt-download').click()
  expect((await download).suggestedFilename()).toBe('Чек №5.pdf')
  expect(pdf.equals(await readFile(await (await download).path()))).toBe(true)

  await file.setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG })
  await page.getByTestId('tx-receipt-view').click()
  await expect(page.getByTestId('receipt-preview').locator('img')).toHaveJSProperty('naturalWidth', 1)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('receipt-preview')).toHaveCount(0)
  await page.getByTestId('tx-save').click()

  await page.getByTestId('nav-settings').click()
  await expect(page.getByTestId('receipt-max-mb')).toHaveValue('10')
  await expect(page.getByTestId('receipt-types-all')).toBeChecked()
  await page.getByTestId('receipt-max-mb').fill('1')
  await page.getByTestId('receipt-types-only').check()
  await page.getByTestId('receipt-types-list').fill('PDF, .jpeg')
  await page.getByTestId('receipt-settings-save').click()
  await expect(page.getByRole('status').filter({ hasText: 'Settings saved.' })).toBeVisible()
  await expect(page.getByTestId('receipt-types-list')).toHaveValue('pdf, jpg')

  await openForm(page)
  await expect(file).toHaveAttribute('accept', '.pdf,.jpg,.jpeg')
  await file.setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG })
  await expect(page.getByTestId('form-error')).toHaveText('This vault does not allow this type of file as a receipt.')
  await file.setInputFiles({ name: 'big.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(MIB + 1) })
  await expect(page.getByTestId('form-error')).toHaveText('This file is larger than the vault allows. Choose a smaller one.')
  await file.setInputFiles({ name: 'small.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(2048) })
  await expect(page.getByTestId('tx-receipt-name')).toHaveText('small.pdf · 2 KB')
  expect(await violations()).toEqual([])
})
