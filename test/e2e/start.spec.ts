import { expect, test, type Page } from '@playwright/test'
import { query } from './db.ts'
import { TODAY, editorPage, signInWithCode } from './fixtures.ts'

const stage = (page: Page, name: string) => page.getByRole('main').getByRole('region', { name, exact: true })
const headerLink = (page: Page) => page.getByRole('banner').getByRole('link', { name: 'Getting started' })

test('on a site with data, /start shows what is on file for the chosen question, and leaves the demo body out', async ({ browser }) => {
  const page = await editorPage(browser)
  await page.clock.setFixedTime(TODAY)
  await page.goto('/start')
  const desk = stage(page, 'Question desk')
  await expect(desk.getByText('Done')).toBeVisible()

  const choice = desk.getByLabel('The question these stages are about')
  const demo = query<{ short_title: string }>(`SELECT q.short_title FROM questions q JOIN bodies b ON b.id = q.body_id WHERE b.is_demo = 1 AND q.parent_id IS NULL`).map((q) => q.short_title)
  const offered = await choice.getByRole('option').allTextContents()
  expect(demo.length).toBeGreaterThan(0)
  expect(offered.filter((title) => demo.includes(title))).toEqual([])

  // The Karnataka seats are seeded with nobody in them.
  const [empty] = query<{ slug: string; body: string; seats: number }>(`SELECT q.slug, b.name AS body, (SELECT COUNT(*) FROM seats s WHERE s.body_id = b.id AND s.is_voting) AS seats FROM questions q JOIN bodies b ON b.id = q.body_id WHERE q.slug = 'ka-commons'`)
  await choice.selectOption(empty.slug)
  await expect(page).toHaveURL(new RegExp(`/start\\?question=${empty.slug}$`))
  await expect(stage(page, 'Roster desk')).toContainText(`0 of ${empty.seats} voting seats in ${empty.body}`)
  await page.reload()
  await expect(choice).toHaveValue(empty.slug)
  await stage(page, 'Roster desk').getByRole('link', { name: 'Seats and their holders' }).click()
  await page.getByRole('main').getByRole('link', { name: 'Back to getting started' }).click()
  await expect(choice).toHaveValue(empty.slug)
  await page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name: 'Partners' }).click()
  await expect(page).toHaveURL(new RegExp(`\\?question=${empty.slug}#partners$`))
  await page.context().close()
})

test('/start is about today, whatever day the address asks to view', async ({ browser }) => {
  const page = await editorPage(browser)
  await page.goto('/start?as=1900-01-01')
  await expect(page.getByRole('heading', { level: 1, name: 'Getting started' })).toBeVisible()
  await expect(page.getByText(/^Viewing /)).toHaveCount(0)
  await expect(stage(page, 'Roster desk')).not.toContainText('0 of')
  await page.context().close()
})

test('an editor hides the header’s link in this browser, still finds the page from their profile, and brings the link back', async ({ browser }) => {
  const page = await editorPage(browser)
  await page.goto('/questions')
  await headerLink(page).click()
  await page.getByRole('button', { name: 'Hide the link in the header' }).click()
  await expect(headerLink(page)).toHaveCount(0)
  await page.goto('/profile')
  await page.getByRole('main').getByRole('link', { name: 'Getting started' }).click()
  await expect(headerLink(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Show the link in the header' }).click()
  await expect(headerLink(page)).toBeVisible()
  await page.context().close()
})

test('when the news reader cannot be asked, its stage says so and the others still show', async ({ browser }) => {
  const page = await editorPage(browser)
  await page.route('**/api/editor/news-*', (route) => route.fulfill({ status: 500, body: '' }))
  await page.goto('/start')
  await expect(stage(page, 'News reader')).toContainText('could not be checked')
  await expect(stage(page, 'News reader').getByText('Not known')).toBeVisible()
  await expect(stage(page, 'Question desk').getByText('Done')).toBeVisible()
  await page.context().close()
})

test('someone signed out, and then a member, is told what an account is for and shown no stages', async ({ page }) => {
  await page.goto('/start')
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: 'What an account is for' })).toBeVisible()
  await main.getByRole('button', { name: 'Sign in' }).click()
  await signInWithCode(page, `start-member-${Date.now()}@example.org`)
  await expect(main).toContainText('You are signed in as a member')
  await expect(main.getByRole('button', { name: 'Sign in' })).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Stages' })).toHaveCount(0)
  await expect(headerLink(page)).toHaveCount(0)
  await main.getByRole('link', { name: 'Review what came in' }).click()
  await expect(page.getByRole('heading', { name: 'Review queue' })).toBeVisible()
})

test('a question that could not be marked as in the news is said to be unmarked', async ({ browser }) => {
  const page = await editorPage(browser)
  await page.goto('/start?question=ka-commons')
  await page.route('**/parties/**', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, body: '' }) : route.continue()))
  await stage(page, 'News reader').getByRole('button', { name: 'Mark it as in the news' }).click()
  await expect(page.getByRole('alert')).toContainText('was not marked as in the news')
  await expect(stage(page, 'News reader').getByRole('button', { name: 'Mark it as in the news' })).toBeVisible()
  await page.context().close()
})
