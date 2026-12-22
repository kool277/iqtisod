import { expect, test, type Locator, type Page } from '@playwright/test'
import { watchViolations } from '../support/csp'
import { finishSetup } from '../support/keys'

const PASSWORD = 'Correct horse lantern 7'

async function createVault(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('pocket-scene').first()).toBeVisible()
  await page.getByTestId('setup-name').fill('Home')
  await page.getByTestId('setup-email').fill('admin@example.com')
  await page.getByTestId('setup-password').fill(PASSWORD)
  await page.getByTestId('setup-confirm').fill(PASSWORD)
  await page.getByTestId('setup-submit').click()
  await finishSetup(page)
}

async function addCard(page: Page) {
  await page.getByTestId('nav-safes').click()
  await page.getByTestId('safes-setup-password').fill(PASSWORD)
  await page.getByTestId('recovery-no').check()
  await page.getByTestId('recovery-skip-confirm').check()
  await page.getByTestId('safes-setup-submit').click()
  await page.getByTestId('safe-card').first().click()
  await page.getByTestId('add-card').click()
  await page.getByTestId('item-title').fill('Visa Classic')
  await page.getByTestId('card-number').fill('4111 1111 1111 1111')
  await page.getByTestId('card-exp-month').selectOption('12')
  await page.getByTestId('card-exp-year').selectOption(String(new Date().getFullYear() + 3))
  await page.getByTestId('card-add-cvv').click()
  await page.getByTestId('card-cvv').fill('737')
  await page.getByTestId('item-submit').click()
}

const running = (page: Page) => page.evaluate(() => document.getAnimations().filter((animation) => animation instanceof CSSAnimation && animation.playState === 'running').length)
const transform = (target: Locator) => target.evaluate((node) => getComputedStyle(node).transform)

test('leans cards toward the mouse, levels them again, and turns the bank card over with its CVV', async ({ page }) => {
  const violations = await watchViolations(page)
  await createVault(page)

  const kpi = page.locator('article', { has: page.getByTestId('kpi-net') })
  // A transform left behind would become the containing block of fixed children.
  await expect.poll(() => transform(kpi)).toBe('none')
  const box = (await kpi.boundingBox())!
  await page.mouse.move(box.x + 12, box.y + 12)
  await expect.poll(() => transform(kpi)).toContain('matrix3d')
  await page.mouse.move(box.x + 12, box.y - 40)
  await expect.poll(() => transform(kpi)).toBe('none')

  await addCard(page)
  const card = page.getByTestId('bank-card')
  await expect(card).toContainText('1111')
  await expect(card).not.toHaveAttribute('data-flipped')
  await page.getByTestId('card-cvv-value-reveal').click()
  await expect(page.getByTestId('card-cvv-value')).toHaveText('737')
  await expect(card).toHaveAttribute('data-flipped')
  await page.getByTestId('card-number-value-reveal').click()
  await expect(card).not.toContainText('737')
  await expect(card).not.toContainText('4111')
  await page.getByTestId('card-cvv-value-reveal').click()
  await expect(card).not.toHaveAttribute('data-flipped')
  await card.click()
  await expect(card).toHaveAttribute('data-flipped')
  expect(await violations()).toEqual([])
})

test('keeps still for people who ask their system for less motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await createVault(page)
  expect(await running(page)).toBe(0)
  const kpi = page.locator('article', { has: page.getByTestId('kpi-net') })
  await kpi.hover()
  expect(await transform(kpi)).toBe('none')
  await expect(page.getByTestId('save-state')).toHaveText('Saved', { timeout: 30_000 })
  await page.getByTestId('lock-vault').click()
  await expect(page.getByTestId('login-email')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('pocket-scene').filter({ visible: true })).toHaveCount(1)
  expect(await running(page)).toBe(0)
})
