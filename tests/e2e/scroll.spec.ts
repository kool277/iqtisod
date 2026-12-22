import { expect, test } from '@playwright/test'
import { finishSetup } from '../support/keys'

const PASSWORD = 'Correct horse lantern 7'

test('a page opens at its top, and a help section still opens at the section', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('setup-name').fill('Home')
  await page.getByTestId('setup-email').fill('admin@example.com')
  await page.getByTestId('setup-password').fill(PASSWORD)
  await page.getByTestId('setup-confirm').fill(PASSWORD)
  await page.getByTestId('setup-submit').click()
  await finishSetup(page)

  const scrollY = () => page.evaluate(() => Math.round(window.scrollY))
  await page.getByTestId('nav-settings').click()
  await expect(page.getByTestId('receipt-max-mb')).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 500))
  expect(await scrollY()).toBe(500)
  await page.getByTestId('nav-dashboard').click()
  await expect(page.getByTestId('kpi-net')).toBeVisible()
  expect(await scrollY()).toBe(0)

  await page.getByTestId('nav-help').click()
  await page.locator('[data-testid="help-toc-link"][data-section="settings"]').click()
  await expect.poll(scrollY).toBeGreaterThan(500)
  await expect(page.locator('#help-settings')).toBeInViewport()

  await page.getByTestId('nav-settings').click()
  await expect(page.getByTestId('receipt-max-mb')).toBeVisible()
  expect(await scrollY()).toBe(0)
  await page.getByTestId('header-help').click()
  await expect(page.locator('#help-settings')).toBeInViewport()
})
