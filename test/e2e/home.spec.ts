import { expect, test } from '@playwright/test'
import { query } from './db.ts'
import { TODAY, insert, partyWrite } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

test('the home page’s open questions leave out a closed one and an archived one', async ({ page, request }) => {
  const [model] = query<Record<string, unknown>>(`SELECT * FROM questions WHERE slug = 'medicare-for-all'`)
  const stamp = Date.now()
  // In the news and sorted ahead of every other question, so the two shown would be among these.
  const made = (name: string, over: Record<string, unknown>) => ({ ...model, is_hot: true, against_parent: false, id: `${name}-${stamp}`, slug: `${name}-${stamp}`, title: `${name} ${stamp}`, short_title: `${name} ${stamp}`, ...over })
  const rows = [
    made('archived', { sort: -3, archived_at: '2026-11-01T00:00:00.000Z' }),
    made('closed', { sort: -2, status: 'resolved', closed_on: '2026-11-01' }),
    made('open', { sort: -1 }),
  ]
  const sent = await partyWrite(request, [insert('questions', rows)])
  expect(sent.ok(), await sent.text()).toBe(true)
  try {
    await page.goto('/')
    const cards = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Open questions' }) })
    await expect(cards.getByRole('listitem').first()).toContainText(`open ${stamp}`)
    await expect(cards.getByRole('listitem')).toHaveCount(2)
    await expect(cards).not.toContainText(`closed ${stamp}`)
    await expect(cards).not.toContainText(`archived ${stamp}`)

    // The count is of what the page behind it lists, a closed question included.
    const [{ listed }] = query<{ listed: number }>(`SELECT count(*) AS listed FROM questions WHERE parent_id IS NULL AND archived_at IS NULL`)
    await cards.getByRole('link', { name: `Browse all ${listed}`, exact: true }).click()
    await expect(page.getByText(`closed ${stamp}`)).toBeVisible()
    await expect(page.getByText(`archived ${stamp}`)).toHaveCount(0)
  } finally {
    await partyWrite(request, [{ channel: 'questions', ops: rows.map((value) => ({ type: 'delete', value })) }])
  }
})

test('the home page draws an editor’s answers with the review card’s sliders, which cannot be moved there', async ({ page }) => {
  await page.goto('/')
  const drawing = page.getByRole('img', { name: 'Example answers. Which way does it point? Supports. How much does it count? Clear.' })
  await expect(drawing).toBeVisible()
  await expect(drawing.locator('input[type=range]')).toHaveCount(2)
  await drawing.getByText('Opposes').click({ force: true })
  const direction = drawing.locator('input[type=range]').first()
  await expect(direction).toHaveAttribute('aria-valuetext', 'Supports')
  await direction.focus()
  await expect(direction).not.toBeFocused()
})
