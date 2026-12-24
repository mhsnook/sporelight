import { expect, test, type Page } from '@playwright/test'
import { NEWS_READER_ID } from '../../shared/schema.ts'
import { query } from './db.ts'
import { TODAY, insert, partyWrite, signInAsEditor } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

// The page is open at a section: its heading is on screen, and the address names it.
async function expectSection(page: Page, id: string, heading: string) {
  await expect(page).toHaveURL(new RegExp(`/about(\\?[^#]*)?#${id}$`))
  await expect(page.getByRole('heading', { level: 2, name: heading, exact: true })).toBeInViewport()
}

test('the footer opens the About page from any page, and every link on it leads somewhere', async ({ page }) => {
  for (const from of ['/', '/questions', '/news', '/q/free-ferry']) {
    await page.goto(from)
    await page.getByRole('contentinfo').getByRole('link', { name: 'About and method' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'About and method' })).toBeVisible()
  }

  const main = page.getByRole('main')
  const hrefs = await main.getByRole('link').evaluateAll((links) => [...new Set(links.map((a) => a.getAttribute('href')!))])
  const anchors = hrefs.filter((href) => href.includes('#'))
  expect(anchors.length).toBeGreaterThan(0)
  for (const href of anchors) await expect(main.locator(`section[id="${href.split('#')[1]}"]`)).toHaveCount(1)
  for (const href of hrefs.filter((h) => !h.includes('#'))) {
    await page.goto(href)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  }
})

test('a section opens from the contents, from the footer, and from its address', async ({ page }) => {
  await page.goto('/about')
  await expect(page).toHaveTitle('About · Sporelight')
  await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'How the seat charts are drawn' }).click()
  await expectSection(page, 'charts', 'How the seat charts are drawn')

  // Again, from the top: the address does not change, and the page still moves.
  await page.getByRole('heading', { level: 1 }).scrollIntoViewIfNeeded()
  await expect(page.getByRole('heading', { level: 2, name: 'How the seat charts are drawn' })).not.toBeInViewport()
  await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'How the seat charts are drawn' }).click()
  await expectSection(page, 'charts', 'How the seat charts are drawn')

  await page.goto('/questions')
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click()
  await expectSection(page, 'privacy', 'Privacy')

  await page.goto('/about#footing')
  await expectSection(page, 'footing', 'What the footing tags mean')
})

test('the list of sections stays beside the text and marks the one being read, down to the last', async ({ page }) => {
  await page.goto('/about')
  const contents = page.getByRole('navigation', { name: 'On this page' })
  const current = contents.locator('[aria-current]')
  await expect(current).toHaveText('What this site is')

  // Scrolling, not following a link.
  await page.locator('#footing').evaluate((section) => section.scrollIntoView())
  await expect(current).toHaveText('What the footing tags mean')
  await expect(contents).toBeInViewport({ ratio: 1 })

  await contents.getByRole('link', { name: 'Programs that read or send evidence' }).click()
  await expect(current).toHaveText('Programs that read or send evidence')
  await expect(page).toHaveURL(/#agents$/)

  // The end of the page, in a window tall enough to show the last sections together.
  await page.setViewportSize({ width: 1280, height: 1800 })
  await page.getByRole('contentinfo').scrollIntoViewIfNeeded()
  await page.locator('html').evaluate((html) => html.scrollTo(0, html.scrollHeight))
  await expect(current).toHaveText('Privacy')
  await contents.getByRole('link', { name: 'Programs that read or send evidence' }).click()
  await expect(current).toHaveText('Programs that read or send evidence')
})

test('the page fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/about')
  await expect(page.getByRole('heading', { level: 1, name: 'About and method' })).toBeVisible()
  expect(await page.locator('html').evaluate((html) => html.scrollWidth <= html.clientWidth)).toBe(true)
})

test.describe('the tags the page explains', () => {
  let cleanup = async () => {}
  test.afterEach(() => cleanup())

  test('the footing tag, the unchecked tag, the list of reviews and a waiting report each link to their section', async ({ page, request }) => {
    const stamp = Date.now()
    const at = TODAY.toISOString()
    const id = (kind: string) => `about-${kind}-${stamp}`
    const words = `Words for the About page (${stamp})`
    const write = await partyWrite(request, [
      insert('sources', [{ id: id('src'), url: `https://example.com/about-${stamp}`, title: `About source ${stamp}`, publisher: null, published_on: null, published_on_from: null, kind: 'article', archive_url: null, stored_copy: null, created_at: at }]),
      insert('acts', [{ id: id('act'), decider_id: 'demo-suvi-castellanos', kind: 'says', occurred_on: '2026-11-18', body: words, primary_source_id: null, withdrawn_on: null, created_at: at }]),
      insert('reports', [{ id: id('rep'), source_id: id('src'), act_id: id('act'), excerpt: null, passage: null, created_at: at }]),
      insert('proposals', [{ id: id('prop'), source_id: id('src'), origin: 'model', submitted_by: NEWS_READER_ID, status: 'pending', unread: null, created_at: at, reviewed_at: null, reviewed_by: null }]),
      insert('proposal_items', [{ id: id('item'), proposal_id: id('prop'), sort: 0, decider_id: 'demo-suvi-castellanos', question_id: 'free-ferry', act_id: id('act'), excerpt: null }]),
    ])
    expect(write.ok(), await write.text()).toBe(true)
    query(
      `INSERT INTO reviews (id, reviewer_id, act_id, question_id, alignment, weight, based_on, created_at, updated_at) VALUES ('${id('rev')}', '${NEWS_READER_ID}', '${id('act')}', 'free-ferry', 'aligned', 'clear', NULL, '${at}', '${at}')`,
    )
    cleanup = async () => {
      query(`DELETE FROM reviews WHERE act_id = '${id('act')}'`)
      const remove = (channel: string, row: string) => ({ channel, ops: [{ type: 'delete' as const, value: { id: row } }] })
      const removed = await partyWrite(request, [remove('proposal_items', id('item')), remove('proposals', id('prop')), remove('reports', id('rep')), remove('acts', id('act')), remove('sources', id('src'))])
      expect(removed.ok(), await removed.text()).toBe(true)
    }

    const record = '/q/free-ferry/suvi-castellanos'
    await page.goto(record)
    await page.locator('a[href*="/about#footing"]').click()
    await expectSection(page, 'footing', 'What the footing tags mean')

    const entry = page.getByRole('listitem').filter({ hasText: words })
    await page.goto(record)
    await entry.getByRole('link', { name: 'Not checked by an editor' }).click()
    await expectSection(page, 'reviews', 'Who reviews the record')

    await page.goto(record)
    await entry.getByTestId('reviewed-by').locator('summary').click()
    await entry.getByRole('link', { name: 'How reviews count' }).click()
    await expectSection(page, 'reviews', 'Who reviews the record')

    await page.goto(`/news?proposal=${id('prop')}`)
    await page.getByRole('link', { name: 'What a waiting report is' }).click()
    await expectSection(page, 'waiting', 'Reports waiting for review')

    // An editor's unpublished work in the queue would be lost if the page went elsewhere.
    await signInAsEditor(page)
    await page.goto('/news/review?question=free-ferry')
    const card = page.getByRole('article', { name: `About source ${stamp}` })
    await card.getByRole('button', { name: /^Already on the record/ }).click()
    const link = card.getByRole('link', { name: 'How reviews count' }).first()
    await card.getByTestId('reviewed-by').first().locator('summary').click()
    const [tab] = await Promise.all([page.context().waitForEvent('page'), link.click()])
    await expectSection(tab, 'reviews', 'Who reviews the record')
    await expect(page).toHaveURL(/\/news\/review/)
  })
})
