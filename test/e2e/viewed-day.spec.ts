import { expect, test } from '@playwright/test'
import { TODAY, signInAsEditor } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

test('an address with a day that does not exist shows the page as of today', async ({ page }) => {
  for (const day of ['2026-13-45', '2026-02-31']) {
    await page.goto(`/q/medicare-for-all?as=${day}`)
    await expect(page.getByRole('searchbox', { name: 'Search' })).toBeVisible()
    await expect(page.getByText(/^Viewing /)).toHaveCount(0)
  }
  await page.goto('/q/medicare-for-all?as=2027-01-03')
  await expect(page.getByText(/^Viewing Jan 3, 2027\./)).toBeVisible()
})

test('the review queue is worked through as of today, and the day being viewed is kept for the pages after it', async ({ page }) => {
  await signInAsEditor(page)
  await page.goto('/admin?as=2027-01-03')
  const viewing = page.getByText(/^Viewing Jan 3, 2027\./)
  await expect(viewing).toBeVisible()
  const editors = page.getByRole('navigation', { name: 'Editors' })
  await editors.getByRole('link', { name: 'Review' }).click()
  await expect(page.getByRole('heading', { name: 'Review queue' })).toBeVisible()
  await expect(viewing).toHaveCount(0)
  await page.getByRole('link', { name: /^Fare-free ferry/ }).click()
  await expect(page.getByRole('heading', { name: 'Review Fare-free ferry' })).toBeVisible()
  await expect(viewing).toHaveCount(0)

  await editors.getByRole('link', { name: 'Bodies' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Bodies' })).toBeVisible()
  await expect(viewing).toBeVisible()
})
