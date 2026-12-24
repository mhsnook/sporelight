import { expect, test } from '@playwright/test'
import { query } from './db.ts'
import { TODAY, signInAsEditor } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

test('an editor opens the news reader’s page from the admin page and reads its settings, with nothing to change', async ({ page }) => {
  await signInAsEditor(page)
  await page.goto('/admin')
  await page.getByRole('main').getByRole('link', { name: 'How the search is set up' }).click()
  await expect(page).toHaveURL(/\/news\/reader$/)
  await expect(page).toHaveTitle('News reader · Sporelight')

  const main = page.getByRole('main')
  const reader = (await (await page.request.get('/api/editor/news-reader')).json()) as { gateway: string; model: string; questions: { short_title: string }[] }
  const connections = main.getByRole('region', { name: 'Connections' })
  await expect(connections).toContainText(reader.gateway)
  await expect(connections).toContainText(reader.model)
  await expect(main.getByRole('region', { name: 'Rules' })).toContainText('Its words are found in the article')
  await expect(main.getByRole('region', { name: 'Daily search' })).toContainText(/The daily search is (on|paused)\./)
  expect(reader.questions.length).toBeGreaterThan(0)
  for (const q of reader.questions) await expect(main.getByRole('link', { name: q.short_title, exact: true })).toBeVisible()
  await expect(main.locator('input, select, textarea, button')).toHaveCount(0)
})

test('the news reader’s page lists the latest runs, each linked to its steps', async ({ page }) => {
  const id = crypto.randomUUID()
  // Later than any run another flow starts, so it is listed first.
  query(`INSERT INTO news_runs (id, started_at, started_by, outcome, finished_at, detail) VALUES ('${id}', '2999-01-01T00:00:00Z', 'cron', 'searched', '2999-01-01T00:05:00Z', '{"questions":[{"question":"Q","hits":9,"read":4,"queued":2,"failed":0}],"deferred":0}')`)
  try {
    await signInAsEditor(page)
    await page.goto('/news/reader')
    const latest = page.getByRole('list', { name: 'Latest runs' }).getByRole('link').first()
    await expect(latest).toContainText('4 read · 2 queued')
    await latest.click()
    await expect(page).toHaveURL(new RegExp(`/news/runs\\?run=${id}$`))
    await page.getByRole('main').getByRole('link', { name: 'News reader' }).click()
    await expect(page.getByRole('heading', { name: 'News reader', level: 1 })).toBeVisible()
  } finally {
    query(`DELETE FROM news_runs WHERE id = '${id}'`)
  }
})
