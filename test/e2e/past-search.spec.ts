import { expect, test } from '@playwright/test'
import { query } from './db.ts'
import { TODAY, signInAsEditor } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

// A sub-question of the ferry question that closed on 2026-10-30.
const CLOSED = 'free-ferry-fiscal-note'
const closedSlug = () => query<{ slug: string }>(`SELECT slug FROM questions WHERE id = '${CLOSED}'`)[0].slug

test('an editor searches past coverage for a closed question from its edit page, and sees what each search and article came to', async ({ page }) => {
  // No model or search runs in tests, so the run's recorded steps are the ones the worker would write.
  const past = { question_id: CLOSED, terms: 'Harbor Council ferry fiscal note', from: '2026-08-15', to: '2026-10-30', site: 'harborcourier.example' }
  const steps = [
    { kind: 'plan', questions: ['Fiscal note'], queriesPerQuestion: 3, maxReads: 15, past },
    { kind: 'searched', question: 'Fiscal note', query: 'Harbor Council ferry fiscal note August 2026 harborcourier.example', hits: 4, named: 2 },
    { kind: 'reading', question: 'Fiscal note', url: 'https://harborcourier.example/a', title: 'Okafor promises the fiscal note' },
    { kind: 'read', question: 'Fiscal note', url: 'https://harborcourier.example/a', title: 'Okafor promises the fiscal note', outcome: 'queued', queued: 1, detail: null },
    { kind: 'searched', question: 'Fiscal note', query: 'Harbor Council ferry fiscal note September 2026 harborcourier.example', hits: 0, named: 0 },
    { kind: 'searched', question: 'Fiscal note', query: 'Harbor Council ferry fiscal note October 2026 harborcourier.example', hits: 2, named: 0 },
  ]
  const report = { questions: [{ question: 'Fiscal note', hits: 6, read: 1, queued: 1, failed: 0 }], deferred: 2 }
  const posted: Record<string, unknown>[] = []
  const runOf = (id: unknown) => ({ id, started_at: TODAY.toISOString(), started_by: 'editor', outcome: 'searched', finished_at: TODAY.toISOString(), detail: JSON.stringify(report), past })
  await page.route('**/api/editor/past-search', (route) => {
    posted.push(route.request().postDataJSON() as Record<string, unknown>)
    return route.fulfill({ json: report })
  })
  await page.route(/\/api\/editor\/news-runs\/[^/?]+$/, (route) => route.fulfill({ json: { run: runOf(new URL(route.request().url()).pathname.split('/').pop()), steps } }))
  await page.route(/\/api\/editor\/news-runs\?past_of=/, (route) => route.fulfill({ json: { runs: posted.map((sent) => runOf(sent.run_id)) } }))

  await signInAsEditor(page)
  await expect(page.getByRole('link', { name: 'Search past coverage' })).toHaveCount(0)
  await page.goto(`/q/${closedSlug()}/edit`)
  await page.getByRole('link', { name: 'Search past coverage' }).click()
  await expect(page).toHaveURL(new RegExp(`/q/${closedSlug()}/past$`))
  await expect(page.getByRole('heading', { name: 'Search past coverage' })).toBeVisible()
  await expect(page.getByText('None yet.')).toBeVisible()

  const form = page.getByRole('form', { name: 'Search past coverage' })
  await expect(form.getByLabel('Search for')).toHaveValue('"Fiscal note" Harbor City Council')
  // The range ends on the day the question closed.
  await expect(form.getByLabel('To')).toHaveValue('30-10-2026')
  await form.getByLabel('Search for').fill(past.terms)
  await form.getByLabel('From').fill('2026-11-02')
  await form.getByRole('button', { name: 'Search past coverage' }).click()
  await expect(form.getByRole('alert')).toContainText('The last day is before the first.')
  expect(posted).toEqual([])

  await form.getByLabel('From').fill(past.from)
  await form.getByLabel('Only on this site').fill('https://www.harborcourier.example/topic/ferry')
  await expect(form.getByText('3 searches')).toBeVisible()
  await form.getByRole('button', { name: 'Search past coverage' }).click()

  const run = page.getByRole('region', { name: 'News search' })
  await expect(run.getByRole('heading', { name: 'The news search finished' })).toBeVisible()
  expect(posted).toEqual([{ ...past, run_id: expect.stringMatching(/^[0-9a-f-]{36}$/) }])
  await expect(run).toContainText('Past coverage: Harbor Council ferry fiscal note, 15 Aug 2026 to 30 Oct 2026, on harborcourier.example')
  await expect(run).toContainText('3 of 3 searches · 1 article read, at most 15 a run · 1 queued · 2 left for the next run')
  const rows = run.getByRole('list', { name: 'Steps' }).getByRole('listitem')
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(1)).toContainText('Okafor promises the fiscal noteQueued 1 entry')

  const made = page.getByRole('region', { name: 'Searches made for this question' }).getByRole('listitem')
  await expect(made).toHaveCount(1)
  await expect(made).toContainText('Harbor Council ferry fiscal note, 15 Aug 2026 to 30 Oct 2026, on harborcourier.example')
  await expect(made).toContainText('1 read · 1 queued · 2 left to read')

  await form.getByLabel('Search for').fill('something else')
  await made.getByRole('button', { name: 'Fill in the form with this search' }).click()
  await expect(form.getByLabel('Search for')).toHaveValue(past.terms)
  await expect(form.getByLabel('Only on this site')).toHaveValue('harborcourier.example')
})

test('a search of past coverage is recorded as an editor’s run with what it searched for, and the past searches mark it', async ({ page }) => {
  // No search can be made in tests, so the run stops at its first search and records why.
  await signInAsEditor(page)
  await page.goto(`/q/${closedSlug()}/past`)
  const form = page.getByRole('form', { name: 'Search past coverage' })
  await form.getByLabel('From').fill('2026-09-01')
  await form.getByRole('button', { name: 'Search past coverage' }).click()

  const run = page.getByRole('region', { name: 'News search' })
  await expect(run.getByRole('heading', { name: 'The news search stopped early' })).toBeVisible({ timeout: 20_000 })
  await expect(run.getByRole('list', { name: 'Steps' }).getByRole('listitem').last()).toContainText(/Stopped\s*Web search failed/)
  const [recorded] = query<{ id: string; started_by: string; outcome: string; past: string }>(
    `SELECT r.id, r.started_by, r.outcome, json_extract(s.step, '$.past') AS past FROM news_runs r JOIN news_run_steps s ON s.run_id = r.id AND s.seq = 0 ORDER BY r.started_at DESC LIMIT 1`,
  )
  expect(recorded).toMatchObject({ started_by: 'editor', outcome: 'stopped' })
  expect(JSON.parse(recorded.past)).toEqual({ question_id: CLOSED, terms: '"Fiscal note" Harbor City Council', from: '2026-09-01', to: '2026-10-30', site: null })

  const made = page.getByRole('region', { name: 'Searches made for this question' }).getByRole('listitem')
  await expect(made.first()).toContainText('0 read · 0 queued · stopped early')
  await made.first().getByRole('link', { name: 'Steps' }).click()
  await expect(page).toHaveURL(new RegExp(`/editors/news-reader\\?tab=past-searches&run=${recorded.id}$`))
  await expect(page.getByRole('list', { name: 'Runs' }).getByRole('link').first()).toContainText('editor · past coverage')
  await expect(page.getByRole('region', { name: 'News search' })).toContainText('Past coverage: "Fiscal note" Harbor City Council, 1 Sep 2026 to 30 Oct 2026')
})
