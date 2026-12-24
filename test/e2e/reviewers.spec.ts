import { expect, test } from '@playwright/test'
import { NEWS_READER_ID } from '../../shared/schema.ts'
import { query } from './db.ts'
import { editorId, partyWrite } from './fixtures.ts'

let cleanup: (() => Promise<unknown>) | undefined
test.afterEach(async () => {
  await cleanup?.()
  cleanup = undefined
})

test("an act's short line says whose reviews its reading comes from, opens to every review at desktop and phone width, and shows on the person's own page", async ({ page, request }) => {
  const stamp = Date.now()
  const actId = `act-reviewers-${stamp}`
  const words = `Nobody should pay to cross the harbour. (${stamp})`
  const now = new Date().toISOString()
  const write = await partyWrite(request, [
    { channel: 'acts', ops: [{ type: 'insert', value: { id: actId, decider_id: 'demo-bartholomew-sato', kind: 'says', occurred_on: '2026-11-10', body: words, primary_source_id: null, withdrawn_on: null, created_at: now } }] },
  ])
  expect(write.ok()).toBe(true)
  // Two members, one with no display name yet. Only a review's author writes it through the room, so the reviews are put in directly.
  const ana = `ana-${stamp}`
  const unnamed = `unnamed-${stamp}`
  for (const [id, name] of [[ana, 'Ana Ruiz'], [unnamed, null]] as const) {
    query(`INSERT INTO auth_users (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('${id}', '', '${id}@example.org', 1, '${now}', '${now}')`)
    query(`INSERT INTO people (id, kind, display_name, role, created_at) VALUES ('${id}', 'person', ${name ? `'${name}'` : 'NULL'}, 'member', '${now}')`)
  }
  const readers = `rv-reader-${stamp}`
  const reviews = [
    [readers, NEWS_READER_ID, 'aligned', 'NULL', '2026-11-11T10:00:00.000Z'],
    [`rv-ana-${stamp}`, ana, 'aligned', `'${readers}'`, '2026-11-11T11:00:00.000Z'],
    [`rv-unnamed-${stamp}`, unnamed, 'lean_aligned', 'NULL', '2026-11-11T12:00:00.000Z'],
  ]
  for (const [id, reviewer, alignment, basedOn, at] of reviews)
    query(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, alignment, weight, based_on, created_at, updated_at) VALUES ('${id}', '${reviewer}', '${actId}', 'free-ferry', '${alignment}', 'clear', ${basedOn}, '${at}', '${at}')`)
  cleanup = () => {
    query(`DELETE FROM reviews WHERE act_id = '${actId}'`)
    query(`DELETE FROM people WHERE id IN ('${ana}', '${unnamed}')`)
    query(`DELETE FROM auth_users WHERE id IN ('${ana}', '${unnamed}')`)
    return partyWrite(request, [{ channel: 'acts', ops: [{ type: 'delete', value: { id: actId } }] }])
  }

  await page.goto('/q/free-ferry/bartholomew-sato')
  const onRecord = page.getByRole('listitem').filter({ hasText: words })
  const reviewedBy = onRecord.getByTestId('reviewed-by')
  await expect(reviewedBy.locator('summary')).toHaveText('Reviewed by 2 members · 1 more not counted')
  await expect(reviewedBy.getByText('Ana Ruiz')).toBeHidden()

  await reviewedBy.locator('summary').click()
  await expect(reviewedBy.getByText('No editor has decided this yet, so the reading shown comes from the members’ reviews, averaged.')).toBeVisible()
  const rows = reviewedBy.getByRole('listitem')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText('Ana Ruiz')
  await expect(rows.nth(0)).toContainText('Supports · Clear')
  await expect(rows.nth(0)).toContainText('Made by confirming News reader’s review.')
  await expect(rows.nth(1)).toContainText('No name yet')
  await expect(rows.nth(1)).toContainText('Probably supports · Clear')
  await expect(rows.nth(2)).toContainText('News reader')
  await expect(rows.nth(2)).toContainText('Does not count while members have reviewed it.')
  await expect(reviewedBy).not.toContainText('@example.org')

  await page.setViewportSize({ width: 375, height: 800 })
  await expect(rows.nth(2)).toBeVisible()
  expect(await page.locator('html').evaluate((html) => html.scrollWidth <= html.clientWidth)).toBe(true)
  await onRecord.screenshot({ path: 'test-results/reviewers-phone.png' })

  await page.goto('/p/bartholomew-sato')
  await page.getByRole('button', { name: /^Show all/ }).click()
  const onPersonPage = page.getByRole('listitem').filter({ hasText: words }).getByTestId('reviewed-by')
  await expect(onPersonPage.locator('summary')).toHaveText('Reviewed by 2 members · 1 more not counted')
})

test("a story's reading line says an editor checked it, and opens to the decision and who made it", async ({ page, request }) => {
  const stamp = Date.now()
  // Newer than what other flows add, so the story is on the feed's first page.
  const at = new Date().toISOString()
  const title = `Harbor Ledger: one councillor on fares (${stamp})`
  const actId = `act-story-${stamp}`
  const write = await partyWrite(request, [
    { channel: 'sources', ops: [{ type: 'insert', value: { id: `src-${stamp}`, url: `https://example.com/one-${stamp}`, title, publisher: null, published_on: null, published_on_from: null, kind: 'article', archive_url: null, stored_copy: null, created_at: at } }] },
    { channel: 'acts', ops: [{ type: 'insert', value: { id: actId, decider_id: 'demo-ikenna-vasquez', kind: 'says', occurred_on: '2026-11-18', body: `Fares should go. (${stamp})`, primary_source_id: null, withdrawn_on: null, created_at: at } }] },
    { channel: 'reports', ops: [{ type: 'insert', value: { id: `rep-${stamp}`, source_id: `src-${stamp}`, act_id: actId, excerpt: null, created_at: at } }] },
    { channel: 'decisions', ops: [{ type: 'insert', value: { id: `dc-${stamp}`, act_id: actId, question_id: 'free-ferry', alignment: 'aligned', weight: 'clear', decided_by: editorId(), decided_at: at } }] },
  ])
  expect(write.ok()).toBe(true)
  cleanup = () => {
    // Nobody removes a decision through the room.
    query(`DELETE FROM decisions WHERE id = 'dc-${stamp}'`)
    return partyWrite(request, [
      { channel: 'reports', ops: [{ type: 'delete', value: { id: `rep-${stamp}` } }] },
      { channel: 'acts', ops: [{ type: 'delete', value: { id: actId } }] },
      { channel: 'sources', ops: [{ type: 'delete', value: { id: `src-${stamp}` } }] },
    ])
  }

  await page.goto('/news?question=free-ferry&recordOnly=true')
  const story = page.getByRole('article', { name: title })
  const reviewedBy = story.getByTestId('reviewed-by')
  await expect(reviewedBy).toHaveCount(1)
  await expect(reviewedBy.locator('summary')).toHaveText('Checked by an editor')
  await reviewedBy.locator('summary').click()
  await expect(reviewedBy.getByText('The reading shown is an editor’s decision. It stands over every review.')).toBeVisible()
  await expect(reviewedBy.getByRole('listitem')).toHaveCount(1)
  await expect(reviewedBy.getByRole('listitem')).toContainText('Flow Editor')
  await expect(reviewedBy.getByRole('listitem')).toContainText('decided as an editor')
  await expect(reviewedBy.getByRole('listitem')).toContainText('Supports · Clear')
  await page.setViewportSize({ width: 375, height: 800 })
  expect(await page.locator('html').evaluate((html) => html.scrollWidth <= html.clientWidth)).toBe(true)
  await story.screenshot({ path: 'test-results/reviewers-story-phone.png' })
})

test('an act an editor decided stays checked, under their name, after they are made a member, and a member’s review stays unchecked after they are made an editor', async ({ page, request }) => {
  const stamp = Date.now()
  const now = new Date().toISOString()
  const decidedAct = `act-was-editor-${stamp}`
  const reviewedAct = `act-now-editor-${stamp}`
  const decidedWords = `The crossing should be free by spring. (${stamp})`
  const reviewedWords = `The crossing should stay as it is. (${stamp})`
  const act = (id: string, body: string) => ({ type: 'insert', value: { id, decider_id: 'demo-bartholomew-sato', kind: 'says', occurred_on: '2026-11-12', body, primary_source_id: null, withdrawn_on: null, created_at: now } })
  expect((await partyWrite(request, [{ channel: 'acts', ops: [act(decidedAct, decidedWords), act(reviewedAct, reviewedWords)] }])).ok()).toBe(true)
  // The rows as they are after the role changes: one who decided as an editor and is a member, one who reviewed as a member and is an editor.
  const wasEditor = `was-editor-${stamp}`
  const nowEditor = `now-editor-${stamp}`
  for (const [id, name, role] of [[wasEditor, 'Wren Formerly', 'member'], [nowEditor, 'Nia Lately', 'editor']]) {
    query(`INSERT INTO auth_users (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('${id}', '', '${id}@example.org', 1, '${now}', '${now}')`)
    query(`INSERT INTO people (id, kind, display_name, role, created_at) VALUES ('${id}', 'person', '${name}', '${role}', '${now}')`)
  }
  query(`INSERT INTO decisions (id, act_id, question_id, alignment, weight, decided_by, decided_at) VALUES ('dc-${stamp}', '${decidedAct}', 'free-ferry', 'aligned', 'clear', '${wasEditor}', '${now}')`)
  query(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, alignment, weight, based_on, created_at, updated_at) VALUES ('rv-${stamp}', '${nowEditor}', '${reviewedAct}', 'free-ferry', 'against', 'clear', NULL, '${now}', '${now}')`)
  cleanup = () => {
    query(`DELETE FROM decisions WHERE id = 'dc-${stamp}'`)
    query(`DELETE FROM reviews WHERE id = 'rv-${stamp}'`)
    query(`DELETE FROM people WHERE id IN ('${wasEditor}', '${nowEditor}')`)
    query(`DELETE FROM auth_users WHERE id IN ('${wasEditor}', '${nowEditor}')`)
    return partyWrite(request, [{ channel: 'acts', ops: [decidedAct, reviewedAct].map((id) => ({ type: 'delete', value: { id } })) }])
  }

  await page.goto('/q/free-ferry/bartholomew-sato')
  const decided = page.getByRole('listitem').filter({ hasText: decidedWords }).getByTestId('reviewed-by')
  await expect(decided.locator('summary')).toHaveText('Checked by an editor')
  await decided.locator('summary').click()
  await expect(decided.getByTestId('decision')).toContainText('Wren Formerly')
  await expect(decided.getByTestId('decision')).toContainText('decided as an editor')

  const reviewed = page.getByRole('listitem').filter({ hasText: reviewedWords })
  await expect(reviewed.getByTestId('reviewed-by').locator('summary')).toHaveText('Reviewed by a member')
  await reviewed.getByTestId('reviewed-by').locator('summary').click()
  await expect(reviewed.getByTestId('reviewed-by')).toContainText('No editor has decided this yet, so the reading shown comes from a member’s review.')
  await expect(reviewed.getByTestId('reviewed-by').getByTestId('decision')).toHaveCount(0)
})
