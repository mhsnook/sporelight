import { expect, test } from '@playwright/test'
import { query } from './db.ts'
import { TODAY, signInAsEditor } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

test('an editor opens the news reader’s page from the list of questions and reads how it is set up', async ({ page }) => {
  await signInAsEditor(page)
  await page.goto('/questions')
  await page.getByRole('main').getByRole('link', { name: 'How the search is set up' }).click()
  await expect(page).toHaveURL(/\/editors\/news-reader$/)
  await expect(page).toHaveTitle('News reader · Sporelight')

  const main = page.getByRole('main')
  const reader = (await (await page.request.get('/api/editor/news-reader')).json()) as { gateway: string; model: string; questions: { short_title: string }[] }
  const connections = main.getByRole('region', { name: 'Connections' })
  await expect(connections).toContainText(reader.gateway)
  await expect(connections).toContainText(reader.model)
  await expect(main.getByRole('region', { name: 'Rules' })).toContainText('Its words are found in the article')
  await expect(main.getByRole('region', { name: 'Scheduled search' })).toContainText(/The scheduled search is (on|paused)\./)
  expect(reader.questions.length).toBeGreaterThan(0)
  for (const q of reader.questions) await expect(main.getByRole('link', { name: q.short_title, exact: true })).toBeVisible()
  // How often it searches and the rule for quotes are all there is to change.
  await expect(main.locator('input, select, textarea, button').filter({ visible: true })).toHaveCount(2)
})

test('an editor changes how often the reader searches and turns on the rule for quotes, and a refusal leaves them as they were', async ({ page }) => {
  const onFile = () => query<{ frequency: string; name_near_quote: number }>(`SELECT frequency, name_near_quote FROM reader_settings`)[0]
  try {
    await signInAsEditor(page)
    await page.goto('/editors/news-reader')
    const main = page.getByRole('main')
    const often = main.getByLabel('Searches the news')
    const rule = main.getByRole('checkbox', { name: /names the speaker within 300 characters/ })
    await expect(often).toHaveValue('daily')
    await expect(rule).not.toBeChecked()

    await often.selectOption('six_hourly')
    await expect(main.getByText('Searches at 02:17, 08:17, 14:17 and 20:17 UTC.')).toBeVisible()
    await rule.click()
    await expect(rule).toBeChecked()
    expect(onFile()).toEqual({ frequency: 'six_hourly', name_near_quote: 1 })

    await often.selectOption('asked')
    await expect(main.getByText('The scheduled search is off.')).toBeVisible()

    await page.route('**/api/editor/news-reader', (route) => route.fulfill({ status: 403, json: { error: 'Only editors can do this.' } }))
    await often.selectOption('hourly')
    await expect(main.getByRole('alert')).toHaveText('Not saved: Only editors can do this.')
    await expect(often).toHaveValue('asked')
    await page.unroute('**/api/editor/news-reader')

    await page.reload()
    await expect(often).toHaveValue('asked')
    await expect(rule).toBeChecked()
  } finally {
    query(`UPDATE reader_settings SET frequency = 'daily', name_near_quote = 0`)
  }
})

test('the past searches are a tab of the news reader’s page, each linked to its steps', async ({ page }) => {
  const id = crypto.randomUUID()
  // Later than any run another flow starts, so it is listed first.
  query(`INSERT INTO news_runs (id, started_at, started_by, outcome, finished_at, detail) VALUES ('${id}', '2999-01-01T00:00:00Z', 'cron', 'searched', '2999-01-01T00:05:00Z', '{"questions":[{"question":"Q","hits":9,"read":4,"queued":2,"failed":0}],"deferred":0}')`)
  try {
    await signInAsEditor(page)
    await page.goto('/editors/news-reader')
    const tabs = page.getByRole('navigation', { name: 'News reader' })
    await expect(tabs.locator('[aria-current]')).toHaveText(['Settings'])
    await tabs.getByRole('link', { name: 'Past searches' }).click()
    await expect(page).toHaveURL(/\/editors\/news-reader\?tab=past-searches$/)
    await expect(tabs.locator('[aria-current]')).toHaveText(['Past searches'])
    const latest = page.getByRole('list', { name: 'Runs' }).getByRole('link').first()
    await expect(latest).toContainText('4 read · 2 queued')
    await latest.click()
    await expect(page).toHaveURL(new RegExp(`/editors/news-reader\\?tab=past-searches&run=${id}$`))
    await expect(tabs.locator('[aria-current]')).toHaveText(['Past searches'])
    await tabs.getByRole('link', { name: 'Settings' }).click()
    await expect(page).toHaveURL(/\/editors\/news-reader$/)
    await expect(page.getByRole('region', { name: 'Rules' })).toBeVisible()
  } finally {
    query(`DELETE FROM news_runs WHERE id = '${id}'`)
  }
})
