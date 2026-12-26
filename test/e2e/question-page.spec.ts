import { expect, test, type Page } from '@playwright/test'
import { query } from './db.ts'
import { TODAY, editorId, insert, partyWrite, signInAsEditor } from './fixtures.ts'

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

test('a reader colours the seats by party, with each party named and counted, and the link keeps the view', async ({ page }) => {
  await page.goto('/q/medicare-for-all')
  const view = page.getByRole('group', { name: 'Colour the seats by' })
  await expect(view.getByRole('button', { name: 'Standing' })).toHaveAttribute('aria-pressed', 'true')
  await view.getByRole('button', { name: 'Party' }).click()
  await expect(page).toHaveURL(/view=party/)
  await page.reload()

  const colours: Record<string, string>[] = []
  for (const chamber of ['House', 'Senate']) {
    const figure = page.locator('figure').filter({ has: page.getByRole('heading', { name: chamber, exact: true }) })
    const parties = figure.getByRole('list', { name: `Parties in ${chamber}` })
    await expect(parties).toBeVisible()
    const legend = await parties.getByRole('listitem').allInnerTexts()
    const counted = legend.map((entry) => entry.match(/^(.+?)\s+(\d+)$/)!.slice(1) as [string, string])
    const chart = figure.getByRole('img')
    expect(await chart.getAttribute('aria-label')).toContain(`${chamber}. Seats by party. ${counted.map(([name, n]) => `${name}: ${n}`).join(', ')}.`)
    // The seats run party by party in the legend's order, so the fills come in runs as long as the counts.
    const fills = await chart.locator('> g').evaluateAll((seats) => seats.map((g) => g.lastElementChild!.getAttribute('fill')!))
    let at = 0
    const fillOf: Record<string, string> = {}
    for (const [name, n] of counted) {
      const run = fills.slice(at, (at += Number(n)))
      expect(new Set(run).size, name).toBe(1)
      fillOf[name] = run[0]
    }
    expect(at).toBe(fills.length)
    colours.push(fillOf)
  }
  expect(Object.keys(colours[0]).length).toBeGreaterThan(1)
  for (const name of Object.keys(colours[0]).filter((n) => n in colours[1])) expect(colours[1][name]).toBe(colours[0][name])

  await view.getByRole('button', { name: 'Standing' }).click()
  await expect(page).not.toHaveURL(/view=/)
  await expect(page.locator('figure').first().getByRole('img')).toHaveAttribute('aria-label', /Supports: \d+/)
})

test('an editor chooses a party’s colour on the body’s page, and readers see it in the party view', async ({ page }) => {
  const [party] = query<{ name: string; slug: string }>(`SELECT r.affiliation AS name, b.slug FROM roles r JOIN seats s ON s.id = r.seat_id JOIN bodies b ON b.id = s.body_id JOIN questions q ON q.body_id = b.id WHERE q.id = 'free-ferry' AND r.affiliation <> 'Independent' ORDER BY r.affiliation LIMIT 1`)
  const fillOf = () => chart(page).getByRole('list', { name: /^Parties in/ }).getByRole('listitem').filter({ hasText: party.name }).locator('span').first()
  const partyView = `${main}?view=party`

  await page.goto(partyView)
  await expect(fillOf()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Choose these colours on the body’s page' })).toHaveCount(0)
  // The middle of the chart counts its seats, not those who support the question.
  await expect(chart(page)).toContainText(`${await chart(page).locator('svg[role="img"] > g').count()}seats held`)

  await signInAsEditor(page)
  await page.goto(partyView)
  await page.getByRole('link', { name: 'Choose these colours on the body’s page' }).click()
  await expect(page).toHaveURL(new RegExp(`/editors/bodies/${party.slug}`))
  const row = page.getByRole('region', { name: 'Party colours' }).getByRole('listitem').filter({ hasText: party.name })
  await expect(row).toContainText('colour given automatically')
  await row.getByRole('button', { name: `Keep this one for ${party.name}` }).click()
  await expect(row).toContainText('colour chosen')
  await row.getByRole('button', { name: `Red for ${party.name}` }).click()
  await expect(row.getByRole('button', { name: `Red for ${party.name}` })).toHaveAttribute('aria-pressed', 'true')
  await row.getByLabel(`Colour of ${party.name}`).fill('#0a7f3c')
  await row.getByRole('button', { name: `Save the colour of ${party.name}` }).click()
  const stored = () => query<{ color: string }>(`SELECT color FROM party_colors WHERE affiliation = '${party.name}'`)
  await expect.poll(stored).toEqual([{ color: '#0a7f3c' }])

  await page.goto(partyView)
  await expect(fillOf()).toHaveCSS('background-color', 'rgb(10, 127, 60)')
  await expect(chart(page).locator('svg[role="img"] > g > circle[fill="#0a7f3c"]').first()).toBeVisible()

  await page.goto(`/editors/bodies/${party.slug}`)
  await row.getByRole('button', { name: `Remove the colour chosen for ${party.name}` }).click()
  await expect(row).toContainText('colour given automatically')
  await expect.poll(stored).toEqual([])
})

test('a body with no parties on record has no party view, even by its link', async ({ page }) => {
  const [question] = query<{ slug: string }>(`
    SELECT q.slug FROM questions q WHERE q.parent_id IS NULL AND q.archived_at IS NULL
      AND EXISTS (SELECT 1 FROM seats s JOIN roles r ON r.seat_id = s.id WHERE s.body_id = q.body_id)
      AND NOT EXISTS (SELECT 1 FROM seats s JOIN roles r ON r.seat_id = s.id WHERE s.body_id = q.body_id AND r.affiliation IS NOT NULL) LIMIT 1`)
  await page.goto(`/q/${question.slug}?view=party`)
  await expect(chart(page)).toBeVisible()
  await expect(page.getByRole('group', { name: 'Colour the seats by' })).toHaveCount(0)
  await expect(chart(page).getByRole('img')).not.toHaveAttribute('aria-label', /by party/)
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
