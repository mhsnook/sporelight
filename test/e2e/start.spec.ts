import { expect, test, type Page } from '@playwright/test'
import { query } from './db.ts'
import { TODAY, editorPage, openAccountMenu, signInWithCode } from './fixtures.ts'

const stage = (page: Page, name: string) => page.getByRole('main').getByRole('region', { name, exact: true })
const tile = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name })

test('on a site with data, /start shows what is on file for the chosen question, and leaves the demo body out', async ({ browser }) => {
  const page = await editorPage(browser)
  await page.clock.setFixedTime(TODAY)
  await page.goto('/start')
  // No search has run on the seeded site, so that is the first stage to do. It is shown alone.
  await expect(stage(page, 'News reader')).toBeVisible()
  await expect(tile(page, 'News reader')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('main').getByRole('region')).toHaveCount(1)
  await tile(page, 'Question desk').click()
  await expect(page).toHaveURL(/\/start\?stage=question$/)
  await expect(page.getByRole('main').getByRole('region')).toHaveCount(1)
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
  await expect(page).toHaveURL(new RegExp(`[?&]question=${empty.slug}(&|$)`))
  await tile(page, 'Roster desk').click()
  await expect(stage(page, 'Roster desk')).toContainText(`0 of ${empty.seats} voting seats in ${empty.body}`)
  await page.reload()
  await expect(stage(page, 'Roster desk')).toContainText(`in ${empty.body}`)
  await stage(page, 'Roster desk').getByRole('link', { name: 'Seats and their holders' }).click()
  await page.getByRole('main').getByRole('link', { name: 'Back to getting started' }).click()
  // Without a stage in the address it is the first to do again, for the question still chosen.
  await expect(stage(page, 'Roster desk')).toContainText(`in ${empty.body}`)

  await page.getByRole('link', { name: 'Every stage in a list' }).click()
  await expect(page.getByRole('list', { name: 'Every stage' }).getByRole('heading', { level: 2 })).toHaveCount(6)
  await expect(page.getByRole('main').getByRole('region')).toHaveCount(0)
  await page.context().close()
})

test('/start is about today, whatever day the address asks to view', async ({ browser }) => {
  const page = await editorPage(browser)
  await page.goto('/start?as=1900-01-01&stage=roster')
  await expect(page.getByRole('heading', { level: 1, name: 'Getting started' })).toBeVisible()
  await expect(page.getByText(/^Viewing /)).toHaveCount(0)
  await expect(stage(page, 'Roster desk')).not.toContainText('0 of')
  await page.context().close()
})

test('an editor finds /start in their account menu, by keyboard too', async ({ browser }) => {
  const page = await editorPage(browser)
  await page.goto('/questions')
  const account = page.getByRole('banner').getByRole('button', { name: /^Account/ })
  await account.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Your profile' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(account).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Your profile' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Getting started' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Getting started' })).toBeVisible()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.context().close()
})

test('the header has the same links in the same places for everyone signed in, with Reviews only for them, and one row of links at every width', async ({ page, browser }) => {
  const editor = await editorPage(browser)
  const member = await (await browser.newContext()).newPage()
  await member.goto('/start')
  await member.getByRole('main').getByRole('button', { name: 'Sign in' }).click()
  await signInWithCode(member, `long-name-${Date.now()}@example.org`, { name: 'Longname '.repeat(7).slice(0, 60) })
  const everyone = ['Questions', 'News', 'About']
  const places = async (on: Page, names: string[]) => {
    const links = on.getByRole('navigation', { name: 'Site' }).getByRole('link')
    await expect(links).toHaveText(names)
    const boxes = await Promise.all((await links.all()).map((link) => link.boundingBox()))
    expect(new Set(boxes.map((box) => box!.y)).size).toBe(1)
    return boxes
  }
  for (const width of [1280, 768, 640, 390, 320]) {
    for (const on of [page, editor, member]) {
      await on.setViewportSize({ width, height: 800 })
      await on.goto('/questions')
    }
    await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in' })).toBeVisible()
    await expect(editor.getByRole('banner').getByRole('button', { name: /^Account/ })).toBeVisible()
    await expect(member.getByRole('banner').getByRole('button', { name: /Longname/ })).toBeVisible()
    await places(page, everyone)
    expect(await places(editor, ['Reviews', ...everyone])).toEqual(await places(member, ['Reviews', ...everyone]))
    for (const on of [page, member]) expect(await on.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    const heights = await Promise.all([page, member].map((on) => on.getByRole('banner').evaluate((el) => el.clientHeight)))
    expect(heights[1]).toBe(heights[0])
  }

  // The links are where they will be before the session has been read.
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await editor.route('**/api/auth/get-session*', async (route) => {
    await held
    await route.continue()
  })
  await editor.reload()
  const news = editor.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'News' })
  const reviews = editor.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Reviews' })
  await expect(news).toBeVisible()
  await expect(reviews).toHaveCount(0)
  const before = await news.boundingBox()
  answer()
  await expect(reviews).toBeVisible()
  expect(await news.boundingBox()).toEqual(before)
  await editor.context().close()
  await member.context().close()
})

test('when the news reader cannot be asked, its stage says so and the others still show', async ({ browser }) => {
  const page = await editorPage(browser)
  await page.route('**/api/editor/news-*', (route) => route.fulfill({ status: 500, body: '' }))
  await page.goto('/start?stage=news')
  await expect(stage(page, 'News reader')).toContainText('could not be checked')
  await expect(stage(page, 'News reader').getByText('Not known')).toBeVisible()
  await expect(tile(page, 'Question desk')).toContainText('Done')
  await page.context().close()
})

test('the stages show before the news reader has answered, and a second visit starts from its last answer', async ({ browser }) => {
  const page = await editorPage(browser)
  let answer = () => {}
  let held = Promise.resolve()
  const hold = () => (held = new Promise((resolve) => (answer = resolve)))
  // The run a finished search leaves behind.
  const finished = { id: 'run', started_at: '2026-11-19T12:00:00Z', started_by: 'editor', outcome: 'searched', finished_at: '2026-11-19T12:01:00Z', detail: JSON.stringify({ questions: [{ question: 'q', hits: 0, read: 0, queued: 0, failed: 0 }], deferred: 0 }), past: null }
  let runs: object[] = []
  await page.route('**/api/editor/news-runs', async (route) => {
    await held
    await route.fulfill({ json: { runs } })
  })
  await page.route('**/api/editor/news-reader', async (route) => {
    await held
    const res = await route.fetch()
    await route.fulfill({ json: { ...((await res.json()) as object), has_searched: runs.length > 0 } })
  })

  hold()
  await page.goto('/start')
  await expect(tile(page, 'Question desk')).toContainText('Done')
  await expect(tile(page, 'News reader')).toContainText('Checking…')
  await expect(page.getByText('Syncing the record…')).toHaveCount(0)
  // It may be the first stage to do, so it is the one shown, with what is known of it.
  await expect(stage(page, 'News reader')).toContainText('It searches the news for the questions')
  await expect(stage(page, 'News reader')).toContainText('taking longer than usual', { timeout: 10_000 })
  await tile(page, 'Roster desk').click()
  await expect(stage(page, 'Roster desk')).toContainText('voting seats in')
  answer()
  await expect(tile(page, 'News reader')).toContainText('To do')

  await page.getByRole('banner').getByRole('link', { name: 'Questions' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Questions' })).toBeVisible()
  hold()
  runs = [finished]
  await (await openAccountMenu(page)).getByRole('menuitem', { name: 'Getting started' }).click()
  await expect(stage(page, 'News reader')).toContainText('No search has run yet')
  await expect(tile(page, 'News reader')).toContainText('To do')
  answer()
  // The stage turns out to be done, so the page moves on from it.
  await expect(tile(page, 'News reader')).toContainText('Done')
  await expect(stage(page, 'News reader')).toHaveCount(0)
  // The settings can still be on their way, read again for the finished run.
  await page.unrouteAll({ behavior: 'ignoreErrors' })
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
  await expect((await openAccountMenu(page)).getByRole('menuitem', { name: 'Getting started' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await main.getByRole('link', { name: 'Review what came in' }).click()
  await expect(page.getByRole('heading', { name: 'Review queue' })).toBeVisible()
})

test('a question that could not be marked as in the news is said to be unmarked', async ({ browser }) => {
  const page = await editorPage(browser)
  await page.goto('/start?question=ka-commons&stage=news')
  await page.route('**/parties/**', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, body: '' }) : route.continue()))
  await stage(page, 'News reader').getByRole('button', { name: 'Mark it as in the news' }).click()
  await expect(page.getByRole('alert')).toContainText('was not marked as in the news')
  await expect(stage(page, 'News reader').getByRole('button', { name: 'Mark it as in the news' })).toBeVisible()
  await page.context().close()
})
