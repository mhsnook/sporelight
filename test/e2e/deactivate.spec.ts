import { expect, test } from '@playwright/test'
import { NEWS_READER_ID, pairId } from '../../shared/schema.ts'
import { query } from './db.ts'
import { editorPage, partyWrite } from './fixtures.ts'

let cleanup: (() => Promise<unknown>) | undefined
test.afterEach(async () => {
  await cleanup?.()
  cleanup = undefined
})

test('an editor reads what a member posted, deactivates them with their reviews stopped, and reactivates them with their reviews counting again', async ({ page, browser, request }) => {
  const stamp = Date.now()
  const actId = `act-deactivate-${stamp}`
  const words = `The ferry should charge a small fare. (${stamp})`
  const commentWords = `I heard this at the harbour meeting. (${stamp})`
  const member = `mara-${stamp}`
  const name = `Mara Quill ${stamp}`
  const now = new Date().toISOString()
  const write = await partyWrite(request, [
    { channel: 'acts', ops: [{ type: 'insert', value: { id: actId, decider_id: 'demo-bartholomew-sato', kind: 'says', occurred_on: '2026-11-10', body: words, primary_source_id: null, withdrawn_on: null, created_at: now } }] },
  ])
  expect(write.ok()).toBe(true)
  // Only a review's or comment's author writes it through the room, so the member's are put in directly.
  query(`INSERT INTO auth_users (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('${member}', '', '${member}@example.org', 1, '${now}', '${now}')`)
  query(`INSERT INTO people (id, kind, display_name, role, created_at) VALUES ('${member}', 'person', '${name}', 'member', '${now}')`)
  for (const [id, reviewer, alignment] of [
    [`rv-reader-${stamp}`, NEWS_READER_ID, 'aligned'],
    [`rv-mara-${stamp}`, member, 'against'],
  ])
    query(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, alignment, weight, based_on, created_at, updated_at) VALUES ('${id}', '${reviewer}', '${actId}', 'free-ferry', '${alignment}', 'clear', NULL, '2026-11-11T10:00:00.000Z', '2026-11-11T10:00:00.000Z')`)
  query(`INSERT INTO comments (id, thread_id, person_id, body, created_at) VALUES ('cm-${stamp}', '${pairId('free-ferry', 'demo-bartholomew-sato')}', '${member}', '${commentWords}', '${now}')`)
  cleanup = () => {
    query(`DELETE FROM comments WHERE id = 'cm-${stamp}'`)
    query(`DELETE FROM reviews WHERE act_id = '${actId}'`)
    query(`DELETE FROM people WHERE id = '${member}'`)
    query(`DELETE FROM auth_users WHERE id = '${member}'`)
    return partyWrite(request, [{ channel: 'acts', ops: [{ type: 'delete', value: { id: actId } }] }])
  }

  await page.goto('/q/free-ferry/bartholomew-sato')
  const reviewedBy = page.getByRole('listitem').filter({ hasText: words }).getByTestId('reviewed-by')
  await expect(reviewedBy.locator('summary')).toHaveText('Reviewed by a member · 1 more not counted')
  const comment = page.locator('#discussion li').filter({ hasText: commentWords })
  await expect(comment).toContainText(name)

  const editor = await editorPage(browser)
  await editor.goto('/editors/accounts')
  await editor.getByRole('link', { name }).click()
  await expect(editor.getByRole('heading', { name })).toBeVisible()
  const review = editor.getByTestId('posted-review')
  await expect(review).toHaveCount(1)
  await expect(review).toContainText(words)
  await expect(review).toContainText('Opposes · Clear · Counts toward the reading')
  await expect(editor.getByTestId('posted-comment')).toContainText(commentWords)
  await expect(editor.getByTestId('posted-proposal')).toHaveCount(0)
  await expect(review.getByRole('link')).toHaveAttribute('href', '/q/free-ferry/bartholomew-sato')
  await expect(editor.getByTestId('posted-comment').getByRole('link')).toHaveAttribute('href', '/q/free-ferry/bartholomew-sato#discussion')

  await editor.getByRole('button', { name: 'Deactivate' }).click()
  const deactivating = editor.getByRole('dialog').filter({ hasText: `Deactivate ${name}` })
  await expect(deactivating.getByTestId('posted-summary')).toContainText('They have written 1 review and 1 comment, and sent in 0 proposals.')
  await expect(deactivating.getByRole('button', { name: 'Deactivate' })).toBeDisabled()
  await deactivating.getByLabel(/^Stop counting/).check()
  await expect(deactivating).toContainText('1 of them decides what an act reads as now.')
  await deactivating.getByRole('button', { name: 'Deactivate' }).click()
  await expect(deactivating).toBeHidden()
  await expect(review).toContainText('Stopped counting when an editor deactivated this account.')
  await expect(review.getByText('Opposes · Clear')).toHaveCSS('text-decoration-line', 'line-through')

  await page.reload()
  await expect(reviewedBy.locator('summary')).toHaveText('Reviewed by the news reader · 1 more not counted')
  await reviewedBy.locator('summary').click()
  await expect(reviewedBy).toContainText('No editor’s decision or member’s review counts here, so the reading shown comes from the news reader’s review.')
  const stoppedRow = reviewedBy.getByRole('listitem').filter({ hasText: 'A deactivated account' })
  await expect(stoppedRow).toContainText('Stopped counting when an editor deactivated this account.')
  await expect(stoppedRow.getByText('Opposes · Clear')).toHaveCSS('text-decoration-line', 'line-through')
  await expect(comment).toContainText('A deactivated account')
  await expect(page.getByText(name)).toHaveCount(0)
  await page.setViewportSize({ width: 375, height: 800 })
  expect(await page.locator('html').evaluate((html) => html.scrollWidth <= html.clientWidth)).toBe(true)
  await reviewedBy.screenshot({ path: 'test-results/deactivated-reviewer-phone.png' })

  await editor.getByRole('button', { name: 'Reactivate' }).click()
  const reactivating = editor.getByRole('dialog').filter({ hasText: `Reactivate ${name}` })
  await reactivating.getByLabel(/^Count them again/).check()
  await reactivating.getByRole('button', { name: 'Reactivate' }).click()
  await expect(reactivating).toBeHidden()
  await expect(review).toContainText('Counts toward the reading')

  await page.reload()
  await expect(reviewedBy.locator('summary')).toHaveText('Reviewed by a member · 1 more not counted')
  await expect(comment).toContainText(name)
  await editor.context().close()
})
