import { expect, test, type Page } from '@playwright/test'
import { EMPTY_STATE, query } from './db.ts'
import { codeFor, insert } from './fixtures.ts'

// The only flow on the empty site: it leaves rows behind, and a site has a first editor once.
const EMAIL = 'first-editor@example.org'

const stage = (page: Page, name: string) => page.getByRole('main').getByRole('region', { name, exact: true })
const tile = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name })
const backLink = (page: Page) => page.getByRole('main').getByRole('link', { name: 'Back to getting started' })
const everyStage = (page: Page) => page.getByRole('list', { name: 'Every stage' })

test('the first editor of an empty site sets it up, and /start follows what is on file until nothing is left to do', async ({ page }) => {
  // A whole setup in one test, and each look into the database takes a second or so.
  test.setTimeout(120_000)
  // What the news search would have recorded. The search itself needs Cloudflare.
  let runs: Record<string, unknown>[] = []
  await page.route('**/api/editor/news-runs', (route) => route.fulfill({ json: { runs } }))
  await page.route('**/api/editor/news-reader', async (route) => {
    const res = await route.fetch()
    await route.fulfill({ json: { ...((await res.json()) as object), has_searched: runs.some((r) => r.outcome === 'searched') } })
  })
  const run = (outcome: string, report: object) => ({ id: 'run', started_at: new Date().toISOString(), started_by: 'editor', outcome, finished_at: new Date().toISOString(), detail: JSON.stringify({ questions: [], deferred: 0, ...report }), past: null })

  await test.step('/setup opens with a title screen and makes them the first editor', async () => {
    await page.goto('/setup')
    await expect(page.getByRole('heading', { level: 1, name: 'Sporelight' })).toBeVisible()
    await expect(page.getByLabel('Email address')).toHaveCount(0)
    await page.getByRole('button', { name: 'Set up this site' }).click()
    await page.getByLabel('Email address').fill(EMAIL)
    await page.getByRole('button', { name: 'Email me a code' }).click()
    await expect(page.getByLabel('Code')).toBeVisible()
    await page.getByLabel('Code').fill(codeFor(EMAIL, EMPTY_STATE))
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('heading', { name: 'Pick a username' })).toBeVisible()
    expect(query(`SELECT role FROM auth_users WHERE email = '${EMAIL}'`, EMPTY_STATE)).toEqual([{ role: 'editor' }])
  })

  await test.step('a reload before the name is saved comes back to the name', async () => {
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Pick a username' })).toBeVisible()
    await expect(page.getByText('already has an editor')).toHaveCount(0)
    await page.getByLabel('Username').fill('First Editor')
    await page.getByRole('button', { name: 'Finish setting up' }).click()
    await expect(page).toHaveURL(/\/start$/)
  })

  await test.step('the question comes next, and starts with the body', async () => {
    await expect(stage(page, 'Question desk')).toBeVisible()
    for (const name of ['Roster desk', 'News reader']) await expect(tile(page, name)).toContainText('To do')
    await expect(tile(page, 'Partners')).toContainText('Not available yet')
    for (const name of ['People and trust', 'First reviews']) await expect(tile(page, name)).toContainText('Nothing to do now')

    await page.goto('/questions/new')
    await page.getByRole('link', { name: 'Add a body' }).click()
    await expect(page).toHaveURL(/\/editors\/bodies\/new$/)
    await page.goto('/start')
    await stage(page, 'Question desk').getByRole('link', { name: 'Add the body that decides' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Lakeview Council')
    await page.getByRole('button', { name: 'Add the body' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Lakeview Council' })).toBeVisible()
    // Saving went on to another page, which still has the link.
    await backLink(page).click()
  })

  await test.step('either desk can come first: the roster is filled before there is a question', async () => {
    await tile(page, 'Roster desk').click()
    await expect(stage(page, 'Roster desk')).toContainText('Lakeview Council has no voting seats on file.')
    await stage(page, 'Roster desk').getByRole('link', { name: 'Add seats' }).click()
    await page.getByRole('textbox', { name: 'Seats', exact: true }).fill('Ward 1\nWard 2')
    await page.getByRole('button', { name: 'Add the seats' }).click()
    await backLink(page).click()
    await tile(page, 'Roster desk').click()
    await expect(stage(page, 'Roster desk')).toContainText('0 of 2 voting seats')

    const seats = query<{ id: string }>(`SELECT id FROM seats ORDER BY label`, EMPTY_STATE)
    const hold = async (n: number) => {
      const res = await page.request.post('/parties/tracker/main?proto=party-db', {
        data: [
          insert('deciders', [{ id: `member-${n}`, slug: `member-${n}`, name: `Member ${n}`, sort_name: `Member ${n}`, other_names: [], external_id: null, url: null }]),
          insert('roles', [{ id: `role-${n}`, seat_id: seats[n].id, decider_id: `member-${n}`, contest: null, affiliation: null, starts_on: null, ends_on: null, certainty: 'certain' }]),
        ],
      })
      expect(res.ok()).toBe(true)
    }
    // The page follows without a reload.
    await hold(0)
    await expect(tile(page, 'Roster desk')).toContainText('Under way')
    await hold(1)
    await expect(tile(page, 'Roster desk')).toContainText('Done')
    // The stage chosen stays in view when it is done.
    await expect(stage(page, 'Roster desk')).toContainText('2 of 2 voting seats in Lakeview Council have a holder on file.')
    await tile(page, 'Question desk').click()
  })

  await test.step('the question is written, and the news reader comes next', async () => {
    await stage(page, 'Question desk').getByRole('link', { name: 'Write the question' }).click()
    await page.getByLabel('What it is about').fill('a boardwalk paid for by a berth fee')
    await page.getByLabel('Short name').fill('Boardwalk')
    await page.getByRole('button', { name: 'Add the question' }).click()
    await expect(page.getByRole('heading', { name: 'Edit this question' })).toBeVisible()
    await backLink(page).click()
    await expect(stage(page, 'News reader')).toBeVisible()
  })

  const news = stage(page, 'News reader')
  await test.step('marking the question from here counts, and a search that failed says what to check', async () => {
    await expect(news).toContainText('No search has run yet')
    await news.getByRole('button', { name: 'Mark it as in the news' }).click()
    await expect(news).toContainText('“Boardwalk” is marked as in the news.')
    await expect.poll(() => query(`SELECT is_hot FROM questions`, EMPTY_STATE)).toEqual([{ is_hot: 1 }])

    runs = [run('stopped', { error: 'The gateway did not answer.' })]
    await page.reload()
    await expect(news).toContainText('did not finish: The gateway did not answer.')
    await expect(news).toContainText('under AI > AI Gateway')
    await expect(stage(page, 'News reader')).toBeVisible()

    runs = [run('searched', { questions: [{ question: 'Boardwalk', hits: 0, read: 0, queued: 0, failed: 0 }] }), ...runs]
    await page.reload()
    await expect(tile(page, 'News reader')).toContainText('Done')
  })

  await test.step('with no stage to do, /start opens on a line for each stage, also for someone who is the only one here', async () => {
    // Marking the question put its stage in the address.
    await expect(page).toHaveURL(/\?stage=news$/)
    await page.goto('/start')
    await expect(everyStage(page)).toContainText('2 of 2 voting seats in Lakeview Council have a holder on file.')
    await expect(everyStage(page)).toContainText('Nobody else has an account with a name, so there is nothing to do here now.')
    await expect(tile(page, 'People and trust')).toContainText('Nothing to do now')
    await tile(page, 'Partners').click()
    await expect(everyStage(page)).toHaveCount(0)
    await expect(stage(page, 'Partners')).toBeVisible()
    await page.goto('/profile')
    await expect(page.getByRole('heading', { level: 2, name: 'Your set-up' })).toBeVisible()
    await page.getByRole('main').getByRole('link', { name: 'Getting started' }).click()
    await expect(everyStage(page)).toBeVisible()
  })

  await test.step('someone else with an account counts', async () => {
    const now = new Date().toISOString()
    query(`INSERT INTO auth_users (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES ('second', '', 'second@example.org', 1, '${now}', '${now}', 'member');
      INSERT INTO people (id, kind, display_name, role, created_at) VALUES ('second', 'person', 'Second Person', 'member', '${now}')`, EMPTY_STATE)
    await page.reload()
    await expect(tile(page, 'People and trust')).toContainText('Done')
    await expect(page.getByRole('main')).toContainText('1 other person has an account with a name.')
  })

  await test.step('archiving the only question brings its stage back', async () => {
    await page.goto('/editors/questions')
    await page.getByRole('button', { name: 'Archive', exact: true }).click()
    await page.goto('/start')
    await expect(stage(page, 'Question desk')).toBeVisible()
  })
  // The page does not wait for the reader, so it can still be asking.
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})
