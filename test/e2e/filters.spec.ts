import { expect, test, type Locator, type Page } from '@playwright/test'
import { TODAY, signInAsEditor } from './fixtures.ts'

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

// Puts the cursor after the first letter of what is in the box, then types there.
async function typeInTheMiddle(box: Locator, text: string) {
  await box.press('Home')
  await box.press('ArrowRight')
  await box.pressSequentially(text)
}

test('typing in the middle of a search keeps the letters in order, and the address holds the text', async ({ page }) => {
  await page.goto('/q/free-ferry?q=sto')
  const search = page.getByRole('searchbox', { name: 'Search' })
  await expect(search).toHaveValue('sto')
  await typeInTheMiddle(search, 'abc')
  await expect(search).toHaveValue('sabcto')
  await expect(page).toHaveURL(/q=sabcto/)
  await search.press('Backspace')
  await search.press('Backspace')
  await search.press('Backspace')
  await search.press('a')
  await search.press('Delete')
  await search.press('t')
  await expect(search).toHaveValue('sato')
  await expect(page.getByText(/^1 of \d+$/)).toBeVisible()

  // The box follows the address while the page stays open.
  await page.getByRole('navigation', { name: 'Related questions' }).getByRole('link', { name: 'Ordinance 26-114' }).click()
  await expect(page).toHaveURL(/free-ferry-ord-26-114/)
  await expect(search).toHaveValue('')
  await page.goBack()
  await expect(search).toHaveValue('sato')
  await expect(page.getByText(/^1 of \d+$/)).toBeVisible()
  await page.goForward()
  await expect(search).toHaveValue('')
})

test('typing in the middle of the seat search on a body’s editor page keeps the letters in order', async ({ page }) => {
  await signInAsEditor(page)
  await page.goto('/editors/bodies/us-congress?q=sto')
  const search = page.getByRole('searchbox', { name: 'Find a seat' })
  await expect(search).toHaveValue('sto')
  await typeInTheMiddle(search, 'abc')
  await expect(search).toHaveValue('sabcto')
  await expect(page).toHaveURL(/q=sabcto/)
})

// From the end of the last list on a question's page to the footer.
async function gapAboveFooter(page: Page) {
  const list = (await page.getByRole('main').locator('section').last().boundingBox())!
  const footer = (await page.getByRole('contentinfo').boundingBox())!
  return footer.y - (list.y + list.height)
}

test('a question page ends where its lists do, before and after a search', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/q/berth-fee')
  const search = page.getByRole('searchbox', { name: 'Search' })
  await expect(search).toBeVisible()
  expect(await gapAboveFooter(page)).toBeLessThan(100)

  await page.locator('html').evaluate((html) => html.scrollTo({ top: html.scrollHeight, behavior: 'instant' }))
  const from = await settledScroll(page)
  expect(from).toBeGreaterThan(200)
  await search.fill('nobody by this name')
  await expect(page.getByText('Nobody matches those filters.')).toBeVisible()
  expect(await settledScroll(page)).toBe(from)
  await search.fill('')
  await expect(page.getByText('Nobody matches those filters.')).toBeHidden()
  expect(await settledScroll(page)).toBe(from)
  expect(await gapAboveFooter(page)).toBeLessThan(100)
})

test('a reader further down than the whole list reaches keeps their place, and scrolling up closes the space below it', async ({ page }) => {
  // Taller than what is under the search box until a search lists everyone.
  await page.setViewportSize({ width: 1440, height: 1600 })
  await page.goto('/q/medicare-for-all?q=a')
  const search = page.getByRole('searchbox', { name: 'Search' })
  await search.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
  const from = await settledScroll(page)
  await search.fill('')
  await expect(page.getByRole('button', { name: /^Show all \d+$/ }).first()).toBeVisible()
  expect(await settledScroll(page)).toBe(from)
  expect(await gapAboveFooter(page)).toBeGreaterThan(100)

  await page.locator('html').evaluate((html) => html.scrollTo({ top: 0, behavior: 'instant' }))
  await settledScroll(page)
  expect(await gapAboveFooter(page)).toBeLessThan(100)
})

test('going back to a searched question page returns the reader to where they were', async ({ page }) => {
  await page.goto('/q/medicare-for-all')
  const search = page.getByRole('searchbox', { name: 'Search' })
  await search.fill('balint')
  await expect(page.getByText(/^1 of \d+$/)).toBeVisible()
  await search.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
  const from = await settledScroll(page)
  expect(from).toBeGreaterThan(200)

  await page.getByRole('main').getByRole('link', { name: /Becca Balint/ }).click()
  await expect(page).toHaveURL(/becca-balint/)
  await page.goBack()
  await expect(search).toHaveValue('balint')
  expect(await settledScroll(page)).toBe(from)
})

test('a window made taller still keeps the reader’s place when a search shortens the page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 })
  await page.goto('/q/medicare-for-all')
  const search = page.getByRole('searchbox', { name: 'Search' })
  await search.evaluate((el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }))
  await settledScroll(page)
  await page.setViewportSize({ width: 1440, height: 1000 })
  const from = await settledScroll(page)
  await search.fill('nobody by this name')
  await expect(page.getByText('Nobody matches those filters.')).toBeVisible()
  expect(await settledScroll(page)).toBe(from)
})

test('turning a phone on its side near the end of a list leaves no space under it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/q/medicare-for-all?standing=aligned')
  await expect(page.getByRole('searchbox', { name: 'Search' })).toBeVisible()
  await page.locator('html').evaluate((html) => html.scrollTo({ top: html.scrollHeight, behavior: 'instant' }))
  await settledScroll(page)
  await page.setViewportSize({ width: 844, height: 390 })
  await settledScroll(page)
  expect(await gapAboveFooter(page)).toBeLessThan(100)
})
