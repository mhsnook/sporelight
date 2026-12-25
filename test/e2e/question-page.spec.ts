import { expect, test, type Page } from '@playwright/test'
import { query } from './db.ts'
import { TODAY, editorId, insert, partyWrite } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

const main = '/q/free-ferry'
// Who the demo council's ask is put to, and the role they are asked in.
const askedOf = `SELECT d.name, q.role_label AS label FROM question_deciders q JOIN deciders d ON d.id = q.decider_id WHERE q.question_id = 'free-ferry-fiscal-note'`
const chart = (page: Page) => page.locator('figure').first()

test('a signed-out reader sees the steps and related questions as cards that say what each is, and opens one', async ({ page }) => {
  const [{ label }] = query<{ label: string }>(askedOf)
  await page.goto(main)
  const steps = page.getByRole('navigation', { name: 'Steps and related questions' })
  const card = (title: string) => steps.getByRole('link', { name: title })
  await expect(card('Whether to support Ordinance 26-114')).toContainText('Measure')
  await expect(card('Whether to support publishing the fiscal note before the vote')).toContainText(`Ask · ${label}`)
  await expect(card('Whether to support publishing the fiscal note before the vote')).toContainText('Resolved')
  await expect(card('Whether to support a ferry that is free for city card holders only')).toContainText('Smaller step')
  await expect(card('Whether to support keeping the cruise ship berth fee')).toContainText('Related question')

  await card('Whether to support a ferry that is free for city card holders only').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Whether to support a ferry that is free for city card holders only' })).toBeVisible()
  await expect(steps.getByRole('link', { name: 'Whether to support a fare-free harbor ferry' })).toContainText('Fuller proposal')
})

test('the seat of a key person is ringed, and the chart names them and says why', async ({ page }) => {
  const [chair] = query<{ name: string; label: string }>(askedOf)
  await page.goto(main)
  await expect(chart(page).locator('[data-ring]')).toHaveCount(1)
  await expect(chart(page)).toContainText(`The ringed seat is a key person: ${chair.name} (${chair.label}).`)
  await expect(page.locator('section').filter({ has: page.getByRole('heading', { name: 'Key people' }) }).getByRole('link', { name: new RegExp(chair.name) })).toBeVisible()
})

test('the question page lists its latest reports, newest first, with who each is about', async ({ page }) => {
  await page.goto(main)
  const latest = page.getByRole('region', { name: 'Latest', exact: true })
  await expect(latest.getByRole('listitem').first()).toBeVisible()
  const days = await latest.locator('ol > li').evaluateAll((items) => items.map((li) => li.querySelector('time')?.dateTime ?? ''))
  expect(days.length).toBeGreaterThan(1)
  expect(days).toEqual([...days].sort().reverse())
  await latest.locator('a[href^="/q/free-ferry/"]').first().click()
  await expect(page).toHaveURL(/\/q\/free-ferry\/[^/]+$/)
})

test('the seats settle into their colours once as the page opens, and not again for a filter or a change to the record', async ({ page, request }) => {
  const key = `settling-${Date.now()}`
  const added = { id: key, slug: key, body_id: 'us-congress', parent_id: null, kind: 'position', title: `a settled chart ${key}`, short_title: key, description: null, reference_url: null, chamber: null, is_hot: false, sort: 99, threshold: null, act_label: null, status: 'open', closed_on: null, closed_note: null, decides_on: null, archived_at: '2026-01-01T00:00:00.000Z', against_parent: false }
  expect((await partyWrite(request, [insert('questions', [added])])).ok()).toBe(true)
  await countSettling(page)
  await page.goto(`/q/${key}`)
  await expect.poll(() => settled(page)).toBeGreaterThan(400)
  await expect(page.locator('.seat-settles')).toHaveCount(0)
  const once = await settled(page)

  // Each of these draws a chart afresh or moves its seats.
  const chamber = page.getByRole('group', { name: 'Chamber' })
  await chamber.getByRole('button', { name: 'Senate' }).click()
  await expect(page.locator('figure')).toHaveCount(1)
  await chamber.getByRole('button', { name: 'Both' }).click()
  await expect(page.locator('figure')).toHaveCount(2)
  const [senator] = query<{ id: string }>(`SELECT r.decider_id AS id FROM roles r JOIN seats s ON s.id = r.seat_id WHERE s.chamber = 'Senate' AND (r.starts_on IS NULL OR r.starts_on <= '2026-11-19') AND (r.ends_on IS NULL OR r.ends_on > '2026-11-19') LIMIT 1`)
  const position = { id: `${key}:${senator.id}`, question_id: key, decider_id: senator.id, alignment: 'aligned', reason: 'Set in a test.', set_at: '2026-11-01T00:00:00.000Z' }
  expect((await partyWrite(request, [insert('set_positions', [position])])).ok()).toBe(true)
  await expect(page.getByRole('button', { name: /^Supports\s*1$/ })).toBeVisible()
  await expect(page.locator('.seat-settles')).toHaveCount(0)
  expect(await settled(page)).toBe(once)
})

test('a reader who asks for reduced motion sees the chart already settled', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await countSettling(page)
  await page.goto(main)
  await expect(chart(page).locator('svg[role="img"] > g').first()).toBeVisible()
  await expect(page.locator('.seat-settles')).toHaveCount(0)
  expect(await settled(page)).toBe(0)
})

test('the question page fits a phone, also with a long unbroken word in a report', async ({ page, request }) => {
  const key = `long-word-${Date.now()}`
  const [councillor] = query<{ id: string }>(`SELECT r.decider_id AS id FROM roles r JOIN seats s ON s.id = r.seat_id JOIN questions q ON q.body_id = s.body_id WHERE q.id = 'free-ferry' AND r.starts_on IS NULL AND r.ends_on IS NULL LIMIT 1`)
  const act = { id: key, decider_id: councillor.id, kind: 'says', occurred_on: '2026-11-18', body: `Read it at ${'harborferry'.repeat(12)}`, primary_source_id: null, withdrawn_on: null, created_at: '2026-11-18T00:00:00.000Z' }
  const decision = { id: `${key}-v`, act_id: key, question_id: 'free-ferry', alignment: 'mixed', weight: 'passing', decided_by: editorId(), decided_at: '2026-11-18T00:00:00.000Z' }
  for (const write of [insert('acts', [act]), insert('decisions', [decision])]) expect((await partyWrite(request, [write])).ok()).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(main)
  await expect(page.getByRole('region', { name: 'Latest', exact: true })).toContainText('Read it at')
  expect(await page.locator('html').evaluate((html) => html.scrollWidth <= html.clientWidth)).toBe(true)
})

// Counts the seats' animations as they start, from before the page draws anything.
const countSettling = (page: Page) =>
  page.addInitScript(`
    window.settledCount = 0
    document.addEventListener('animationstart', (e) => {
      if (e.animationName === 'seat-settles') window.settledCount++
    })`)
const settled = (page: Page) => page.evaluate<number>('window.settledCount')
