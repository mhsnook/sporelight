import { expect, test, type APIRequestContext, type Browser, type Locator, type Page, type Request } from '@playwright/test'
import { SPECTRUM, STANDINGS, STANDING_COLOR, standingLabel, type Labelled, type Standing } from '../../src/lib/position.ts'
import { NEWS_READER_ID } from '../../shared/schema.ts'
import { query } from './db.ts'
import { TODAY, codeFor, editorId, editorPage, insert, partyWrite, signInAsEditor, signInWithCode } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

const DAY = TODAY.toISOString().slice(0, 10)

type Dot = { x: number; y: number; standing: Standing; lit: boolean }

// Every drawn seat, read off the SVG: where it sits and which standing its colour is.
async function dots(figure: Locator): Promise<Dot[]> {
  const byColour = new Map(STANDINGS.map((s) => [STANDING_COLOR[s], s]))
  const raw = await figure.locator('svg[role="img"] > g').evaluateAll((groups) =>
    groups.map((g) => {
      const face = g.querySelectorAll('circle')[g.querySelectorAll('circle').length - 1]
      return { x: Number(face.getAttribute('cx')), y: Number(face.getAttribute('cy')), fill: face.getAttribute('fill') ?? '', lit: g.getAttribute('opacity') === '1' }
    }),
  )
  return raw.map((d) => ({ x: d.x, y: d.y, lit: d.lit, standing: d.fill === 'none' ? 'unknown' : byColour.get(d.fill)! }))
}

const angle = (d: Dot) => Math.atan2(-d.y, d.x)

// The per-standing counts in a chart's accessible name, e.g. "House. Supports: 120, Opposes: 3. 218 is a majority."
async function chartCounts(figure: Locator, question: Labelled) {
  const label = (await figure.getByRole('img').getAttribute('aria-label')) ?? ''
  const counts = new Map<Standing, number>()
  for (const s of SPECTRUM) {
    const n = label.match(new RegExp(`(?:\\. |, )${standingLabel(s, question)}: (\\d+)`))?.[1]
    if (n) counts.set(s, Number(n))
  }
  return counts
}

// The count on each standing button above the seat list.
async function buttonCounts(page: Page, question: Labelled) {
  const counts = new Map<Standing, number>()
  for (const s of SPECTRUM) {
    const button = page.getByRole('button', { name: new RegExp(`^${standingLabel(s, question)}\\s*\\d+$`) })
    if (await button.count()) counts.set(s, Number((await button.textContent())!.match(/(\d+)$/)![1]))
  }
  return counts
}

const sum = (m: Map<unknown, number>) => [...m.values()].reduce((a, b) => a + b, 0)

test('a question page draws each chamber in standing order, and every seat is accounted for', async ({ page }) => {
  const [question] = query<Labelled>(`SELECT kind, act_label, support_label, oppose_label, 'support' AS verb FROM questions WHERE slug = 'medicare-for-all'`)
  const seats = query<{ chamber: string; is_voting: number; n: number }>(`SELECT chamber, is_voting, COUNT(*) AS n FROM seats WHERE body_id = 'us-congress' GROUP BY 1, 2`)
  const inDb = (chamber: string, voting: number) => seats.find((r) => r.chamber === chamber && r.is_voting === voting)?.n ?? 0

  await page.goto('/q/medicare-for-all')
  const figures = page.locator('figure')
  await expect(figures).toHaveCount(2)

  const drawn = { House: 0, Senate: 0 }
  for (const chamber of ['House', 'Senate'] as const) {
    const figure = figures.filter({ has: page.getByRole('heading', { name: chamber }) })
    const seen = await dots(figure)
    drawn[chamber] = seen.length
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.length).toBeLessThanOrEqual(inDb(chamber, 1))

    // Support on the left, opposition on the right, the undecided between.
    const order = [...seen].sort((a, b) => angle(b) - angle(a)).map((d) => SPECTRUM.indexOf(d.standing))
    expect(order).toEqual([...order].sort((a, b) => a - b))

    // The accessible name says what is drawn.
    const told = await chartCounts(figure, question)
    for (const s of SPECTRUM) expect(told.get(s) ?? 0, `${chamber} ${s}`).toBe(seen.filter((d) => d.standing === s).length)
    expect(Number(await figure.getByText('support', { exact: true }).locator('xpath=preceding-sibling::span').textContent())).toBe(told.get('aligned') ?? 0)
  }

  // Every seat in the body is drawn, held without a vote and listed below, or listed as open.
  const nonVoting = Number((await page.getByText(/\d+ non-voting not drawn/).textContent())!.match(/(\d+) non-voting/)![1])
  expect(nonVoting).toBe(inDb('House', 0) + inDb('Senate', 0))
  const open = await page.locator('section:has(> h2:text-is("Vacant")) li, section:has(> h2:text-is("Not decided yet")) li').count()
  expect(drawn.House + drawn.Senate + nonVoting + open).toBe(seats.reduce((a, r) => a + r.n, 0))

  // The buttons count every held seat; the charts leave out the non-voting ones.
  const buttons = await buttonCounts(page, question)
  expect(sum(buttons)).toBe(drawn.House + drawn.Senate + nonVoting)
  await expect(page.getByText(new RegExp(`^${sum(buttons)} of ${sum(buttons)}$`))).toBeVisible()
})

test("a member's seat is lit in the colour of where their record leaves them when searched for", async ({ page }) => {
  // A sitting council member whose every reading on the question is against it, with no position set by hand.
  const [member] = query<{ name: string; alignment: Standing }>(`
    SELECT d.name, 'against' AS alignment FROM deciders d
    JOIN roles r ON r.decider_id = d.id JOIN seats s ON s.id = r.seat_id
    WHERE s.body_id = 'harbor-city-council' AND s.is_voting = 1 AND r.certainty = 'certain'
      AND (r.starts_on IS NULL OR r.starts_on <= '${DAY}') AND (r.ends_on IS NULL OR r.ends_on > '${DAY}')
      AND NOT EXISTS (SELECT 1 FROM set_positions sp WHERE sp.question_id = 'free-ferry' AND sp.decider_id = d.id)
      AND EXISTS (SELECT 1 FROM decisions rd JOIN acts a ON a.id = rd.act_id WHERE rd.question_id = 'free-ferry' AND a.decider_id = d.id)
      AND NOT EXISTS (SELECT 1 FROM decisions rd JOIN acts a ON a.id = rd.act_id WHERE rd.question_id = 'free-ferry' AND a.decider_id = d.id AND rd.alignment <> 'against')
      AND NOT EXISTS (SELECT 1 FROM reviews rd JOIN acts a ON a.id = rd.act_id WHERE rd.question_id = 'free-ferry' AND a.decider_id = d.id)
    ORDER BY d.sort_name LIMIT 1`)
  expect(member, 'the seed has a council member whose record is all against').toBeDefined()

  await page.goto('/q/free-ferry')
  const figure = page.locator('figure')
  await expect(figure.locator('svg[role="img"] > g').first()).toBeVisible()
  expect(new Set((await dots(figure)).map((d) => d.standing)).size, 'the chart shows more than one standing').toBeGreaterThan(1)
  await page.getByRole('searchbox', { name: 'Search' }).fill(member.name)
  await expect.poll(async () => (await dots(figure)).filter((d) => d.lit).map((d) => d.standing)).toEqual([member.alignment])
})

test('people with no record on a question are listed first when they have one on a related question, with where they stand there', async ({ page }) => {
  const seatCards = (group: Locator) => group.locator('> ul > li')
  const cardOf = (name: string) => seatCards(page.locator('section')).filter({ has: page.getByRole('link', { name }) })

  // The fare-free ferry is linked to the berth fee as a related issue. Brennan has a record on the ferry and none on the fee.
  await page.goto('/q/free-ferry')
  const onFerry = cardOf('Odalys Brennan')
  const ferryStanding = (await onFerry.locator('xpath=ancestor::section[1]/h2').textContent())!.replace(/\d+$/, '').trim()
  expect(ferryStanding).not.toBe('No record yet')
  // Her record on the ordinance under the ferry is not repeated where she already has a standing.
  await expect(onFerry).not.toContainText('Ordinance 26-114:')

  await page.goto('/q/berth-fee')
  const noRecord = page.locator('section').filter({ has: page.getByRole('heading', { name: /^No record yet/ }) })
  await expect(noRecord).toContainText('People with a record on a related question are listed first.')
  await expect(seatCards(noRecord).filter({ has: page.getByRole('link', { name: 'Odalys Brennan' }) })).toContainText(`Fare-free ferry: ${ferryStanding}`)

  const hasRelated = (await seatCards(noRecord).allTextContents()).map((card) => card.includes('Fare-free ferry:'))
  expect(hasRelated).toContain(true)
  expect(hasRelated).toEqual([...hasRelated].sort((a, b) => Number(b) - Number(a)))
})

test('a question with its own threshold puts the line there, not at a majority', async ({ page }) => {
  const [question] = query<Labelled & { threshold: number }>(`SELECT kind, act_label, support_label, oppose_label, threshold, 'support' AS verb FROM questions WHERE slug = 'equal-rights-amendment'`)
  await page.goto('/q/equal-rights-amendment')
  const figure = page.locator('figure')
  await expect(figure).toHaveCount(1)
  const seen = await dots(figure)
  expect(question.threshold).not.toBe(Math.floor(seen.length / 2) + 1)
  await expect(figure).toContainText(`${question.threshold} needed`)
  await expect(figure).not.toContainText('is a majority')
  const told = await chartCounts(figure, question)
  expect(sum(told)).toBe(seen.length)
})

test('evidence a reader sends reaches the editor under its question and, once approved, the record', async ({ page, context, browser }) => {
  const quote = `The ferry should be free, and I will vote to make it so. (${Date.now()})`
  const sourceTitle = `Harbor Ledger: Sato on the ferry ${Date.now()}`
  const person = '/q/free-ferry/bartholomew-sato'

  await page.goto(person)
  await expect(page.getByRole('heading', { name: 'Bartholomew Sato' })).toBeVisible()
  await expect(page.getByText(quote)).toHaveCount(0)
  // Signed out, the button says it signs in first, and once signed in the form opens.
  await expect(page.getByRole('button', { name: 'Add to the record', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Sign in to add to the record' }).click()
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Sign in to add to the record' })).toBeVisible()
  await signInWithCode(page, `sender-${Date.now()}@example.org`)
  const dialog = page.getByRole('dialog').filter({ hasText: 'It counts on this page at once' })
  await dialog.getByLabel('What did Bartholomew Sato say or do?').fill(quote)
  await dialog.getByLabel('Link to the source').fill(`https://example.com/harbor-ledger/sato-${Date.now()}`)
  await dialog.getByLabel('Source name').fill(sourceTitle)
  await dialog.getByLabel('Date it happened').fill('2026-11-12')
  await dialog.getByLabel('What it shows').selectOption('aligned')
  await dialog.getByLabel('Anything the editor should know?').fill('Third paragraph.')
  await dialog.getByRole('button', { name: 'Send for review' }).click()
  await expect(dialog.getByText('Thank you. It is on the record as your reading, and an editor will check it.')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeVisible()
  const address = (await dialog.getByText(/\/news\?proposal=/).textContent())!
  await dialog.getByRole('button', { name: 'Done' }).click()
  // It counts at once as the reader's own reading, marked as not checked.
  const onRecord = page.getByRole('listitem').filter({ hasText: quote })
  await expect(onRecord).toBeVisible()
  await expect(onRecord.getByText('Not checked by an editor')).toBeVisible()
  // The source leads: its headline, its publication and who sent it in, then the words, then the date they were said.
  await expect(onRecord).toContainText(new RegExp(`^Supports${sourceTitle}\\s*↗\\s*example\\.com · sent in by a member.*Statement on Nov 12, 2026`, 's'))

  // The address the reader was given opens Latest on that report, already opened.
  const friend = await context.newPage()
  await friend.goto(address.slice(address.indexOf('/news')))
  const waiting = friend.getByRole('article', { name: `Not checked yet: ${sourceTitle}` })
  await expect(waiting.getByText('Can you review this?')).toBeVisible()
  await expect(waiting.getByText(quote)).toBeVisible()

  // The person who sent it is a member, and the review queue is for editors.
  const sender = await context.newPage()
  await sender.goto('/news/review')
  await expect(sender.getByRole('heading', { name: 'Editors only' })).toBeVisible()
  await expect(sender.getByRole('heading', { name: 'Review queue' })).toHaveCount(0)
  await sender.close()
  const editor = await editorPage(browser)
  await editor.goto('/q/free-ferry/review')
  await expect(editor.getByRole('heading', { name: 'Review Fare-free ferry' })).toBeVisible()
  await expect(editor.getByRole('article').first()).toBeVisible()

  const upNext = editor.getByRole('button').filter({ hasText: sourceTitle })
  if (await upNext.count()) await upNext.click()
  await expect(editor.getByRole('heading', { name: sourceTitle })).toBeVisible()
  await expect(editor.getByText('Reader’s note: Third paragraph.')).toBeVisible()
  const entry = editor.getByRole('region', { name: 'Bartholomew Sato' })
  await expect(entry.getByRole('heading', { name: 'Bartholomew Sato' })).toBeVisible()
  await expect(entry.getByText('Reader’s words, not checked against the source')).toBeVisible()
  await expect(entry.getByText(quote)).toBeVisible()
  // The reader's answer and the usual weight for words are filled in.
  await expect(entry.getByRole('slider', { name: 'Which way does it point?' })).toHaveAttribute('aria-valuetext', 'Supports')
  await expect(entry.getByRole('slider', { name: 'How much does it count?' })).toHaveAttribute('aria-valuetext', 'Clear')
  await expect(entry.getByText('their first entry')).toBeVisible()
  await editor.getByRole('button', { name: /Publish 1 person/ }).click()
  await expect(editor.getByRole('status')).toContainText(`Published 1 person from “${sourceTitle}”.`)
  await expect(editor.getByRole('heading', { name: sourceTitle })).toHaveCount(0)

  // Once it is reviewed, the address says so instead of pointing at nothing.
  await friend.reload()
  await expect(friend.getByRole('status').filter({ hasText: 'An editor has reviewed the report that link was for.' })).toBeVisible()

  // The reader's page updates without a reload: the editors' reading has taken over.
  await expect(onRecord.getByText('Not checked by an editor')).toHaveCount(0)
  await expect(page.getByText('Nothing on file.')).toHaveCount(0)
  await expect(page.locator('section.card').getByText(standingLabel('aligned', { kind: 'position', act_label: null, support_label: null, oppose_label: null, verb: 'support' }), { exact: true })).toBeVisible()
})

const insertReviews = (rows: string[]) => query(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, alignment, weight, based_on, created_at, updated_at) VALUES ${rows.join(', ')}`)

// The rows a news search run queues for a model-read article, written through
// the editor's party endpoint since no model runs in tests.
async function queueModelRead(
  request: APIRequestContext,
  item: { decider_id: string; quote: string; passage: string; reading: string; weight: string; kind: string; question_id?: string },
  sourceTitle: string,
  dated: { published_on: string | null; published_on_from: string | null } = { published_on: null, published_on_from: null },
  // Collects the review's row instead of writing it, for a caller that queues many and writes them at once.
  reviewRows?: string[],
) {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
  const now = TODAY.toISOString()
  const ids = { source: `src-${stamp}`, proposal: `prop-${stamp}`, item: `item-${stamp}`, act: `act-${stamp}` }
  const { decider_id, quote, passage, reading, weight, kind, question_id = 'free-ferry' } = item
  const write = await partyWrite(request, [
    { channel: 'sources', ops: [{ type: 'insert', value: { id: ids.source, url: `https://example.com/harbor-ledger/model-${stamp}`, title: sourceTitle, publisher: null, ...dated, kind: null, archive_url: null, stored_copy: null, created_at: now } }] },
    { channel: 'acts', ops: [{ type: 'insert', value: { id: ids.act, decider_id, kind, occurred_on: '2026-11-15', body: quote, primary_source_id: null, withdrawn_on: null, created_at: now } }] },
    { channel: 'reports', ops: [{ type: 'insert', value: { id: `rep-${stamp}`, source_id: ids.source, act_id: ids.act, excerpt: null, passage, created_at: now } }] },
    { channel: 'proposals', ops: [{ type: 'insert', value: { id: ids.proposal, source_id: ids.source, origin: 'model', submitted_by: NEWS_READER_ID, status: 'pending', unread: null, created_at: now, reviewed_at: null } }] },
    { channel: 'proposal_items', ops: [{ type: 'insert', value: { id: ids.item, proposal_id: ids.proposal, sort: 0, decider_id, question_id, act_id: ids.act, excerpt: null } }] },
    {
      channel: 'proposal_notes',
      ops: [
        { type: 'insert', value: { id: `note-${stamp}`, proposal_id: ids.proposal, proposal_item_id: null, kind: 'submitter', body: 'Read by a test model.', created_at: now } },
        { type: 'insert', value: { id: `note-item-${stamp}`, proposal_id: ids.proposal, proposal_item_id: ids.item, kind: 'submitter', body: "Model's reason: He says how he will vote.", created_at: now } },
      ],
    },
    { channel: 'proposal_contexts', ops: [{ type: 'insert', value: { id: ids.item, proposal_id: ids.proposal, proposal_item_id: ids.item, before: 'The council takes up the amendment on December 2.', after: 'The fiscal note is due before the vote.' } }] },
  ])
  expect(write.ok()).toBe(true)
  // Only a review's author writes it through the room, so the news reader's is put in directly.
  const reviewRow = `('rv-${stamp}', '${NEWS_READER_ID}', '${ids.act}', '${question_id}', '${reading}', '${weight}', NULL, '${now}', '${now}')`
  if (reviewRows) reviewRows.push(reviewRow)
  else insertReviews([reviewRow])
  return ids
}

// Turns the list of what is waiting from its first page to the one that holds a proposal, and returns its row there.
async function rowInList(page: Page, sourceTitle: string) {
  const row = page.getByRole('complementary').getByRole('button').filter({ hasText: sourceTitle })
  const turn = (name: string) => page.getByRole('navigation', { name: 'Pages of what is waiting' }).getByRole('button', { name })
  const canTurn = async (name: string) => (await turn(name).count()) > 0 && (await turn(name).isEnabled())
  while (!(await row.count()) && (await canTurn('Previous'))) await turn('Previous').click()
  while (!(await row.count()) && (await canTurn('Next'))) await turn('Next').click()
  return row
}

// Opens a waiting proposal: it is the open card already, or in the list beside it, on whichever page.
async function openCard(page: Page, sourceTitle: string) {
  await signInAsEditor(page)
  await page.goto('/q/free-ferry/review')
  await openFromList(page, sourceTitle)
}

async function openFromList(page: Page, sourceTitle: string) {
  const heading = page.getByRole('heading', { name: sourceTitle })
  await expect(page.getByRole('article').first()).toBeVisible()
  if (!(await heading.count())) await (await rowInList(page, sourceTitle)).click()
  await expect(heading).toBeVisible()
}

test('an entry read by a model shows its words marked in the passage, opens the wider passage over that entry, and publishes a reading on a smaller step too', async ({ page, request }) => {
  const quote = 'I will vote to make the ferry free, and I will say so at every stop.'
  const sourceTitle = `Sato on the ferry ${Date.now()}`
  await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: `Sato was plain about it. ${quote} He spoke at the dock.`, reading: 'aligned', weight: 'clear', kind: 'says' }, sourceTitle)

  await openCard(page, sourceTitle)
  await expect(page.getByText('Read by a model on')).toBeVisible()
  await expect(page.getByText('Note: Read by a test model.')).toBeVisible()
  const entry = page.getByRole('region', { name: 'Bartholomew Sato' })
  await expect(entry.locator('mark').first()).toHaveText(quote)
  await expect(entry.getByText('Sato was plain about it.').first()).toBeVisible()
  await expect(entry.getByText("Model's reason: He says how he will vote.")).toBeVisible()

  // The dialog belongs to the entry, and holds the text either side that only signed-in people are sent.
  await entry.getByText('Read the wider passage').click()
  const dialog = entry.getByRole('dialog', { name: 'The passage, for Bartholomew Sato' })
  await expect(dialog.getByText('The council takes up the amendment on December 2.')).toBeVisible()
  await expect(dialog.getByText('We publish this passage')).toBeVisible()
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  await expect(dialog).toBeHidden()

  // The model's note is its own, not the editor's note on the entry.
  await entry.getByRole('button', { name: 'Add a note' }).click()
  await expect(entry.getByLabel(/Note on Bartholomew Sato/)).toHaveValue('')

  await entry.getByRole('button', { name: 'Related proposals' }).click()
  await entry.getByRole('radiogroup', { name: 'Free for city card holders: which way it points' }).getByRole('radio', { name: 'Probably supports' }).click()
  await expect(entry.getByText('first reading there')).toBeVisible()

  await entry.getByRole('button', { name: 'Dismiss' }).click()
  await expect(entry.getByText('dismissed, not published')).toBeVisible()
  await expect(page.getByRole('button', { name: /Nothing left to publish/ })).toBeVisible()
  await entry.getByRole('button', { name: 'Undo' }).click()

  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  await expect(page.getByRole('status')).toContainText('Published 1 person')

  // The passage is published with the words marked, and the act is read on both questions.
  await page.goto('/news?question=free-ferry-card')
  const story = page.getByRole('article', { name: sourceTitle })
  await expect(story.locator('mark')).toHaveText(quote)
  await expect(story.getByText('Sato was plain about it.')).toBeVisible()
  await expect(story.getByText('a ferry that is free for city card holders only')).toBeVisible()
  await expect(story.getByText('a fare-free harbor ferry')).toBeVisible()
})

test('an old article leads with its publish date on the card, in the queue and on Latest, with the read date after it', async ({ page, request }) => {
  const quote = 'I have backed a free ferry since the day I took office.'
  const sourceTitle = `Sato on the ferry, from the archive ${Date.now()}`
  const other = `Sato on the ferry, undated ${Date.now()}`
  const old = await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: quote, reading: 'aligned', weight: 'clear', kind: 'says' }, sourceTitle, { published_on: '2018-07-19', published_on_from: 'page' })
  const undated = await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote: `${quote} Still.`, passage: `${quote} Still.`, reading: 'aligned', weight: 'clear', kind: 'says' }, other)

  await openCard(page, sourceTitle)
  const card = page.getByRole('article', { name: sourceTitle })
  // The article's own heading. Entries already on the record, further down the card, show their own dates.
  const heading = card.locator('> header')
  const published = heading.getByTestId('published')
  await expect(published).toHaveText('Published Jul 19, 2018')
  await expect(heading.getByText('8 years ago', { exact: true })).toBeVisible()
  await expect(card.getByText('from the page', { exact: true })).toBeVisible()
  // The read date is there, below the publish date.
  const read = card.getByText('Read by a model on Nov 19, 2026')
  await expect(read).toBeVisible()
  expect((await published.boundingBox())!.y).toBeLessThan((await read.boundingBox())!.y)
  await expect(page.getByRole('complementary').getByRole('button').filter({ hasText: sourceTitle })).toContainText('Published Jul 19, 2018 · 8 years ago')
  await expect(page.getByRole('complementary').getByRole('button').filter({ hasText: other })).toContainText('Publish date not known')

  await page.goto(`/news?proposal=${old.proposal}`)
  const waiting = page.getByRole('article', { name: `Not checked yet: ${sourceTitle}` })
  await expect(waiting.getByTestId('published')).toHaveText('Published Jul 19, 2018 · 8 years ago')
  await expect(waiting.getByText('Published Jul 19, 2018. Read from the article by a model on Nov 19, 2026.')).toBeVisible()
  await expect(waiting).toContainText('It counts toward positions now')
  await page.goto(`/news?proposal=${undated.proposal}`)
  const undatedStory = page.getByRole('article', { name: `Not checked yet: ${other}` })
  await expect(undatedStory.getByTestId('published')).toHaveText('Publish date not known')
  // For an editor the story leads to its own card, though the other one is ahead of it in the queue.
  await undatedStory.getByRole('link', { name: `Review ${other}` }).click()
  await expect(page).toHaveURL(`/q/free-ferry/review?proposal=${undated.proposal}`)
  await expect(page.getByRole('article', { name: other })).toBeVisible()
  // The address is enough on its own, as in a new tab.
  await page.reload()
  await expect(page.getByRole('article', { name: other })).toBeVisible()
  await page.goto('/q/free-ferry/review?proposal=gone')
  await expect(page.getByRole('status').filter({ hasText: 'The proposal this link is for is not waiting here.' })).toBeVisible()
})

test('an editor sets the publish date of an undated article on the card, and it is saved when the card is published', async ({ page, request }) => {
  const quote = 'The ferry should cost nothing, and I will vote that way.'
  const sourceTitle = `Sato on the ferry, date set by hand ${Date.now()}`
  const ids = await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: quote, reading: 'aligned', weight: 'clear', kind: 'says' }, sourceTitle)

  await openCard(page, sourceTitle)
  const card = page.getByRole('article', { name: sourceTitle })
  // The article's own heading. Entries already on the record, further down the card, show their own dates.
  const heading = card.locator('> header')
  await expect(heading.getByTestId('published')).toHaveText('Publish date not known')
  await expect(heading.getByText(/ ago$/)).toHaveCount(0)
  await card.getByText('Set the date').click()
  // The queue's single-key shortcuts are letters, and none of them works from the date box.
  const publishDate = card.getByLabel('Publish date')
  await publishDate.pressSequentially('kjra')
  await expect(publishDate).toHaveValue('kjra')
  await expect(heading.getByTestId('published')).toHaveText('Publish date not known')
  await publishDate.fill('')
  await publishDate.pressSequentially('1/2/2025')
  await publishDate.press('Enter')
  await expect(heading.getByTestId('published')).toHaveText('Published Jan 2, 2025')
  await expect(card.getByText('set by an editor')).toBeVisible()
  await expect(heading.getByText('1 year ago', { exact: true })).toBeVisible()
  // Not written until the card is.
  expect(query(`SELECT published_on, published_on_from FROM sources WHERE id = '${ids.source}'`)).toEqual([{ published_on: null, published_on_from: null }])

  // An act's date that is not a day holds the card back, rather than publishing the act undated.
  const entry = page.getByRole('region', { name: 'Bartholomew Sato' })
  await entry.getByRole('button', { name: 'Change', exact: true }).click()
  await entry.getByLabel('Date it happened').fill('15/11/2026')
  await entry.getByLabel('Kind').focus()
  await expect(entry.getByText('Not a day. Type it as MM/DD/YYYY.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Publish needs a valid date' })).toBeDisabled()
  await entry.getByLabel('Date it happened').fill('11/14/2026')

  // Later than every other story the flows publish at TODAY, so it is first on Latest.
  await page.clock.setFixedTime(new Date(TODAY.getTime() + 60 * 60 * 1000))
  await entry.getByLabel('Kind').focus()
  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  await expect(page.getByRole('status')).toContainText('Published 1 person')
  await expect.poll(() => query(`SELECT occurred_on FROM acts WHERE id = '${ids.act}'`)).toEqual([{ occurred_on: '2026-11-14' }])
  await expect.poll(() => query(`SELECT published_on, published_on_from FROM sources WHERE id = '${ids.source}'`)).toEqual([{ published_on: '2025-01-02', published_on_from: 'editor' }])

  await page.goto('/news?question=free-ferry')
  const story = page.getByRole('article', { name: sourceTitle })
  await expect(story.getByTestId('published')).toHaveText('Published Jan 2, 2025 · 1 year ago')
})

test('a reading across from a position editors set makes a decision card, and lifting the position shows what the record works out to', async ({ page, request }) => {
  const sourceTitle = `Council minutes ${Date.now()}`
  await page.goto('/q/free-ferry/nadezhda-okafor')
  await expect(page.getByText(/Set by editors on/)).toBeVisible()

  await queueModelRead(request, { decider_id: 'demo-nadezhda-okafor', quote: 'Okafor voted to set the berth fee to zero', passage: 'Item 7. Okafor voted to set the berth fee to zero. Carried 4 to 3.', reading: 'against', weight: 'concrete', kind: 'does' }, sourceTitle)
  await openCard(page, sourceTitle)
  await expect(page.getByRole('heading', { name: 'A new action by Nadezhda Okafor contradicts our recorded position' })).toBeVisible()
  const decision = page.getByRole('radiogroup', { name: 'Our position' })
  await expect(decision.getByRole('radio', { name: /Keep our position: Supports/ })).toBeChecked()
  await expect(page.getByRole('button', { name: /Publish, keep “Supports”/ })).toBeVisible()
  // The note on lifting is not public, so it is not carried into the reason, which is.
  const lift = decision.getByRole('radio', { name: /Lift our position: Opposes/ })
  const liftNote = page.getByLabel('Note on lifting it (anyone signed in can read this)')
  await lift.click()
  await liftNote.fill('Ask the others first.')
  await decision.getByRole('radio', { name: /Keep our position/ }).click()
  await expect(page.getByLabel(/^Why we keep it/)).toHaveValue('')
  await lift.click()
  await expect(liftNote).toHaveValue('Ask the others first.')
  await page.getByRole('button', { name: /Publish, show “Opposes”/ }).click()
  await expect(page.getByRole('status')).toContainText('Published 1 person')

  await page.goto('/q/free-ferry/nadezhda-okafor')
  await expect(page.getByText('Okafor voted to set the berth fee to zero', { exact: true })).toBeVisible()
  await expect(page.getByText(/Set by editors on/)).toHaveCount(0)
  await expect(page.locator('section.card').getByText('Opposes', { exact: true }).first()).toBeVisible()
})

test('an entry can be published as a report of an act already on the record, read on the measure with the question it came on left out', async ({ page, request }) => {
  const sourceTitle = `Oyelaran again ${Date.now()}`
  const words = 'Oyelaran voted against sending the fare study on'
  await queueModelRead(request, { decider_id: 'demo-marguerite-oyelaran', quote: words, passage: `In June ${words}.`, reading: 'against', weight: 'concrete', kind: 'does' }, sourceTitle)
  const acts = () => query<{ n: number }>(`SELECT COUNT(*) AS n FROM acts WHERE decider_id = 'demo-marguerite-oyelaran'`)[0].n
  const before = acts()

  await openCard(page, sourceTitle)
  const entry = page.getByRole('region', { name: 'Marguerite Oyelaran' })
  await entry.getByRole('button', { name: 'Change' }).click()
  const onRecord = entry.getByLabel('Which action is this?').locator('option', { hasText: 'Voted no on advancing the fare study' })
  const chosen = (await onRecord.getAttribute('value'))!
  await entry.getByLabel('Which action is this?').selectOption(chosen)
  await expect(entry.getByText('an act already on the record')).toBeVisible()
  await expect(entry.getByLabel('Date it happened')).toBeDisabled()
  await expect(entry.getByLabel('Date it happened')).toHaveValue('06/09/2026')

  await entry.getByRole('button', { name: 'Related proposals' }).click()
  await entry.getByRole('radiogroup', { name: 'Ordinance 26-114: which way it points' }).getByRole('radio', { name: 'Opposes', exact: true }).click()
  await entry.getByRole('button', { name: 'Leave Fare-free ferry out' }).click()
  await expect(entry.getByText('Not read on Fare-free ferry')).toBeVisible()

  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  await expect(page.getByRole('status')).toContainText('Published 1 person')
  await expect.poll(acts).toBe(before)
  // The act that came in is marked as the one on the record, which the editor decides on the measure; they decide it says nothing on the question left out.
  const [cameIn] = query<{ act_id: string }>(`SELECT r.act_id FROM reports r JOIN sources s ON s.id = r.source_id WHERE s.title = '${sourceTitle}'`)
  expect(query(`SELECT same_as_id FROM same_acts WHERE act_id = '${cameIn.act_id}'`)).toEqual([{ same_as_id: chosen }])
  expect(query(`SELECT act_id, question_id, alignment FROM decisions WHERE decided_by = '${editorId()}' AND act_id IN ('${chosen}', '${cameIn.act_id}') ORDER BY question_id`)).toEqual([
    { act_id: cameIn.act_id, question_id: 'free-ferry', alignment: null },
    { act_id: chosen, question_id: 'free-ferry-ord-26-114', alignment: 'against' },
  ])
})

test('a review card offers a closed question beside the open ones, marked as closed, and no archived one', async ({ page, request }) => {
  const stamp = Date.now()
  const [ordinance] = query<Record<string, unknown>>(`SELECT * FROM questions WHERE id = 'free-ferry-ord-26-114'`)
  const measure = (name: string, over: Record<string, unknown>) => ({ ...ordinance, is_hot: false, against_parent: false, id: `${name}-${stamp}`, slug: `${name}-${stamp}`, short_title: `${name} ${stamp}`, ...over })
  const rows = [measure('Closed', { status: 'lapsed', closed_on: '2026-10-30' }), measure('Shelved', { archived_at: '2026-10-30T00:00:00.000Z' })]
  const made = await partyWrite(request, [insert('questions', rows)])
  expect(made.ok(), await made.text()).toBe(true)
  try {
    const sourceTitle = `Sato on the old ordinance ${stamp}`
    const quote = 'I was for the old ordinance.'
    await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: `Sato said: ${quote}`, reading: 'aligned', weight: 'clear', kind: 'says' }, sourceTitle)
    await openCard(page, sourceTitle)
    const entry = page.getByRole('region', { name: 'Bartholomew Sato' })
    await entry.getByRole('button', { name: 'Related proposals' }).click()
    await expect(entry.getByRole('radiogroup', { name: `Closed ${stamp}: which way it points` })).toBeVisible()
    await expect(entry.getByText(`Closed ${stamp} Lapsed Oct 30, 2026`)).toBeVisible()
    await expect(entry.getByText('Lapsed')).toHaveCount(1)
    await expect(entry.getByText(`Shelved ${stamp}`)).toHaveCount(0)
  } finally {
    await partyWrite(request, [{ channel: 'questions', ops: rows.map((value) => ({ type: 'delete', value })) }])
  }
})

test('an editor adds a person by typing part of their name or seat and choosing with the keyboard, and what they publish is about that person', async ({ page, request }) => {
  const sourceTitle = `Sato and a colleague ${Date.now()}`
  const words = `She said the same at the dock ${Date.now()}.`
  await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote: 'I am for a free ferry.', passage: 'At the dock he said: I am for a free ferry.', reading: 'aligned', weight: 'clear', kind: 'says' }, sourceTitle)
  await openCard(page, sourceTitle)
  await page.getByRole('button', { name: 'Add another person' }).click()

  const picker = page.getByRole('region', { name: 'Another person' }).getByRole('combobox', { name: 'Person' })
  const options = page.getByRole('listbox').getByRole('option')
  await picker.click()
  await expect(picker).toHaveAttribute('aria-expanded', 'true')
  const everyone = await options.count()
  expect(everyone).toBeGreaterThan(3)

  await picker.pressSequentially('no such person')
  await expect(page.getByText('No one here matches that.')).toBeVisible()
  await picker.fill('ward 2')
  await expect(options).toHaveText(['Ikenna VasquezWard 2 · Harbor Forward'])
  await picker.fill('')
  await expect(options).toHaveCount(everyone)
  await picker.pressSequentially('OYEL')
  await expect(options).toHaveText([/^Marguerite Oyelaran/])
  await expect(picker).toHaveAttribute('aria-activedescendant', (await options.first().getAttribute('id'))!)
  await picker.press('Enter')

  const added = page.getByRole('region', { name: 'Marguerite Oyelaran' })
  await expect(added.getByRole('heading', { name: 'Marguerite Oyelaran' })).toBeVisible()
  const change = added.getByRole('button', { name: 'Change the person' })
  await expect(change).toBeFocused()

  // Escape leaves the person as they were, however much was typed.
  await change.press('Enter')
  const again = added.getByRole('combobox', { name: 'Person' })
  await again.click()
  await expect(options).toHaveCount(everyone)
  await again.fill('')
  await again.pressSequentially('ikenna')
  await expect(options).toHaveCount(1)
  await again.press('Escape')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(again).toHaveValue('Marguerite Oyelaran')
  await again.press('Escape')
  await expect(again).toHaveValue('Marguerite Oyelaran')
  await change.click()

  await added.getByRole('button', { name: /type them instead/ }).click()
  await added.getByLabel('The words, from the source').fill(words)
  await page.getByRole('button', { name: /Publish 2 people/ }).click()
  await expect(page.getByRole('status')).toContainText('Published 2 people')
  await expect.poll(() => query(`SELECT decider_id FROM acts WHERE body = '${words}'`)).toEqual([{ decider_id: 'demo-marguerite-oyelaran' }])
})

test('letters typed to find a person are not taken as the review queue’s shortcuts', async ({ page, request }) => {
  const sourceTitle = `Sato and someone else ${Date.now()}`
  const { proposal } = await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote: 'I am for a free ferry.', passage: 'I am for a free ferry.', reading: 'aligned', weight: 'clear', kind: 'says' }, sourceTitle)
  await openCard(page, sourceTitle)
  await page.getByRole('button', { name: 'Add another person' }).click()
  const picker = page.getByRole('region', { name: 'Another person' }).getByRole('combobox', { name: 'Person' })
  await picker.click()
  await page.keyboard.type('r')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.type('ojka')
  await expect(picker).toHaveValue('rojka')
  // The rest of the page is hidden from screen readers, and so from getByRole, while the list is open.
  await picker.press('Escape')
  await expect(page.getByRole('heading', { name: sourceTitle })).toBeVisible()
  expect(page.context().pages()).toHaveLength(1)
  expect(query(`SELECT status FROM proposals WHERE id = '${proposal}'`)).toEqual([{ status: 'pending' }])
  // The same key outside the box does ask whether to dismiss the card.
  const confirm = page.getByRole('group', { name: 'Dismiss this card' })
  await expect(confirm).toHaveCount(0)
  await picker.blur()
  await page.keyboard.press('r')
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: 'Dismiss' }).click()
  await expect(page.getByRole('heading', { name: sourceTitle })).toHaveCount(0)
})

test('a card whose publish fails comes back as the editor left it', async ({ page, request }) => {
  const sourceTitle = `Sato once more ${Date.now()}`
  const quote = 'I have not changed my mind about the ferry.'
  await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: `Sato said: ${quote}`, reading: 'aligned', weight: 'clear', kind: 'says' }, sourceTitle)
  await openCard(page, sourceTitle)
  const entry = page.getByRole('region', { name: 'Bartholomew Sato' })
  await entry.getByRole('slider', { name: 'Which way does it point?' }).fill('2')
  await entry.getByRole('button', { name: 'Add a note' }).click()
  await entry.getByLabel('Note on Bartholomew Sato (anyone signed in can read this)').fill('Checked against the recording.')

  // The editor's writes go by POST to the party endpoint.
  await page.route('**/parties/tracker/**', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()))
  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  await expect(page.getByText(/^Not saved:/)).toBeVisible()
  await expect(page.getByRole('heading', { name: sourceTitle })).toBeVisible()
  await expect(entry.getByRole('slider', { name: 'Which way does it point?' })).toHaveAttribute('aria-valuetext', 'Mixed')
  await entry.getByRole('button', { name: /the note/ }).click()
  await expect(entry.getByLabel(/Note on Bartholomew Sato/)).toHaveValue('Checked against the recording.')
  expect(query(`SELECT status FROM proposals p JOIN sources s ON s.id = p.source_id WHERE s.title = '${sourceTitle}'`)).toEqual([{ status: 'pending' }])

  // With the connection back, the same card publishes what the editor had set.
  await page.unroute('**/parties/tracker/**')
  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  await expect(page.getByRole('status')).toContainText('Published 1 person')
  await expect.poll(() => query(`SELECT rd.alignment FROM reports r JOIN sources s ON s.id = r.source_id JOIN decisions rd ON rd.act_id = r.act_id AND rd.decided_by = '${editorId()}' WHERE s.title = '${sourceTitle}'`)).toEqual([{ alignment: 'mixed' }])
})

const statusOf = (proposalId: string) => query<{ status: string }>(`SELECT status FROM proposals WHERE id = '${proposalId}'`)[0].status

// Takes a card a flow leaves waiting off the queue, which later flows page through.
const setAside = async (request: APIRequestContext, proposalId: string) =>
  expect((await partyWrite(request, [{ channel: 'proposals', ops: [{ type: 'update', value: { id: proposalId, status: 'reviewed', reviewed_at: TODAY.toISOString() } }] }])).ok()).toBe(true)

// Requests signed in as an editor who is not the flows' own.
async function otherEditor(browser: Browser, origin: string): Promise<APIRequestContext> {
  const { request } = await browser.newContext({ extraHTTPHeaders: { origin } })
  const email = `other-editor-${Date.now()}@example.org`
  expect((await request.post('/api/auth/email-otp/send-verification-otp', { data: { email, type: 'sign-in' } })).ok()).toBe(true)
  expect((await request.post('/api/auth/sign-in/email-otp', { data: { email, otp: codeFor(email) } })).ok()).toBe(true)
  query(`UPDATE auth_users SET role = 'editor' WHERE email = '${email}'`)
  return request
}

const isPartyPost = (request: Request) => request.method() === 'POST' && request.url().includes('/parties/tracker/')

test('a card published just before the editor goes to another page is saved, and its act is checked', async ({ browser, request }) => {
  // A page with a running clock: on a fixed one, the queue's reads are never dropped after the page is left.
  const page = await editorPage(browser)
  const quote = `The ferry has to be free by spring. (${Date.now()})`
  const sourceTitle = `Sato before lunch ${Date.now()}`
  const ids = await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: quote, reading: 'aligned', weight: 'clear', kind: 'says' }, sourceTitle)
  await openCard(page, sourceTitle)

  // The write reaches the room only once the queue is gone and what it read has been let go.
  let letGo = () => {}
  const held = new Promise<void>((resolve) => (letGo = resolve))
  await page.route('**/parties/tracker/**', async (route) => {
    if (isPartyPost(route.request())) await held
    await route.continue()
  })
  // The browser asks only on a page someone has clicked on.
  await page.getByLabel('Article review note (anyone signed in can read this)').click()
  // Both clicks in one go, so the card has no time to leave.
  await page.evaluate(`
    document.getElementById('approve').click()
    document.querySelector('nav[aria-label="Editors"] a[href="/admin/bodies"]').click()
  `)
  await expect(page).toHaveURL(/\/admin\/bodies$/)
  await expect(page.getByRole('heading', { name: 'Bodies', level: 1 })).toBeVisible()
  await page.waitForTimeout(500)
  letGo()
  await expect.poll(() => statusOf(ids.proposal)).toBe('reviewed')
  expect(query(`SELECT alignment, decided_by FROM decisions WHERE act_id = '${ids.act}'`)).toEqual([{ alignment: 'aligned', decided_by: editorId() }])

  // The write is confirmed though the queue is not open, so the tab closes without asking.
  const outcome = Promise.race([page.waitForEvent('close').then(() => 'closed'), page.waitForEvent('dialog').then(() => 'asked to stay')])
  await page.close({ runBeforeUnload: true })
  expect(await outcome).toBe('closed')

  const other = await editorPage(browser)
  await other.goto('/q/free-ferry/bartholomew-sato')
  await expect(other.locator(`#act-${ids.act}`).getByTestId('reviewed-by').locator('summary')).toHaveText(/^Checked by an editor/)
})

test('a card that could not be saved comes back named in a message, and the next card can still be published', async ({ page, request }) => {
  const stamp = Date.now()
  const queued = (n: number) => queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote: `Ferry words ${stamp} ${n}.`, passage: `Ferry words ${stamp} ${n}.`, reading: 'aligned', weight: 'clear', kind: 'says' }, `Refused ${stamp} no. ${n}`)
  const [first, second, third] = [await queued(1), await queued(2), await queued(3)]
  await openCard(page, `Refused ${stamp} no. 1`)

  await page.route('**/parties/tracker/**', (route) => (isPartyPost(route.request()) && route.request().postData()?.includes(first.proposal) ? route.abort() : route.continue()))
  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  const message = page.getByRole('alert').filter({ hasText: `Not saved: “Refused ${stamp} no. 1”` })
  await expect(message).toBeVisible()
  await expect(page.getByRole('heading', { name: `Refused ${stamp} no. 1` })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Published 1 person' })).toHaveCount(0)

  await openFromList(page, `Refused ${stamp} no. 2`)
  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  await expect(page.getByRole('status')).toContainText(`Published 1 person from “Refused ${stamp} no. 2”`)
  await expect.poll(() => statusOf(second.proposal)).toBe('reviewed')
  // The first is still waiting, and the page still says so.
  await expect(message).toBeVisible()
  expect(statusOf(first.proposal)).toBe('pending')

  // With a later card not saved either, the message for each leads to its own card.
  await page.route('**/parties/tracker/**', (route) => (isPartyPost(route.request()) ? route.abort() : route.continue()))
  await openFromList(page, `Refused ${stamp} no. 3`)
  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  await expect(page.getByRole('alert').filter({ hasText: `“Refused ${stamp} no. 3”` })).toBeVisible()
  await page.getByRole('link', { name: 'All questions' }).click()
  await message.getByRole('link', { name: 'Open it' }).click()
  await expect(page.getByRole('heading', { name: `Refused ${stamp} no. 1` })).toBeVisible()

  // Once that card is saved, coming back to the same page of the history opens the one that still is not.
  await page.unrouteAll()
  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  await expect.poll(() => statusOf(first.proposal)).toBe('reviewed')
  await expect(message).toHaveCount(0)
  await page.getByRole('link', { name: 'All questions' }).click()
  await expect(page.getByRole('heading', { name: 'Review queue' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: `Refused ${stamp} no. 3` })).toBeVisible()
  await setAside(request, third.proposal)
})

test('a write still on its way holds the tab open, and if it fails after the editor has left the queue, the card is there with its work when they return', async ({ page, request, browser }) => {
  const sourceTitle = `Sato on a slow line ${Date.now()}`
  const quote = 'The ferry is a road, and roads are free.'
  const { proposal } = await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: quote, reading: 'aligned', weight: 'clear', kind: 'says' }, sourceTitle)
  await openCard(page, sourceTitle)
  await page.getByLabel(/^Article review note/).fill('Heard it myself.')

  let failWrite = () => {}
  const held = new Promise<void>((resolve) => (failWrite = resolve))
  await page.route('**/parties/tracker/**', async (route) => {
    if (!isPartyPost(route.request())) return route.continue()
    await held
    await route.abort()
  })
  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  await page.getByRole('navigation', { name: 'Editors' }).getByRole('link', { name: 'Bodies' }).click()
  await expect(page).toHaveURL(/\/admin\/bodies$/)

  const askedToStay = async () => {
    const asked = page.waitForEvent('dialog')
    await page.close({ runBeforeUnload: true })
    const dialog = await asked
    expect(dialog.type()).toBe('beforeunload')
    await dialog.dismiss()
  }
  await askedToStay()

  failWrite()
  // The message is on the list of questions, and leads to the card.
  await page.getByRole('navigation', { name: 'Editors' }).getByRole('link', { name: 'Review' }).click()
  await page.getByRole('alert').filter({ hasText: `Not saved: “${sourceTitle}”` }).getByRole('link', { name: 'Open it' }).click()
  await expect(page).toHaveURL(/\/q\/free-ferry\/review$/)
  await expect(page.getByRole('alert').filter({ hasText: `Not saved: “${sourceTitle}”` })).toBeVisible()
  await expect(page.getByRole('heading', { name: sourceTitle })).toBeVisible()
  await expect(page.getByLabel(/^Article review note/)).toHaveValue('Heard it myself.')

  // What the editor changes on it now is kept over another visit elsewhere too.
  await page.getByLabel(/^Article review note/).fill('Heard it again.')
  await page.getByRole('navigation', { name: 'Editors' }).getByRole('link', { name: 'Bodies' }).click()
  await expect(page).toHaveURL(/\/admin\/bodies$/)
  // The work is only in this tab, so closing it still asks.
  await askedToStay()
  await page.getByRole('navigation', { name: 'Editors' }).getByRole('link', { name: 'Review' }).click()
  await page.getByRole('alert').filter({ hasText: `Not saved: “${sourceTitle}”` }).getByRole('link', { name: 'Open it' }).click()
  await expect(page.getByLabel(/^Article review note/)).toHaveValue('Heard it again.')

  // Another editor reviews it first: it leaves the queue, and the message says why this one was not saved.
  const other = await otherEditor(browser, new URL(page.url()).origin)
  const taken = await other.post('/parties/tracker/main?proto=party-db', { data: [{ channel: 'proposals', ops: [{ type: 'update', value: { id: proposal, status: 'reviewed', reviewed_at: new Date().toISOString() } }] }] })
  expect(taken.ok()).toBe(true)
  const overtaken = page.getByRole('alert').filter({ hasText: `Not saved: “${sourceTitle}”. Another editor reviewed it first.` })
  await expect(overtaken).toBeVisible()
  await overtaken.getByRole('button', { name: 'Close' }).click()
  await expect(overtaken).toHaveCount(0)

  // Its reviewed card shows what the other editor left, and not the work begun here.
  await page.getByRole('button', { name: /^\d+ reviewed$/ }).click()
  await page.getByRole('complementary').getByRole('button').filter({ hasText: sourceTitle }).click()
  await expect(page.getByRole('heading', { name: sourceTitle })).toBeVisible()
  await expect(page.getByLabel(/^Article review note/)).toBeDisabled()
  await expect(page.getByLabel(/^Article review note/)).toHaveValue('')
})

test('R asks before it dismisses a card', async ({ page, request }) => {
  const sourceTitle = `Dismissed by key ${Date.now()}`
  const quote = 'I came by ferry.'
  const ids = await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: quote, reading: 'mixed', weight: 'passing', kind: 'says' }, sourceTitle)
  const confirm = page.getByRole('group', { name: 'Dismiss this card' })
  await openCard(page, sourceTitle)

  await page.keyboard.press('r')
  await expect(confirm).toContainText('Dismiss this card?')
  // Neither key answers the question.
  await page.keyboard.press('r')
  await page.keyboard.press('a')
  await expect(confirm).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(confirm).toHaveCount(0)
  await expect(page.getByRole('heading', { name: sourceTitle })).toBeVisible()
  expect(statusOf(ids.proposal)).toBe('pending')

  await page.keyboard.press('r')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status')).toContainText(`Dismissed “${sourceTitle}”`)
  await expect.poll(() => statusOf(ids.proposal)).toBe('reviewed')
  expect(query(`SELECT alignment FROM decisions WHERE act_id = '${ids.act}'`)).toEqual([{ alignment: null }])
})

test('"Dismiss all" asks first, and pressing A twice publishes one card', async ({ page, request }) => {
  const stamp = Date.now()
  const queued = (n: number) => queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote: `Keyed words ${stamp} ${n}.`, passage: `Keyed words ${stamp} ${n}.`, reading: 'aligned', weight: 'clear', kind: 'says' }, `By keyboard ${stamp} no. ${n}`)
  const { proposal } = await queued(1)
  const next = await queued(2)
  await openCard(page, `By keyboard ${stamp} no. 1`)

  await page.getByRole('button', { name: 'Add another person' }).click()
  await page.getByRole('button', { name: /^Dismiss all/ }).click()
  const confirm = page.getByRole('group', { name: 'Dismiss this card' })
  await expect(confirm).toContainText('Dismiss all 2 entries?')
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('region', { name: /^(?!Bartholomew Sato)/ }).getByRole('button', { name: 'Dismiss' }).last().click()

  const toGo = page.getByRole('button', { name: /^\d+ to go$/ })
  const waiting = parseInt(await toGo.innerText())
  await page.keyboard.press('a')
  await page.keyboard.press('a')
  await expect(page.getByRole('status')).toContainText(`from “By keyboard ${stamp} no. 1”`)
  await expect(toGo).toHaveText(`${waiting - 1} to go`)
  await expect.poll(() => statusOf(proposal)).toBe('reviewed')
  await setAside(request, next.proposal)
})

// SQL for how many proposals have an item on a question or one under it, with a status that matches.
const proposalsOn = (questionId: string, status: string) =>
  `(SELECT COUNT(DISTINCT p.id) FROM proposals p JOIN proposal_items i ON i.proposal_id = p.id JOIN questions q ON q.id = i.question_id
    WHERE p.status ${status} AND (q.id = '${questionId}' OR q.parent_id = '${questionId}'))`

test('the list beside the open card pages through every proposal waiting on its question', async ({ page, request }) => {
  const stamp = Date.now()
  const title = (n: number) => `Paged ${stamp} no. ${String(n).padStart(2, '0')}`
  // More than two pages' worth, whatever earlier tests left waiting.
  const reviewRows: string[] = []
  for (let n = 1; n <= 26; n++) {
    await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote: `Words for paging ${stamp} ${n}.`, passage: `Words for paging ${stamp} ${n}.`, reading: 'aligned', weight: 'passing', kind: 'says' }, title(n), undefined, reviewRows)
  }
  insertReviews(reviewRows)
  await signInAsEditor(page)
  await page.goto('/q/free-ferry/review')
  const pages = page.getByRole('navigation', { name: 'Pages of what is waiting' })
  const waiting = query<{ n: number }>(`SELECT ${proposalsOn('free-ferry', `= 'pending'`)} AS n`)[0].n
  await expect(pages).toContainText(`1–12 of ${waiting}`)
  await expect(pages.getByRole('button', { name: 'Previous' })).toBeDisabled()

  // Every waiting proposal is on exactly one page of the list, the open card among them.
  await expect(page.getByRole('complementary').locator('button[aria-current="true"]')).toHaveCount(1)
  const seen = new Set<string>()
  const list = page.getByRole('complementary').getByRole('listitem')
  for (;;) {
    for (const text of await list.allTextContents()) seen.add(text)
    if (await pages.getByRole('button', { name: 'Next' }).isDisabled()) break
    await pages.getByRole('button', { name: 'Next' }).click()
  }
  expect(seen.size).toBe(waiting)
  await expect(pages).toContainText(`of ${waiting}`)

  // A card on a later page opens from there.
  const last = list.last()
  const lastTitle = (await last.textContent())!
  await last.getByRole('button').click()
  await expect(page.getByRole('article').getByRole('heading').first()).toContainText(lastTitle.match(/Paged \d+ no\. \d+/)![0])
})

test('each question has its own cards and its own count, with what is under it, and the queue’s old address for a question still leads to it', async ({ page, request }) => {
  const stamp = Date.now()
  const lead = (n: number, question_id: string) =>
    queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote: `Words for narrowing ${stamp} ${n}.`, passage: `Words for narrowing ${stamp} ${n}.`, reading: 'aligned', weight: 'passing', kind: 'says', question_id }, `Narrowed ${stamp} no. ${n}`)
  await Promise.all([lead(1, 'berth-fee'), lead(2, 'berth-fee'), lead(3, 'free-ferry-fiscal-note')])

  // Read in one query, since each one starts wrangler.
  const [counts] = query<{ berthFee: number; berthFeeReviewed: number; freeFerry: number; everything: number }>(
    `SELECT ${proposalsOn('berth-fee', `= 'pending'`)} AS berthFee, ${proposalsOn('berth-fee', `<> 'pending'`)} AS berthFeeReviewed,
      ${proposalsOn('free-ferry', `= 'pending'`)} AS freeFerry, (SELECT COUNT(*) FROM proposals WHERE status = 'pending') AS everything`,
  )

  await signInAsEditor(page)
  await expect(page.getByText(`${counts.everything} proposals waiting`)).toBeVisible()
  const questions = page.getByRole('list', { name: 'Questions to review' })
  const berth = questions.getByRole('link', { name: /^Cruise ship berth fee/ })
  await expect(berth).toContainText(`${counts.berthFee} waiting`)
  await expect(questions.getByRole('link', { name: /^Fare-free ferry/ })).toContainText(`${counts.freeFerry} waiting`)
  await expect(questions.getByRole('link', { name: /^Fiscal note/ })).toHaveCount(0)

  await berth.click()
  await expect(page).toHaveURL(/\/q\/berth-fee\/review$/)
  await expect(page.getByRole('navigation', { name: 'Editors' }).getByRole('link', { name: 'Review' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('main').getByRole('link', { name: 'Cruise ship berth fee' }).first()).toHaveAttribute('href', '/q/berth-fee')
  await expect(page.getByRole('button', { name: `${counts.berthFee} to go` })).toBeVisible()
  await expect(page.getByRole('button', { name: `${counts.berthFeeReviewed} reviewed` })).toBeVisible()
  const waiting = page.getByRole('complementary').getByRole('listitem')
  await expect(waiting).toHaveCount(counts.berthFee)
  for (const text of await waiting.allTextContents()) expect(text).not.toContain(`Narrowed ${stamp} no. 3`)
  await expect(waiting.filter({ hasText: `Narrowed ${stamp} no. 1` })).toBeVisible()

  // J and K stay inside the question.
  const isOpen = (row: Locator) => expect(row.getByRole('button')).toHaveAttribute('aria-current', 'true')
  await isOpen(waiting.first())
  for (let n = 1; n < counts.berthFee; n++) await page.keyboard.press('j')
  await isOpen(waiting.last())
  await page.keyboard.press('j')
  await isOpen(waiting.last())
  for (let n = 1; n < counts.berthFee; n++) await page.keyboard.press('k')
  await isOpen(waiting.first())

  // Work on a card is kept while the editor looks at another question.
  await page.getByLabel(/^Article review note/).fill(`Kept over a visit ${stamp}`)
  await page.getByRole('link', { name: 'All questions' }).click()
  await questions.getByRole('link', { name: /^Fare-free ferry/ }).click()
  await expect(page.getByRole('button', { name: `${counts.freeFerry} to go` })).toBeVisible()
  await page.getByRole('link', { name: 'All questions' }).click()
  await berth.click()
  await expect(page.getByLabel(/^Article review note/)).toHaveValue(`Kept over a visit ${stamp}`)

  // A sub-question is reviewed with the question it is under.
  await page.goto('/news/review?question=free-ferry')
  await expect(page).toHaveURL(/\/q\/free-ferry\/review$/)
  await expect(page.getByRole('button', { name: `${counts.freeFerry} to go` })).toBeVisible()
  await page.goto('/news/review?question=free-ferry-fiscal-note')
  await expect(page).toHaveURL(/\/q\/free-ferry\/review$/)
  await page.goto('/q/no-such-question/review')
  await expect(page.getByText('No question here.')).toBeVisible()
})

test('work on a card that two questions share is there when the editor goes straight from one question to the other', async ({ page, request }) => {
  const stamp = Date.now()
  const [ferry] = query<Record<string, unknown>>(`SELECT * FROM questions WHERE id = 'free-ferry'`)
  const [one, two] = ['Pier rail', 'Pier lamps'].map((name) => ({ ...ferry, is_hot: false, id: `${name}-${stamp}`.toLowerCase().replace(' ', '-'), slug: `${name}-${stamp}`.toLowerCase().replace(' ', '-'), title: name, short_title: `${name} ${stamp}`, description: null }))
  const made = await partyWrite(request, [insert('questions', [one, two])])
  expect(made.ok(), await made.text()).toBe(true)
  const quote = `The pier needs both. (${stamp})`
  const ids = await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: quote, reading: 'aligned', weight: 'clear', kind: 'says', question_id: one.id }, `Pier ${stamp}`)
  const statement = page.getByLabel('Which statement is this?').first()
  const shared = await partyWrite(request, [insert('proposal_items', [{ id: `item-two-${stamp}`, proposal_id: ids.proposal, sort: 1, decider_id: 'demo-bartholomew-sato', question_id: two.id, act_id: ids.act, excerpt: null }])])
  expect(shared.ok(), await shared.text()).toBe(true)

  await signInAsEditor(page)
  await page.getByRole('link', { name: new RegExp(`^${one.short_title}`) }).click()
  await expect(page.getByRole('heading', { name: `Pier ${stamp}` })).toBeVisible()
  await page.getByRole('link', { name: 'All questions' }).click()
  await page.getByRole('link', { name: new RegExp(`^${two.short_title}`) }).click()
  await page.getByLabel(/^Article review note/).fill('Said on the pier.')
  await page.evaluate('history.go(-2)')
  await expect(page.getByRole('heading', { name: `Review ${one.short_title}` })).toBeVisible()
  await expect(page.getByLabel(/^Article review note/)).toHaveValue('Said on the pier.')

  // The act is marked as the same as one on file while the editor is away, and what they began is then about that one.
  await page.getByRole('link', { name: 'All questions' }).click()
  const [onFile] = query<{ id: string }>(`SELECT id FROM acts WHERE decider_id = 'demo-bartholomew-sato' AND id NOT IN (SELECT act_id FROM same_acts) ORDER BY created_at LIMIT 1`)
  const marked = await partyWrite(request, [insert('same_acts', [{ act_id: ids.act, same_as_id: onFile.id, marked_by: editorId(), marked_at: TODAY.toISOString() }])])
  expect(marked.ok(), await marked.text()).toBe(true)
  await page.getByRole('link', { name: new RegExp(`^${one.short_title}`) }).click()
  await expect(page.getByLabel(/^Article review note/)).toHaveValue('Said on the pier.')
  await expect(statement).toHaveValue(onFile.id)

  // An editor who then chooses the statement as it came in keeps that choice.
  await statement.selectOption(ids.act)
  await page.getByRole('link', { name: 'All questions' }).click()
  await page.getByRole('link', { name: new RegExp(`^${one.short_title}`) }).click()
  await expect(page.getByLabel(/^Article review note/)).toHaveValue('Said on the pier.')
  await expect(statement).toHaveValue(ids.act)

  await statement.selectOption(onFile.id)
  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  await expect.poll(() => statusOf(ids.proposal)).toBe('reviewed')
  expect(query(`SELECT act_id FROM decisions WHERE question_id = '${one.id}' AND alignment IS NOT NULL`)).toEqual([{ act_id: onFile.id }])
})

test('names an editor gives a question’s two directions are used on its review card, its page and the person’s page', async ({ page, request }) => {
  const stamp = Date.now()
  const id = `reed-bed-${stamp}`
  const [ferry] = query<Record<string, unknown>>(`SELECT * FROM questions WHERE id = 'free-ferry'`)
  const made = await partyWrite(request, [insert('questions', [{ ...ferry, is_hot: false, id, slug: id, title: 'the reed bed', short_title: `Reed bed ${stamp}`, description: null }])])
  expect(made.ok(), await made.text()).toBe(true)

  await signInAsEditor(page)
  await page.goto(`/q/${id}/edit`)
  await page.getByLabel('In place of “Supports”').fill('Keep the reeds')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Name both directions, or leave both empty.')).toBeVisible()
  await page.getByLabel('In place of “Opposes”').fill('Clear the reeds')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect.poll(() => query(`SELECT support_label, oppose_label FROM questions WHERE id = '${id}'`)).toEqual([{ support_label: 'Keep the reeds', oppose_label: 'Clear the reeds' }])

  const quote = `The reeds are where the herons nest. (${stamp})`
  const { proposal } = await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: quote, reading: 'against', weight: 'clear', kind: 'says', question_id: id }, `Reeds ${stamp}`)
  await page.goto(`/news?proposal=${proposal}`)
  const waiting = page.getByRole('article', { name: `Not checked yet: Reeds ${stamp}` })
  await expect(waiting.getByRole('listitem').filter({ hasText: 'Claimed:' }).last()).toContainText('Clear the reeds·the reed bed')
  await waiting.getByRole('button', { name: 'Hide' }).click()
  await expect(waiting).toContainText('Bartholomew Sato at “Clear the reeds” · the reed bed')
  await page.goto(`/q/${id}/review`)
  const entry = page.getByRole('region', { name: 'Bartholomew Sato' })
  const direction = entry.getByRole('slider', { name: 'Which way does it point?' })
  await expect(direction).toHaveAttribute('aria-valuetext', 'Clear the reeds')
  await expect(entry.getByText('Then listed as Clear the reeds · the reed bed')).toBeVisible()
  await entry.getByRole('button', { name: 'Probably keep the reeds' }).click()
  await expect(direction).toHaveAttribute('aria-valuetext', 'Probably keep the reeds')
  await direction.press('ArrowLeft')
  await expect(entry.getByText('Then listed as Keep the reeds · the reed bed')).toBeVisible()
  // The page's keys work while a slider has the focus.
  await expect(direction).toBeFocused()
  await page.keyboard.press('a')
  await expect.poll(() => statusOf(proposal)).toBe('reviewed')
  expect(query(`SELECT alignment, weight FROM decisions WHERE question_id = '${id}'`)).toEqual([{ alignment: 'aligned', weight: 'clear' }])

  await page.goto(`/q/${id}`)
  await expect(page.getByRole('button', { name: /^Keep the reeds\s*1$/ })).toBeVisible()
  await expect(page.locator('figure').getByText('Keep the reeds', { exact: true })).toBeVisible()
  await page.goto('/p/bartholomew-sato')
  await expect(page.getByRole('listitem').filter({ has: page.getByRole('link', { name: `Reed bed ${stamp}`, exact: true }) })).toContainText('Keep the reeds')
  await page.goto(`/q/${id}/bartholomew-sato`)
  await expect(page.getByText('Keep the reeds', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Supports', { exact: true })).toHaveCount(0)
})

test('after the last card of a question the editor is told they are caught up and offered other questions, and a new card brings the queue back', async ({ page, request }) => {
  const stamp = Date.now()
  const id = `dock-lights-${stamp}`
  const shortName = `Dock lights ${stamp}`
  const [ferry] = query<Record<string, unknown>>(`SELECT * FROM questions WHERE id = 'free-ferry'`)
  const made = await partyWrite(request, [insert('questions', [{ ...ferry, is_hot: false, id, slug: id, title: 'lights on the dock at night', short_title: shortName, description: null }])])
  expect(made.ok(), await made.text()).toBe(true)
  const lead = (n: number, question_id = id) => {
    const quote = `The dock needs lights, for the ${n}th time. (${stamp})`
    return queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: quote, reading: 'aligned', weight: 'clear', kind: 'says', question_id }, `Lights ${stamp} no. ${n}`)
  }
  await lead(1)
  await lead(2)
  const elsewhere = await lead(3, 'berth-fee')

  await signInAsEditor(page)
  await page.getByRole('link', { name: new RegExp(`^${shortName}`) }).click()
  await expect(page.getByRole('button', { name: '2 to go' })).toBeVisible()
  await expect(page.getByRole('button', { name: '0 reviewed' })).toBeVisible()
  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  await expect(page.getByRole('status')).toContainText(`from “Lights ${stamp} no. 1”`)
  await expect(page.getByRole('button', { name: '1 reviewed' })).toBeVisible()
  await expect(page.getByRole('heading', { name: `Lights ${stamp} no. 2` })).toBeVisible()
  const caughtUp = page.getByRole('heading', { name: `You are caught up on ${shortName}.` })
  await expect(caughtUp).toHaveCount(0)
  await page.getByRole('button', { name: 'Dismiss [R]' }).click()

  await expect(caughtUp).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/q/${id}/review$`))
  await expect(page.getByText('You reviewed 2 proposals on it in the last 7 days.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'See the question’s page' })).toHaveAttribute('href', `/q/${id}`)
  await expect(page.getByRole('main').getByRole('link', { name: 'Bartholomew Sato' })).toHaveAttribute('href', `/q/${id}/bartholomew-sato#discussion`)
  const others = page.getByRole('list', { name: 'Other questions with proposals waiting' })
  await expect(others.getByRole('link', { name: /^Cruise ship berth fee/ })).toContainText('waiting')
  await expect(others.getByRole('link', { name: new RegExp(`^${shortName}`) })).toHaveCount(0)
  const waits = (await others.getByText(/^\d+ waiting$/).allTextContents()).map((text) => parseInt(text))
  expect(waits).toEqual([...waits].sort((a, b) => b - a))

  await lead(4)
  await expect(page.getByRole('heading', { name: `Lights ${stamp} no. 4` })).toBeVisible()
  await expect(caughtUp).toHaveCount(0)

  // Once the question is archived, what waits on it is under "Everything else" and can still be reviewed.
  const archived = await partyWrite(request, [{ channel: 'questions', ops: [{ type: 'update', value: { id, archived_at: TODAY.toISOString() } }] }])
  expect(archived.ok(), await archived.text()).toBe(true)
  await page.getByRole('link', { name: 'All questions' }).click()
  const everythingElse = page.getByRole('list', { name: 'Questions to review' }).getByRole('link', { name: /^Everything else/ })
  await expect(everythingElse).toContainText('1 waiting')
  await expect(page.getByRole('link', { name: new RegExp(`^${shortName}`) })).toHaveCount(0)
  await everythingElse.click()
  await expect(page.getByRole('heading', { name: `Lights ${stamp} no. 4` })).toBeVisible()
  await page.getByRole('button', { name: 'Dismiss [R]' }).click()
  await expect(page.getByRole('heading', { name: 'Nothing else is waiting.' })).toBeVisible()
  await setAside(request, elsewhere.proposal)
})

test('work on a card is kept while another card is open, and a question added from a card can be read on at once', async ({ page, request }) => {
  const stamp = Date.now()
  const first = `Kept ${stamp} first`
  const second = `Kept ${stamp} second`
  const quote = 'I am for the free ferry, and for the card version too.'
  await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: `Sato said: ${quote}`, reading: 'aligned', weight: 'clear', kind: 'says' }, first)
  await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote: `${quote} Again.`, passage: `${quote} Again.`, reading: 'aligned', weight: 'clear', kind: 'says' }, second)

  await openCard(page, first)
  const entry = page.getByRole('region', { name: 'Bartholomew Sato' })
  await entry.getByRole('button', { name: 'Related proposals' }).click()
  await entry.getByRole('button', { name: 'Add a related question' }).click()
  const shortName = `Free on weekends ${stamp}`
  await entry.getByLabel('Short name').fill(shortName)
  await entry.getByLabel('What it is about').fill('free ferry rides on weekends')
  await entry.getByRole('button', { name: 'Add the question' }).click()
  // It starts with the entry's own reading, as a smaller step.
  const onNew = entry.getByRole('radiogroup', { name: `${shortName}: which way it points` })
  await expect(onNew.getByRole('radio', { name: 'Supports', exact: true })).toBeChecked()
  await entry.getByRole('slider', { name: 'Which way does it point?' }).fill('1')

  // Another card, then back: the list marks this one as started, and it is as it was left.
  await (await rowInList(page, second)).click()
  await expect(page.getByRole('heading', { name: second })).toBeVisible()
  const back = await rowInList(page, first)
  await expect(back).toContainText('started')
  await back.click()
  await expect(page.getByRole('heading', { name: first })).toBeVisible()
  await expect(entry.getByRole('slider', { name: 'Which way does it point?' })).toHaveAttribute('aria-valuetext', 'Probably supports')

  await page.getByRole('button', { name: /Publish 1 person/ }).click()
  await expect(page.getByRole('status')).toContainText('Published 1 person')
  await expect.poll(() => query(`SELECT rd.alignment FROM decisions rd JOIN questions q ON q.id = rd.question_id WHERE q.short_title = '${shortName}'`)).toEqual([{ alignment: 'aligned' }])
  expect(query(`SELECT r.kind FROM question_relations r JOIN questions q ON q.id = r.related_id WHERE q.short_title = '${shortName}' AND r.question_id = 'free-ferry'`)).toEqual([{ kind: 'smaller_step' }])
})

test('someone the article only describes can be recorded as presumed, and their page says there is no quote of their own', async ({ page, request }) => {
  const sourceTitle = `Sato on Kowalczyk ${Date.now()}`
  const quote = 'I am still for the free ferry.'
  const ids = await queueModelRead(request, { decider_id: 'demo-bartholomew-sato', quote, passage: `Sato said: ${quote}`, reading: 'aligned', weight: 'clear', kind: 'says' }, sourceTitle)
  const words = `Kowalczyk no longer backs the plan ${ids.item}`
  expect((await partyWrite(request, [{ channel: 'proposal_mentions', ops: [{ type: 'insert', value: { id: `mention-${ids.item}`, proposal_id: ids.proposal, decider_id: 'demo-desmond-kowalczyk', words } }] }])).ok()).toBe(true)

  await openCard(page, sourceTitle)
  await page.getByRole('button', { name: 'Record what it says of them, as presumed' }).click()
  const entry = page.getByRole('region', { name: 'Desmond Kowalczyk' })
  await expect(entry.getByLabel('The words, from the source')).toHaveValue(words)
  await expect(entry.getByRole('slider', { name: 'How much does it count?' })).toHaveAttribute('aria-valuetext', 'Presumed')
  await expect(page.locator('#approve')).toHaveText(/Publish needs both answers/)
  await entry.getByRole('slider', { name: 'Which way does it point?' }).fill('3')
  await page.getByRole('button', { name: /Publish 2 people/ }).click()
  await expect(page.getByRole('status')).toContainText('Published 2 people')

  // His own earlier statement still decides where he is listed; the account of him is on the record, marked.
  await page.goto('/q/free-ferry/desmond-kowalczyk')
  await expect(page.getByText(words, { exact: false }).first()).toBeVisible()
  await expect(page.getByText('Presumed, no quote of their own yet')).toBeVisible()
  expect(query(`SELECT rd.weight FROM decisions rd JOIN acts a ON a.id = rd.act_id WHERE a.body = '${words}'`)).toEqual([{ weight: 'presumed' }])
})

test('a news search shows each search and article as a step, with what became of each, and carries on past one that could not be queued', async ({ page }) => {
  // No model or search runs in tests, so the run's recorded steps are the ones the worker would write.
  const steps = [
    { kind: 'plan', questions: ['Fare-free ferry'], queriesPerQuestion: 2, maxReads: 15 },
    { kind: 'searched', question: 'Fare-free ferry', query: '"Fare-free ferry" Harbor Council statement', hits: 10, named: 3 },
    { kind: 'reading', question: 'Fare-free ferry', url: 'https://example.com/a', title: 'Council splits on the ferry' },
    { kind: 'read', question: 'Fare-free ferry', url: 'https://example.com/a', title: 'Council splits on the ferry', outcome: 'queued', queued: 2, detail: null },
    { kind: 'reading', question: 'Fare-free ferry', url: 'https://example.com/b', title: 'Ferry budget hearing' },
    { kind: 'read', question: 'Fare-free ferry', url: 'https://example.com/b', title: 'Ferry budget hearing', outcome: 'failed', queued: 0, detail: 'D1 is down.' },
    { kind: 'reading', question: 'Fare-free ferry', url: 'https://example.com/c', title: 'Fares stay for now' },
    { kind: 'read', question: 'Fare-free ferry', url: 'https://example.com/c', title: 'Fares stay for now', outcome: 'lead', queued: 1, detail: 'The site answered 403.' },
    { kind: 'searched', question: 'Fare-free ferry', query: '"Fare-free ferry" Harbor Council opposes', hits: 4, named: 0 },
  ]
  const report = { questions: [{ question: 'Fare-free ferry', hits: 14, read: 3, queued: 3, failed: 1 }], deferred: 0 }
  await page.route('**/api/editor/news-search', (route) => route.fulfill({ json: report }))
  await page.route('**/api/editor/news-runs/*', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop()
    const run = { id, started_at: TODAY.toISOString(), started_by: 'editor', outcome: 'searched', finished_at: TODAY.toISOString(), detail: JSON.stringify(report) }
    return route.fulfill({ json: { run, steps } })
  })
  await signInAsEditor(page)
  await page.getByRole('button', { name: 'Search the news now' }).click()

  const run = page.getByRole('region', { name: 'News search' })
  await expect(run.getByRole('heading', { name: 'The news search finished' })).toBeVisible()
  await expect(run.getByRole('progressbar', { name: 'Searches done' })).toHaveAttribute('aria-valuenow', '2')
  await expect(run).toContainText('2 of 2 searches · 3 articles read, at most 15 a run · 3 queued · 1 not queued')
  const rows = run.getByRole('list', { name: 'Steps' }).getByRole('listitem')
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(1)).toContainText('Council splits on the ferryQueued 2 entries')
  await expect(rows.nth(2)).toContainText('Not queued: D1 is down. The next run tries it again.')
  await expect(rows.nth(3)).toContainText('Not read, queued as a lead: The site answered 403.')
  await expect(rows.nth(4)).toContainText('4 results, 0 naming someone on the roster')

  // The run is still here after a visit to a question's cards.
  await page.getByRole('link', { name: /^Fare-free ferry/ }).click()
  await expect(page.getByRole('heading', { name: 'Review Fare-free ferry' })).toBeVisible()
  await page.getByRole('link', { name: 'All questions' }).click()
  await expect(run.getByRole('heading', { name: 'The news search finished' })).toBeVisible()

  await run.getByRole('button', { name: 'Close' }).click()
  await expect(run).toHaveCount(0)
})

test('a news search run is recorded with its steps, and the page of runs shows it', async ({ page }) => {
  // No search can be made in tests, so the run stops at its first search and records why.
  await signInAsEditor(page)
  await page.getByRole('button', { name: 'Search the news now' }).click()
  const run = page.getByRole('region', { name: 'News search' })
  await expect(run.getByRole('heading', { name: 'The news search stopped early' })).toBeVisible({ timeout: 20_000 })
  await expect(run.getByRole('list', { name: 'Steps' }).getByRole('listitem').last()).toContainText(/Stopped\s*Web search failed/)
  const [recorded] = query<{ id: string; outcome: string; steps: number }>(`SELECT r.id, r.outcome, (SELECT COUNT(*) FROM news_run_steps s WHERE s.run_id = r.id) AS steps FROM news_runs r ORDER BY r.started_at DESC LIMIT 1`)
  expect(recorded).toMatchObject({ outcome: 'stopped', steps: 2 })

  await run.getByRole('link', { name: 'Every run' }).click()
  await expect(page).toHaveURL(new RegExp(`/news/runs\\?run=${recorded.id}$`))
  await expect(page.getByRole('heading', { name: 'News search runs' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Runs' }).getByRole('link').first()).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('region', { name: 'News search' }).getByRole('heading', { name: 'The news search stopped early' })).toBeVisible()
})

test('a lead whose article was not read says so, starts empty, and cannot be published until the words and both answers are in, with the search date offered', async ({ page, request }) => {
  const stamp = Date.now()
  const now = TODAY.toISOString()
  const sourceTitle = `Bayport hearing ${stamp}`
  const write = await partyWrite(request, [
    { channel: 'sources', ops: [{ type: 'insert', value: { id: `src-${stamp}`, url: `https://example.com/bayport/${stamp}`, title: sourceTitle, publisher: null, published_on: '2026-11-12', published_on_from: 'search', kind: null, archive_url: null, stored_copy: null, created_at: now } }] },
    { channel: 'proposals', ops: [{ type: 'insert', value: { id: `prop-${stamp}`, source_id: `src-${stamp}`, origin: 'news_search', submitted_by: NEWS_READER_ID, status: 'pending', unread: 'refused', created_at: now, reviewed_at: null } }] },
    {
      channel: 'proposal_items',
      ops: [{ type: 'insert', value: { id: `item-${stamp}`, proposal_id: `prop-${stamp}`, sort: 0, decider_id: 'demo-ikenna-vasquez', question_id: 'free-ferry', act_id: null, excerpt: 'Vasquez told the hearing his city could not carry the ferry' } }],
    },
  ])
  expect(write.ok()).toBe(true)

  await openCard(page, sourceTitle)
  await expect(page.getByText('We could not read this article.')).toBeVisible()
  await expect(page.getByText('The site turned our reader away, so nothing on this card is filled in.')).toBeVisible()
  const entry = page.getByRole('region', { name: 'Ikenna Vasquez' })
  await expect(entry.getByLabel('The words, from the source')).toHaveValue('')
  const direction = entry.getByRole('slider', { name: 'Which way does it point?' })
  const weight = entry.getByRole('slider', { name: 'How much does it count?' })
  await expect(direction).toHaveAttribute('aria-valuetext', 'Not chosen')
  await expect(weight).toHaveAttribute('aria-valuetext', 'Not chosen')
  const publish = page.locator('#approve')
  await expect(publish).toBeDisabled()
  await expect(publish).toHaveText(/Publish needs the words/)
  await entry.getByLabel('The words, from the source').fill('We cannot ask Bayport to carry our ferry.')
  await expect(publish).toHaveText(/Publish needs both answers/)
  // A press on the question beside a slider answers nothing. A key on an empty slider chooses an end, and its first stop can be pressed.
  await entry.getByText('Which way does it point?').click()
  await expect(direction).toHaveAttribute('aria-valuetext', 'Not chosen')
  await direction.press('ArrowLeft')
  await expect(direction).toHaveAttribute('aria-valuetext', 'Opposes')
  await expect(publish).toHaveText(/Publish needs both answers/)
  await weight.click({ position: { x: 4, y: 20 } })
  await expect(weight).toHaveAttribute('aria-valuetext', 'Presumed')
  await weight.press('ArrowRight')
  await weight.press('ArrowRight')
  await expect(weight).toHaveAttribute('aria-valuetext', 'Clear')
  const { width } = (await weight.boundingBox())!
  await weight.click({ position: { x: width - 4, y: 20 } })
  await expect(weight).toHaveAttribute('aria-valuetext', 'Concrete')
  await weight.click({ position: { x: (width * 2) / 3, y: 20 } })
  await expect(weight).toHaveAttribute('aria-valuetext', 'Clear')
  // The weight passed through concrete, and what was said is still a statement.
  await entry.getByRole('button', { name: 'Change', exact: true }).click()
  await expect(entry.getByLabel('Kind')).toHaveValue('says')
  await entry.getByRole('button', { name: 'Done' }).click()
  // The lead came with no date, and none is assumed. The search result's date is offered, named as such.
  await expect(publish).toBeEnabled()
  await expect(page.getByRole('article', { name: sourceTitle }).getByTestId('published')).toHaveText('Search result dated Nov 12, 2026')
  await entry.getByRole('button', { name: 'Use Nov 12, 2026, the search result’s date' }).click()
  await expect(entry.getByLabel('Date it happened')).toHaveValue('11/12/2026')
  await expect(publish).toHaveText(/Publish 1 person/)
})

test('choosing the next term shows the viewing-another-day strip, and its link returns to today', async ({ page }) => {
  const [body] = query<{ next_term_on: string; next_term_label: string }>(`SELECT next_term_on, next_term_label FROM bodies WHERE id = 'us-congress'`)
  expect(body.next_term_on > DAY, 'the next term lies ahead of the fixed clock').toBe(true)
  await page.goto('/q/medicare-for-all')
  const strip = page.getByRole('status').filter({ hasText: /^Viewing/ })
  await expect(page.getByRole('button', { name: 'Now', pressed: true })).toBeVisible()
  await expect(strip).toHaveCount(0)

  await page.getByRole('button', { name: body.next_term_label }).click()
  await expect(page).toHaveURL(new RegExp(`[?&]as=${body.next_term_on}`))
  await expect(strip).toBeVisible()
  await expect(strip).toContainText('as expected')
  await expect(page.getByRole('button', { name: body.next_term_label, pressed: true })).toBeVisible()

  // The day viewed rides along on links to other pages.
  await page.getByRole('link', { name: 'Questions', exact: true }).first().click()
  await expect(page).toHaveURL(new RegExp(`[?&]as=${body.next_term_on}`))
  await expect(strip).toBeVisible()

  await strip.getByRole('link', { name: 'Back to today' }).click()
  await expect(strip).toHaveCount(0)
  await expect(page).not.toHaveURL(/[?&]as=/)
})

test('an editor adds a question with a measure and an ask, sees it listed and on its own page, and edits it', async ({ page }) => {
  const stamp = Date.now()
  const title = `reopening the pier to cars (${stamp})`
  const shortName = `Pier cars ${stamp}`
  await signInAsEditor(page)

  await page.goto('/questions')
  await page.getByRole('link', { name: 'Add a question' }).click()
  await expect(page.getByRole('heading', { name: 'A new question' })).toBeVisible()
  const form = page.getByRole('form', { name: 'The new question' })
  await form.getByLabel('Body').selectOption({ label: 'Harbor City Council (demo)' })
  await form.getByRole('button', { name: 'Add the question' }).click()
  await expect(page.getByRole('alert')).toContainText('Say what the question is about.')
  await form.getByLabel('What it is about').fill(title)
  await form.getByLabel('Short name').fill(shortName)
  await form.getByLabel(/^Seats needed/).fill('6')
  await form.getByRole('button', { name: 'Add the question' }).click()
  await expect(page.getByRole('heading', { name: 'Edit this question' })).toBeVisible()

  const slug = `pier-cars-${stamp}`
  await expect(page).toHaveURL(new RegExp(`/q/${slug}/edit$`))
  const [made] = query<{ id: string; body_id: string; threshold: number; parent_id: string | null }>(`SELECT id, body_id, threshold, parent_id FROM questions WHERE slug = '${slug}'`)
  expect(made).toMatchObject({ body_id: 'harbor-city-council', threshold: 6, parent_id: null })
  expect(made.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/)

  await page.getByRole('link', { name: 'Add a measure' }).click()
  await expect(page.getByRole('heading', { name: 'A new measure' })).toBeVisible()
  await page.getByLabel('What it is about').fill('Ordinance 27-001')
  await expect(page.getByText('The page will ask: Whether to support Ordinance 27-001')).toBeVisible()
  await page.getByRole('checkbox', { name: /^It goes against/ }).check()
  await expect(page.getByText('The page will ask: Whether to oppose Ordinance 27-001')).toBeVisible()
  await page.getByLabel('Short name').fill('Ordinance 27-001')
  await page.getByRole('button', { name: 'Add the measure' }).click()
  await expect(page.getByRole('heading', { name: 'Edit this question' })).toBeVisible()

  await page.getByRole('link', { name: 'Add an ask' }).click()
  await page.getByLabel('What it is about').fill('bringing the pier to a vote')
  await page.getByLabel('Short name').fill('Pier vote')
  await page.getByRole('button', { name: 'Add the ask' }).click()
  await expect(page.getByRole('alert')).toContainText('An ask needs at least one person or office')
  await page.getByRole('button', { name: 'Add a person' }).click()
  const person = page.getByLabel('Person 1', { exact: true })
  // A name typed and not chosen is not saved as nobody.
  await person.fill('sato')
  // getByRole does not see the button while the list is open.
  await page.locator('button', { hasText: 'Add the ask' }).click()
  await expect(page.getByRole('alert')).toContainText('Nobody is chosen for person 1')
  // Enter in the box chooses, and never submits the form.
  await person.fill('nobody here')
  await person.press('Enter')
  await person.fill('sato')
  await person.press('Enter')
  await expect(person).toHaveValue('Bartholomew Sato')
  // Emptied and left, the box shows who is still chosen.
  await person.blur()
  await person.focus()
  await person.press('ControlOrMeta+a')
  await person.press('Delete')
  await expect(person).toHaveValue('')
  await person.press('Tab')
  await expect(person).toHaveValue('Bartholomew Sato')
  await page.getByLabel('Their role here').fill('Council president')
  await page.getByRole('button', { name: 'Add the ask' }).click()
  const subs = page.getByRole('region', { name: 'Measures and asks' })
  await expect(subs.getByRole('listitem')).toHaveText([/Measure\s*Ordinance 27-001/, /Ask\s*Pier vote/])
  expect(query(`SELECT q.kind, q.against_parent, q.slug FROM questions q WHERE q.parent_id = '${made.id}' ORDER BY q.sort`)).toEqual([
    { kind: 'formal_act', against_parent: 1, slug: `${slug}-ordinance-27-001` },
    { kind: 'position', against_parent: 0, slug: `${slug}-pier-vote` },
  ])

  // Listed on the questions page, and on its own page with the measure's tab and the person the ask is put to.
  await page.goto('/questions')
  await page.getByRole('link', { name: new RegExp(title.replace(/[?()]/g, '\\$&')) }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Whether to support ${title}` })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Related questions' }).getByRole('link', { name: 'Ordinance 27-001' })).toBeVisible()
  const keyPeople = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Key people' }) })
  await expect(keyPeople.getByRole('link', { name: /Bartholomew Sato/ })).toContainText('bringing the pier to a vote')
  await expect(keyPeople).toContainText('Council president')

  // Edited: the new title shows and the address stays.
  await page.getByRole('link', { name: 'Edit this question' }).click()
  const edited = `letting cars back on the pier (${stamp})`
  await page.getByLabel('What it is about').fill(edited)
  await page.getByLabel('Short name').fill(`Cars on the pier ${stamp}`)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible()
  await expect.poll(() => query(`SELECT title, slug FROM questions WHERE id = '${made.id}'`)).toEqual([{ title: edited, slug }])
  await page.goto(`/q/${slug}`)
  await expect(page.getByRole('heading', { level: 1, name: `Whether to support ${edited}` })).toBeVisible()
})

test('a smaller step made from a question’s edit page is linked to it, and any question can be closed and reopened', async ({ page }) => {
  const stamp = Date.now()
  const shortName = `Free at night ${stamp}`
  await signInAsEditor(page)

  await page.goto('/q/free-ferry')
  await page.getByRole('link', { name: 'Edit this question' }).click()
  await page.getByRole('link', { name: 'Add a smaller step or related question' }).click()
  await expect(page.getByRole('heading', { name: 'A new linked question' })).toBeVisible()
  await expect(page.getByRole('radio', { name: /A smaller step toward/ })).toBeChecked()
  await page.getByLabel('What it is about').fill('a ferry that is free after 9 p.m.')
  await page.getByLabel('Short name').fill(shortName)
  await page.getByRole('button', { name: 'Add the question' }).click()
  await expect(page.getByRole('heading', { name: 'Edit this question' })).toBeVisible()
  await expect
    .poll(() => query(`SELECT r.kind, q.parent_id FROM question_relations r JOIN questions q ON q.id = r.related_id WHERE r.question_id = 'free-ferry' AND q.short_title = '${shortName}'`))
    .toEqual([{ kind: 'smaller_step', parent_id: null }])

  await page.goto('/q/free-ferry/edit')
  await expect(page.getByRole('region', { name: 'Smaller steps and related questions' }).getByRole('listitem').filter({ hasText: shortName })).toContainText('Smaller step')
  // The fare-free question has readings, so changing what it asks says what that does. Nothing is saved here.
  await page.getByRole('radio', { name: /Whether someone did a specific thing/ }).check()
  await expect(page.getByRole('note')).toContainText('on the record here. Changing what it asks changes how they are counted')

  await page.goto(`/q/free-at-night-${stamp}/edit`)
  await page.getByRole('button', { name: 'Close this question' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', { name: /Lapsed/ }).check()
  await dialog.getByLabel('Date').fill(DAY)
  await dialog.getByRole('button', { name: 'Close the question' }).click()
  await expect(page.getByRole('button', { name: 'Reopen this question' })).toBeVisible()
  await expect.poll(() => query(`SELECT status, closed_on FROM questions WHERE short_title = '${shortName}'`)).toEqual([{ status: 'lapsed', closed_on: DAY }])
  await page.getByRole('button', { name: 'Reopen this question' }).click()
  await expect(page.getByRole('button', { name: 'Close this question' })).toBeVisible()
  await expect.poll(() => query(`SELECT status, closed_on FROM questions WHERE short_title = '${shortName}'`)).toEqual([{ status: 'open', closed_on: null }])
})

test('a question with a closing date still ahead offers to remove the date, not to reopen it', async ({ page }) => {
  const stamp = Date.now()
  const shortName = `Night fares ${stamp}`
  const later = new Date(TODAY.getTime() + 30 * 86_400_000).toISOString().slice(0, 10)
  await signInAsEditor(page)

  await page.goto('/questions/new?linkTo=free-ferry')
  await page.getByLabel('What it is about').fill('cutting night fares')
  await page.getByLabel('Short name').fill(shortName)
  await page.getByRole('button', { name: 'Add the question' }).click()
  await expect(page.getByRole('heading', { name: 'Edit this question' })).toBeVisible()

  await page.getByRole('button', { name: 'Close this question' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', { name: /Lapsed/ }).check()
  await dialog.getByLabel('Date').fill(later)
  await dialog.getByRole('button', { name: 'Close the question' }).click()
  await expect(page.getByText(/^Closes /)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reopen this question' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Remove the closing date' }).click()
  await expect(page.getByRole('button', { name: 'Close this question' })).toBeVisible()
  await expect.poll(() => query(`SELECT status, closed_on FROM questions WHERE short_title = '${shortName}'`)).toEqual([{ status: 'open', closed_on: null }])
})

test('an editor records someone new as running for a seat, sees them beside its holder, edits the role and ends it', async ({ page }) => {
  const stamp = Date.now()
  const name = `Juniper Hale ${stamp}`
  await signInAsEditor(page)

  await page.goto('/q/free-ferry')
  await page.getByRole('link', { name: 'Add someone running for Ward 4' }).click()
  await expect(page.getByRole('heading', { name: 'Someone running for Ward 4' })).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Possible/ })).toBeChecked()
  await expect(page.getByLabel(/^Starts on/)).toHaveValue('05/04/2027')
  await page.getByRole('button', { name: 'Add the role' }).click()
  await expect(page.getByRole('alert')).toContainText('Choose who holds the role')

  await page.getByRole('radio', { name: 'Someone new' }).check()
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('What it still depends on').selectOption({ label: 'A general election' })
  await page.getByLabel(/^Affiliation/).fill('Harbor Forward')
  await page.getByRole('button', { name: 'Add the role' }).click()

  // Back on the question, beside the seat's holder.
  await expect(page).toHaveURL(/\/q\/free-ferry\?.*q=Ward/)
  const card = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: /Desmond Kowalczyk/ }) })
  await expect(card).toContainText(name)
  await expect(card).toContainText('general election · No record yet')
  const [made] = query<{ id: string; seat_id: string; certainty: string; contest: string; starts_on: string; affiliation: string; slug: string; decider_id: string }>(
    `SELECT r.id, r.seat_id, r.certainty, r.contest, r.starts_on, r.affiliation, d.slug, d.id AS decider_id FROM roles r JOIN deciders d ON d.id = r.decider_id WHERE d.name = '${name}'`,
  )
  expect(made).toMatchObject({ seat_id: 'harbor-city-council:ward-4', certainty: 'possible', contest: 'general', starts_on: '2027-05-04', affiliation: 'Harbor Forward', slug: `juniper-hale-${stamp}` })
  expect(made.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/)
  expect(made.decider_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/)

  // Edited from their page.
  await card.getByRole('link', { name: new RegExp(name) }).click()
  await expect(page.getByText('running in the general election')).toBeVisible()
  await page.getByRole('link', { name: 'Edit their role on Ward 4' }).click()
  await expect(page.getByRole('heading', { name: `${name} on Ward 4` })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Delete this role' })).toBeVisible()
  await page.getByLabel(/^Affiliation/).fill('Dockside Alliance')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible()
  await expect.poll(() => query(`SELECT affiliation FROM roles WHERE id = '${made.id}'`)).toEqual([{ affiliation: 'Dockside Alliance' }])

  // Ended: they leave the seat's card and their page says so.
  await page.getByRole('button', { name: 'End the role' }).click()
  await expect(page.getByText('Ends on Nov 19, 2026.')).toBeVisible()
  await expect.poll(() => query(`SELECT ends_on FROM roles WHERE id = '${made.id}'`)).toEqual([{ ends_on: DAY }])
  await page.goto('/q/free-ferry?q=Ward%204')
  await expect(card).toBeVisible()
  await expect(card).not.toContainText(name)
  await page.goto(`/q/free-ferry/${made.slug}`)
  await expect(page.getByText('no longer in line for the seat since Nov 19, 2026')).toBeVisible()
})

test('a role whose holder has a record on the questions put to its body can be ended but not deleted', async ({ page }) => {
  await signInAsEditor(page)
  await page.goto('/q/free-ferry/desmond-kowalczyk')
  await page.getByRole('link', { name: 'Edit their role on Ward 4' }).click()
  await expect(page.getByRole('heading', { name: 'Desmond Kowalczyk on Ward 4' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Deleting' })).toContainText(/This role cannot be deleted, .*readings? on the record/)
  await expect(page.getByRole('button', { name: 'Delete this role' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'End the role' })).toBeVisible()
})

test('an editor adds a person with no page yet, gives them a seat found by chamber and region, and edits their name', async ({ page }) => {
  const stamp = Date.now()
  const name = `Ines Okonkwo ${stamp}`
  await signInAsEditor(page)

  await page.getByRole('link', { name: 'People' }).click()
  await page.getByRole('link', { name: 'Add a person' }).click()
  const form = page.getByRole('form', { name: 'The new person' })
  await form.getByRole('button', { name: 'Add the person' }).click()
  await expect(page.getByRole('alert')).toContainText('The person needs a name.')
  await form.getByLabel('Name', { exact: true }).fill(name)
  await form.getByLabel(/^Sort name/).fill('Okonkwo, Ines')
  await form.getByLabel(/^Other names/).fill(`Nessa Okonkwo ${stamp}\nI. Okonkwo ${stamp}`)
  await form.getByLabel(/^Link/).fill('https://example.org/ines')
  await form.getByRole('button', { name: 'Add the person' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/admin/people/ines-okonkwo-${stamp}$`))
  expect(query(`SELECT sort_name, other_names, url FROM deciders WHERE slug = 'ines-okonkwo-${stamp}'`)).toEqual([
    { sort_name: 'Okonkwo, Ines', other_names: JSON.stringify([`Nessa Okonkwo ${stamp}`, `I. Okonkwo ${stamp}`]), url: 'https://example.org/ines' },
  ])

  await page.getByRole('link', { name: 'Give them a role on a seat' }).click()
  await page.getByLabel('Body').selectOption({ label: 'United States Congress' })
  await expect(page.getByLabel('Seat', { exact: true })).toBeDisabled()
  await page.getByLabel('Chamber').selectOption('House')
  await page.getByLabel('Region').selectOption('VT')
  await page.getByLabel('Seat', { exact: true }).selectOption('us-congress:VT-AL')
  await page.getByRole('radio', { name: /^Possible/ }).check()
  await page.getByLabel('What it still depends on').selectOption({ label: 'A primary' })
  await page.getByLabel(/^Starts on/).fill('2029-01-03')
  await page.getByRole('button', { name: 'Add the role' }).click()
  const seats = page.getByRole('region', { name: 'Seats' })
  await expect(seats).toContainText('VT-AL')
  await expect(seats).toContainText('running in the primary')

  await page.getByLabel('Name', { exact: true }).fill(`Ines A. Okonkwo ${stamp}`)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible()
  await expect.poll(() => query(`SELECT name, slug FROM deciders WHERE slug = 'ines-okonkwo-${stamp}'`)).toEqual([{ name: `Ines A. Okonkwo ${stamp}`, slug: `ines-okonkwo-${stamp}` }])

  await page.goto(`/p/ines-okonkwo-${stamp}`)
  await expect(page.getByText(`Also known as Nessa Okonkwo ${stamp}, I. Okonkwo ${stamp}`)).toBeVisible()
  await page.goto('/admin')
  await page.getByLabel('Find someone').fill(`nessa okonkwo ${stamp}`)
  // The row says which of their other names it was found by.
  await expect(page.getByRole('option')).toHaveText([new RegExp(`^Ines A\\. Okonkwo ${stamp}Nessa Okonkwo ${stamp} · `)])
  await expect(page.getByText('1 person', { exact: true })).toBeVisible()
})

test('an editor shows one act as the same as another, sees one entry with both sources, and separates them again', async ({ page, request }) => {
  const stamp = Date.now()
  const at = TODAY.toISOString()
  const first = `Whitlock backs the free ferry (${stamp})`
  const again = `Whitlock says again he backs the free ferry (${stamp})`
  const acts = [
    { id: `act-${stamp}-a`, body: first, source: `src-${stamp}-a` },
    { id: `act-${stamp}-b`, body: again, source: `src-${stamp}-b` },
  ]
  const write = await partyWrite(request, [
    { channel: 'sources', ops: acts.map((a) => ({ type: 'insert', value: { id: a.source, url: `https://example.com/${a.source}`, title: `Source ${a.source}`, publisher: null, published_on: null, published_on_from: null, kind: 'article', archive_url: null, stored_copy: null, created_at: at } })) },
    { channel: 'acts', ops: acts.map((a) => ({ type: 'insert', value: { id: a.id, decider_id: 'demo-tomas-whitlock', kind: 'says', occurred_on: '2026-11-10', body: a.body, primary_source_id: null, withdrawn_on: null, created_at: at } })) },
    { channel: 'reports', ops: acts.map((a) => ({ type: 'insert', value: { id: `rep-${a.id}`, source_id: a.source, act_id: a.id, excerpt: null, passage: null, created_at: at } })) },
    {
      channel: 'decisions',
      ops: acts.map((a) => ({ type: 'insert', value: { id: `dc-${a.id}`, act_id: a.id, question_id: 'free-ferry', alignment: 'aligned', weight: 'clear', decided_by: editorId(), decided_at: at } })),
    },
  ])
  expect(write.ok()).toBe(true)

  await signInAsEditor(page)
  await page.goto('/q/free-ferry/tomas-whitlock')
  const entry = (words: string) => page.getByRole('listitem').filter({ has: page.getByRole('blockquote').filter({ hasText: words }) })
  await expect(entry(first)).toBeVisible()
  await expect(entry(again)).toBeVisible()

  page.once('dialog', (dialog) => dialog.accept())
  const openControls = (words: string) => entry(words).getByRole('button', { name: /^Editors/ }).click()
  await openControls(again)
  await entry(again).getByLabel('Same act as').selectOption(acts[0].id)
  await openControls(first)
  await expect(entry(first).getByText(`Also recorded as`)).toBeVisible()
  await expect(entry(first)).toContainText(`Source src-${stamp}-b`)
  await expect(entry(again)).toHaveCount(0)
  expect(query(`SELECT COUNT(*) AS n FROM acts WHERE id LIKE 'act-${stamp}-%'`)[0].n).toBe(2)

  await entry(first).getByRole('button', { name: 'Separate' }).click()
  await expect(entry(again)).toBeVisible()
  await expect.poll(() => query(`SELECT COUNT(*) AS n FROM same_acts WHERE act_id = 'act-${stamp}-b'`)[0].n).toBe(0)
})
