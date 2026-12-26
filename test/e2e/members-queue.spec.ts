import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { NEWS_READER_ID } from '../../shared/schema.ts'
import { query } from './db.ts'
import { TODAY, editorPage, insert, insertReviews, openAccountMenu, openFromList, partyWrite, queueModelRead, signInWithCode } from './fixtures.ts'

const SATO = 'demo-bartholomew-sato'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
  // Each of these signs a new person in, and more than a couple in a minute are refused.
  query(`DELETE FROM auth_rate_limits`)
})

// A question of its own, so what waits on it is only what the test put there.
async function newQuestion(request: APIRequestContext, name: string) {
  const [ferry] = query<Record<string, unknown>>(`SELECT * FROM questions WHERE id = 'free-ferry'`)
  const id = name.toLowerCase().replaceAll(' ', '-')
  const made = await partyWrite(request, [insert('questions', [{ ...ferry, is_hot: false, id, slug: id, title: `the ${name.toLowerCase()}`, short_title: name, description: null }])])
  expect(made.ok(), await made.text()).toBe(true)
  return id
}

async function signInFromGate(page: Page, stamp: number, name: string) {
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click()
  const email = `queue-${stamp}@example.org`
  await signInWithCode(page, email, { name })
  return query<{ id: string }>(`SELECT id FROM auth_users WHERE email = '${email}'`)[0].id
}

test('a member records what a card shows from the queue, and the card stays with the editors, carrying their reading', async ({ page, browser, request }) => {
  const stamp = Date.now()
  const name = `Pier lamps ${stamp}`
  const question = await newQuestion(request, name)
  const quote = `The pier needs lamps before winter. (${stamp})`
  const title = `Sato on the lamps ${stamp}`
  const { proposal, act } = await queueModelRead(request, { decider_id: SATO, quote, passage: `Sato spoke first. ${quote} Others followed.`, reading: 'aligned', weight: 'clear', kind: 'says', question_id: question }, title)

  await page.goto('/news/review')
  await expect(page.getByRole('main')).not.toContainText(name)
  const memberId = await signInFromGate(page, stamp, `Robin ${stamp}`)
  const main = page.getByRole('main')
  await page.goto('/about')
  const menu = await openAccountMenu(page)
  await expect(menu.getByRole('menuitem', { name: 'Editors' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Reviews' }).click()
  await expect(page).toHaveURL(/\/news\/review$/)
  await expect(main.getByRole('heading', { name: 'Review queue' })).toBeVisible()
  await expect(main).toContainText('waiting for you')
  // The editors' sidebar and tools are not on a member's page.
  await expect(page.getByRole('navigation', { name: 'Editors' })).toHaveCount(0)
  await expect(main.getByRole('button', { name: 'Search the news now' })).toHaveCount(0)
  await expect(main.getByRole('link', { name: 'How the news search is set up' })).toHaveCount(0)

  await main.getByRole('link', { name: new RegExp(`^${name}`) }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(main.getByRole('link', { name: 'Search past coverage' })).toHaveCount(0)
  await expect(main.getByRole('button', { name: /Publish|Dismiss|Add another person|Set our position|Change|Archive/ })).toHaveCount(0)
  await expect(main.getByRole('textbox')).toHaveCount(0)
  await expect(page.getByText('Note: Read by a test model.')).toBeVisible()
  await expect(page.getByText('Anyone signed in can read the notes on this card.')).toBeVisible()
  const entry = page.getByRole('region', { name: 'Bartholomew Sato' })
  await expect(entry.locator('mark').first()).toHaveText(quote)
  await expect(entry.getByRole('slider', { name: 'Which way does it point?' })).toHaveAttribute('aria-valuetext', 'Supports')

  // An editor's keys settle nothing here.
  await page.keyboard.press('a')
  await page.keyboard.press('r')
  await expect(page.getByRole('group', { name: 'Dismiss this card' })).toHaveCount(0)

  await entry.getByRole('button', { name: 'Opposes', exact: true }).click()
  await page.getByRole('button', { name: 'Record your reading' }).click()
  await expect(page.getByRole('status')).toContainText(`Recorded your reading of “${title}”.`)
  await expect(page.getByRole('heading', { name: `You are caught up on ${name}.` })).toBeVisible()
  await expect(page.getByText('You reviewed 1 proposal on it in the last 7 days.')).toBeVisible()
  const given = () => query(`SELECT alignment, weight, based_on FROM reviews WHERE reviewer_id = '${memberId}' AND act_id = '${act}'`)
  await expect.poll(given).toEqual([{ alignment: 'against', weight: 'clear', based_on: null }])
  expect(query(`SELECT status, reviewed_by FROM proposals WHERE id = '${proposal}'`)).toEqual([{ status: 'pending', reviewed_by: null }])
  expect(query(`SELECT id FROM decisions WHERE act_id = '${act}'`)).toEqual([])

  // They can change it from what they have reviewed.
  await page.getByRole('button', { name: '1 reviewed' }).click()
  await expect(page.getByRole('button', { name: 'No change to record' })).toBeDisabled()
  await entry.getByRole('checkbox', { name: `It says nothing on ${name}` }).check()
  await page.getByRole('button', { name: 'Record your reading' }).click()
  await expect.poll(given).toEqual([{ alignment: null, weight: null, based_on: null }])

  const editor = await editorPage(browser)
  await editor.goto(`/q/${question}/review`)
  await expect(editor.getByRole('button', { name: '1 to go' })).toBeVisible()
  await expect(editor.getByTestId('members-readings')).toContainText(`Robin ${stamp}: says nothing on this question`)
  await expect(editor.getByRole('button', { name: /Publish 1 person/ })).toBeEnabled()
  await expect(editor.getByRole('navigation', { name: 'Editors' })).toHaveCount(0)
  await expect(editor.getByRole('link', { name: 'Search past coverage' })).toBeVisible()
  await editor.context().close()

  // Everything else an editor has stays closed.
  for (const path of ['/editors', '/editors/accounts', '/editors/site', '/editors/trust', '/editors/search', '/editors/news-reader', '/editors/news-runs', '/admin', '/questions/new', `/q/${question}/edit`, `/q/${question}/past`]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'Editors only' })).toBeVisible()
  }
})

test('a member leaves out a person they cannot judge, whose card waits for them last, and one that was not saved comes back', async ({ page, request }) => {
  const stamp = Date.now()
  const name = `Tide gauge ${stamp}`
  const question = await newQuestion(request, name)
  const words = (n: number) => `The gauge is worth its cost, said ${n} times. (${stamp})`
  const [other] = query<{ id: string; name: string }>(
    `SELECT d.id, d.name FROM deciders d JOIN roles r ON r.decider_id = d.id JOIN seats s ON s.id = r.seat_id JOIN questions q ON q.body_id = s.body_id WHERE q.id = 'free-ferry' AND d.id <> '${SATO}' ORDER BY d.id LIMIT 1`,
  )
  const queue = (n: number) => queueModelRead(request, { decider_id: SATO, quote: words(n), passage: words(n), reading: 'aligned', weight: 'clear', kind: 'says', question_id: question }, `Gauge ${stamp} no. ${n}`)
  const two = await queue(1)
  const second = `act-second-${stamp}`
  const now = TODAY.toISOString()
  const added = await partyWrite(request, [
    insert('acts', [{ id: second, decider_id: other.id, kind: 'says', occurred_on: '2026-11-15', body: 'I would like to see the bill first.', primary_source_id: null, withdrawn_on: null, created_at: now }]),
    insert('reports', [{ id: `rep-second-${stamp}`, source_id: two.source, act_id: second, excerpt: null, passage: null, created_at: now }]),
    insert('proposal_items', [{ id: `item-second-${stamp}`, proposal_id: two.proposal, sort: 1, decider_id: other.id, question_id: question, act_id: second, excerpt: null }]),
  ])
  expect(added.ok(), await added.text()).toBe(true)
  insertReviews([`('rv-second-${stamp}', '${NEWS_READER_ID}', '${second}', '${question}', 'mixed', 'passing', NULL, '${now}', '${now}')`])
  await queue(2)

  await page.goto(`/q/${question}/review`)
  const memberId = await signInFromGate(page, stamp, `Sam ${stamp}`)
  await openFromList(page, `Gauge ${stamp} no. 1`)
  await expect(page.getByRole('button', { name: 'Record your 2 readings' })).toBeVisible()
  await page.getByRole('region', { name: other.name }).getByRole('button', { name: 'Leave out' }).click()
  await page.getByRole('button', { name: 'Record your reading' }).click()
  await expect(page.getByRole('status')).toContainText('What you left out still waits for you. Here is the next card.')
  await expect(page.getByRole('heading', { name: `Gauge ${stamp} no. 2` })).toBeVisible()
  // The answer agreed with the news reader's, so it says which review it confirms.
  await expect.poll(() => query(`SELECT act_id, alignment, based_on IS NOT NULL AS confirms FROM reviews WHERE reviewer_id = '${memberId}'`)).toEqual([{ act_id: two.act, alignment: 'aligned', confirms: 1 }])

  const refuse = '**/parties/**'
  await page.route(refuse, (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Too many reviews.' }) }) : route.continue()))
  await page.getByRole('button', { name: 'Record your reading' }).click()
  await expect(page.getByRole('alert')).toContainText(`Not saved: “Gauge ${stamp} no. 2” (Too many reviews.)`)
  await expect(page.getByRole('heading', { name: `Gauge ${stamp} no. 2` })).toBeVisible()
  await page.unroute(refuse)
  await page.getByRole('button', { name: 'Record your reading' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)

  // The first card is back, with only the person left out still wanting an answer.
  await expect(page.getByRole('heading', { name: `Gauge ${stamp} no. 1` })).toBeVisible()
  await expect(page.getByRole('button', { name: '1 to go' })).toBeVisible()
  await expect(page.getByRole('region', { name: other.name }).getByRole('button', { name: 'Leave out' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Bartholomew Sato' }).getByRole('button', { name: 'Leave out' })).toHaveCount(0)
})

test('a reading the room saved without answering is not shown as unsaved, and one it will not take says why', async ({ page, request }) => {
  const stamp = Date.now()
  const name = `Buoy lights ${stamp}`
  const question = await newQuestion(request, name)
  const queue = (n: number) => {
    const quote = `The buoys need lights, said ${n} times. (${stamp})`
    return queueModelRead(request, { decider_id: SATO, quote, passage: quote, reading: 'aligned', weight: 'clear', kind: 'says', question_id: question }, `Buoys ${stamp} no. ${n}`)
  }
  const { act } = await queue(1)
  await queue(2)
  await page.goto(`/q/${question}/review`)
  const memberId = await signInFromGate(page, stamp, `Kim ${stamp}`)
  const record = page.getByRole('button', { name: 'Record your reading' })
  await expect(page.getByRole('heading', { name: `Buoys ${stamp} no. 1` })).toBeVisible()

  // The room stores this one, and its answer is replaced by a failure.
  const posts = '**/parties/**'
  await page.route(posts, async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await route.fetch()
    return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'No answer.' }) })
  })
  await record.click()
  await expect(page.getByRole('heading', { name: `Buoys ${stamp} no. 2` })).toBeVisible()
  await expect(page.getByRole('button', { name: '1 reviewed' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(query(`SELECT alignment FROM reviews WHERE reviewer_id = '${memberId}' AND act_id = '${act}'`)).toEqual([{ alignment: 'aligned' }])
  await page.unroute(posts)

  // The question is archived while the last card is on its way.
  await page.route(posts, async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    const archived = await partyWrite(request, [{ channel: 'questions', ops: [{ type: 'update', value: { id: question, archived_at: TODAY.toISOString() } }] }])
    expect(archived.ok(), await archived.text()).toBe(true)
    return route.continue()
  })
  await record.click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText(`Not saved: “Buoys ${stamp} no. 2”`)
  await alert.getByRole('button', { name: 'Close' }).click()
  await expect(alert).toHaveCount(0)
})

test('a waiting report in the news links a member to its card until they have reviewed it', async ({ page, request }) => {
  const stamp = Date.now()
  const quote = `The slipway should stay open. (${stamp})`
  const title = `Slipway ${stamp}`
  const { proposal } = await queueModelRead(request, { decider_id: SATO, quote, passage: quote, reading: 'aligned', weight: 'clear', kind: 'says' }, title)
  await page.goto(`/news?proposal=${proposal}`)
  const story = page.getByRole('article', { name: `Not checked yet: ${title}` })
  await expect(story).toBeVisible()
  await expect(story.getByRole('link', { name: /^Review/ })).toHaveCount(0)
  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click()
  await signInWithCode(page, `news-${stamp}@example.org`)
  await story.getByRole('link', { name: /^Review/ }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await page.getByRole('button', { name: 'Record your reading' }).click()
  await expect(page.getByRole('status')).toContainText(`Recorded your reading of “${title}”.`)
  await page.goto(`/news?proposal=${proposal}`)
  await expect(story).toBeVisible()
  await expect(story.getByRole('link', { name: /^Review/ })).toHaveCount(0)
})
