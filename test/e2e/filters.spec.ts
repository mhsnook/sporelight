import { expect, test, type Page } from '@playwright/test'
import { TODAY } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

const scrollTop = (page: Page) => page.locator('html').evaluate((html) => html.scrollTop)

// Waits for the page to be still, then says how far down it is.
async function settledScroll(page: Page) {
  let last = -1
  await expect
    .poll(async () => {
      const before = last
      last = await scrollTop(page)
      return last === before
    }, { intervals: [200] })
    .toBe(true)
  return last
}

test('filtering and searching a question page leave the reader where they were', async ({ page }) => {
  await page.goto('/')
  await page.goto('/q/medicare-for-all')
  const search = page.getByRole('searchbox', { name: 'Search' })
  const filter = page.getByRole('button', { name: 'Needs more evidence' })
  await expect(filter).toHaveAttribute('aria-pressed', 'false')
  // The search box at the top of the window, so that a page cut short by a filter would show.
  await search.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
  const from = await settledScroll(page)
  expect(from).toBeGreaterThan(200)

  await filter.click()
  await expect(filter).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/thin=true/)
  expect(await settledScroll(page)).toBe(from)
  await filter.click()
  await expect(filter).toHaveAttribute('aria-pressed', 'false')
  expect(await settledScroll(page)).toBe(from)

  // No delay between keys, so navigations overlap.
  await search.pressSequentially('nobody by this name')
  await expect(page.getByText('Nobody matches those filters.')).toBeVisible()
  await expect(search).toHaveValue('nobody by this name')
  expect(await settledScroll(page)).toBe(from)

  // Typing and filtering replace the page's one history entry.
  await page.goBack()
  await expect(page).toHaveURL('/')
})

test('asking for all of a group takes the reader to where the list starts', async ({ page }) => {
  await page.goto('/q/medicare-for-all')
  const showAll = page.getByRole('button', { name: /^Show all \d+$/ }).last()
  await showAll.scrollIntoViewIfNeeded()
  await showAll.click()
  await expect(page).toHaveURL(/standing=/)
  await expect(showAll).toHaveCount(0)
  await expect(page.getByRole('searchbox', { name: 'Search' })).toBeInViewport()
})
