import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { datesIn } from '../../shared/dates.ts'
import { DATE_STYLES, DEFAULT_DATE_STYLE, SITE_ID, type DateStyle } from '../../shared/schema.ts'
import { query } from './db.ts'
import { TODAY, editorPage, partyWrite, signInAsEditor } from './fixtures.ts'

const setStyle = async (request: APIRequestContext, date_style: DateStyle) =>
  expect((await partyWrite(request, [{ channel: 'site', ops: [{ type: 'update', value: { id: SITE_ID, date_style } }] }])).ok()).toBe(true)
const styleOnFile = () => query<{ date_style: string }>(`SELECT date_style FROM site`)[0].date_style

test.beforeEach(({ page }) => page.clock.setFixedTime(TODAY))
// The other specs read dates in the default style.
test.afterEach(({ request }) => setStyle(request, DEFAULT_DATE_STYLE))

const pastSearch = (page: Page) => page.getByRole('form', { name: 'Search past coverage' })

test('an editor sets day first on /editors/site, then types a day that way and reads dates that way', async ({ page, request }) => {
  // No search runs in tests.
  const posted: Record<string, unknown>[] = []
  const report = { questions: [], deferred: 0 }
  const run = () => ({ id: posted[0].run_id, started_at: TODAY.toISOString(), started_by: 'editor', outcome: 'searched', finished_at: TODAY.toISOString(), detail: JSON.stringify(report), past: posted[0] })
  await page.route('**/api/editor/past-search', (route) => {
    posted.push(route.request().postDataJSON() as Record<string, unknown>)
    return route.fulfill({ json: report })
  })
  await page.route(/\/api\/editor\/news-runs\/[^/?]+$/, (route) => route.fulfill({ json: { run: run(), steps: [] } }))
  await page.route(/\/api\/editor\/news-runs\?past_of=/, (route) => route.fulfill({ json: { runs: posted.length ? [run()] : [] } }))

  await setStyle(request, 'month_first')
  await signInAsEditor(page)
  await page.goto('/editors/site')
  const style = page.getByLabel('Date style')
  await expect(style).toHaveValue('month_first')
  // Each choice is shown as this browser writes today, which is as Node writes it.
  await expect(style.getByRole('option')).toHaveText(
    DATE_STYLES.map((s) => {
      const { label, formatDigits, formatDate } = datesIn(s)
      return `${label}: ${formatDigits('2026-11-19')}, ${formatDate('2026-11-19')}`
    }),
  )
  await expect(page.getByText('It is Nov 19, 2026 there now.')).toBeVisible()
  await style.selectOption('day_first')
  await expect(page.getByText('It is 19 Nov 2026 there now.')).toBeVisible()
  await expect.poll(styleOnFile).toBe('day_first')

  await page.goto('/q/free-ferry/past')
  const form = pastSearch(page)
  const from = form.getByLabel('From')
  await expect(form.getByLabel('To')).toHaveValue('19-11-2026')
  await expect(from).toHaveAttribute('placeholder', 'DD-MM-YYYY')

  await from.fill('31-02-2025')
  await form.getByLabel('To').focus()
  await expect(from).toHaveAccessibleDescription('Not a day. Type it as DD-MM-YYYY.')
  await expect(from).toHaveAttribute('aria-invalid', 'true')
  await form.getByRole('button', { name: 'Search past coverage' }).click()
  expect(posted).toEqual([])
  await from.fill('20-11-2026')
  await form.getByLabel('To').focus()
  await expect(from).toHaveAccessibleDescription('Choose 19-11-2026 or earlier.')

  await from.fill('31/8/2025')
  await form.getByLabel('To').focus()
  await expect(from).toHaveValue('31-08-2025')
  await expect(from).not.toHaveAttribute('aria-invalid')
  await form.getByLabel('To').fill('31.12.2025')
  await form.getByRole('button', { name: 'Search past coverage' }).click()
  await expect(page.getByRole('region', { name: 'Searches made for this question' })).toContainText('31 Aug 2025 to 31 Dec 2025')
  expect(posted).toMatchObject([{ from: '2025-08-31', to: '2025-12-31' }])
})

test('the date style cannot be chosen until the site’s own has arrived, and a write that fails is reported and undone', async ({ browser }) => {
  const editor = await editorPage(browser)
  let deliver = () => {}
  const released = new Promise<void>((resolve) => (deliver = resolve))
  await editor.routeWebSocket('**/parties/tracker/**', (socket) => {
    const room = socket.connectToServer()
    room.onMessage(async (message) => {
      await released
      socket.send(message)
    })
  })
  await editor.route('**/parties/tracker/**', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, body: 'no' }) : route.continue()))
  await editor.goto('/editors/site')
  const style = editor.getByLabel('Date style')
  await expect(style).toBeDisabled()
  deliver()
  await expect(style).toBeEnabled()
  await style.selectOption('year_first')
  await expect(editor.getByRole('status').filter({ hasText: 'Not saved' })).toBeVisible()
  await expect(style).toHaveValue(DEFAULT_DATE_STYLE)
  await editor.context().close()
})

test('a day picked from the browser’s calendar is written in the site’s style, and a form that checks its own fields refuses a day that does not exist', async ({ page, request }) => {
  await setStyle(request, 'day_first')
  const thrown: Error[] = []
  page.on('pageerror', (error) => thrown.push(error))
  const seat = query<{ id: string }>(`SELECT id FROM seats WHERE body_id = (SELECT body_id FROM questions WHERE id = 'free-ferry') ORDER BY id LIMIT 1`)[0].id
  const electionOnFile = () => query<{ next_election_on: string | null }>(`SELECT next_election_on FROM seats WHERE id = '${seat}'`)[0].next_election_on
  const before = electionOnFile()
  await signInAsEditor(page)
  await page.goto(`/editors/seats/${encodeURIComponent(seat)}`)
  const day = page.getByLabel(/^Next election on/)
  const setElection = (next_election_on: string | null) => partyWrite(request, [{ channel: 'seats', ops: [{ type: 'update', value: { id: seat, next_election_on } }] }])

  // Until it is touched, the field follows the row, so saving the form does not undo what someone else has just changed.
  await expect(day).toBeVisible()
  await setElection('2027-05-04')
  await expect(day).toHaveValue('04-05-2027')
  await setElection(before)
  await expect(day).toHaveValue(before ? datesIn('day_first').formatDigits(before) : '')

  await page.getByRole('button', { name: 'Open the calendar' }).click()
  await page.keyboard.press('Escape')
  await page.locator('input[type=date]').fill('2027-08-31')
  await expect(day).toHaveValue('31-08-2027')

  await day.fill('31-09-2027')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('alert')).toContainText('The day of the next election is not a date.')
  expect(electionOnFile()).toBe(before)

  await day.fill('30.9.2027')
  await day.press('Enter')
  await expect(page.getByText('Saved.')).toBeVisible()
  await expect.poll(electionOnFile).toBe('2027-09-30')
  await setElection(before)
  expect(thrown).toEqual([])
})
