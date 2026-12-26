import { expect, type APIRequestContext, type Browser, type Cookie, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { NEWS_READER_ID } from '../../shared/schema.ts'
import { query } from './db.ts'

// "Today" in the app is the browser's date, and the next-term toggle only shows
// while a body's next term lies ahead. Fixing the clock keeps these flows
// meaning the same thing after the 120th Congress starts on 2027-01-03.
export const TODAY = new Date('2026-11-19T15:00:00Z')

// The editor every flow signs in as. global-setup.ts makes them the first editor and keeps their session here.
export const EDITOR_EMAIL = 'flow-editor@example.org'
export const EDITOR_STATE = fileURLToPath(new URL('../../playwright/.auth/editor.json', import.meta.url))
const editorCookies = () => (JSON.parse(readFileSync(EDITOR_STATE, 'utf8')) as { cookies: Cookie[] }).cookies

// The flows' editor's person id, which their reviews are written under.
export const editorId = () => query<{ id: string }>(`SELECT id FROM auth_users WHERE email = '${EDITOR_EMAIL}'`)[0].id

// A page signed in as the flows' editor, in a context of its own.
export async function editorPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ storageState: EDITOR_STATE })
  return context.newPage()
}

// Signs the page's context in as the editor, then opens the review queue.
export async function signInAsEditor(page: Page) {
  await page.context().addCookies(editorCookies())
  await page.goto('/news/review')
  await expect(page.getByRole('heading', { name: 'Review queue' })).toBeVisible()
}

// Writes batches through the party endpoint, as the editor's browser does.
export const partyWrite = (request: APIRequestContext, data: unknown) =>
  request.post('/parties/tracker/main?proto=party-db', { headers: { cookie: editorCookies().map((c) => `${c.name}=${c.value}`).join('; ') }, data })

export const insert = (channel: string, rows: Record<string, unknown>[]) => ({ channel, ops: rows.map((value) => ({ type: 'insert' as const, value })) })

// Locally the email binding delivers nothing, so the code is read from where
// Better Auth keeps it: `<code>:<attempts>`, under the address it was sent to.
export const codeFor = (email: string, state?: string) => query<{ value: string }>(`SELECT value FROM auth_verifications WHERE identifier = 'sign-in-otp-${email}'`, state)[0].value.split(':')[0]

// The header's menu of what is the signed-in person's, opened.
export async function openAccountMenu(page: Page) {
  await page.getByRole('banner').getByRole('button', { name: /^Account/ }).click()
  return page.getByRole('menu')
}

// Goes to one of the editors' pages from anywhere on the site, by its name in the sidebar.
export async function openEditorsPage(page: Page, name: string) {
  await (await openAccountMenu(page)).getByRole('menuitem', { name: 'Editors' }).click()
  await page.getByRole('navigation', { name: 'Editors' }).getByRole('link', { name }).click()
}

// Asks for a code in the open sign-in dialog and sends it back. Returns the dialog, which closes only if the code is taken.
export async function sendCodeBack(page: Page, email: string) {
  const signIn = page.getByRole('dialog').filter({ hasText: 'We email you a code' })
  await signIn.getByLabel('Email address').fill(email)
  await signIn.getByRole('button', { name: 'Email me a code' }).click()
  await expect(signIn.getByText('We sent a six-digit code to the address you gave.')).toBeVisible()
  await signIn.getByLabel('Code').fill(codeFor(email))
  await signIn.getByRole('button', { name: 'Sign in' }).click()
  return signIn
}

// Signs a new address in through the sign-in dialog, once something on the page
// has opened it. A first sign-in is then asked for a display name: `name` saves
// one, and without it the dialog is answered "Not now", unless `askedForName` is
// 'leave' for a flow that answers it itself.
export async function signInWithCode(page: Page, email: string, { name, askedForName = 'answer' }: { name?: string; askedForName?: 'answer' | 'leave' } = {}) {
  await expect(await sendCodeBack(page, email)).toBeHidden()
  if (askedForName === 'leave') return
  const naming = page.getByRole('dialog').filter({ hasText: 'Pick a display name' })
  await expect(naming).toBeVisible()
  if (name) {
    await naming.getByLabel('Display name').fill(name)
    await naming.getByRole('button', { name: 'Save' }).click()
  } else {
    await naming.getByRole('button', { name: 'Not now' }).click()
  }
  await expect(naming).toBeHidden()
}

export const insertReviews = (rows: string[]) => query(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, alignment, weight, based_on, created_at, updated_at) VALUES ${rows.join(', ')}`)

// The rows a news search run queues for a model-read article, written through
// the editor's party endpoint since no model runs in tests.
export async function queueModelRead(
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
export async function rowInList(page: Page, sourceTitle: string) {
  const row = page.getByRole('complementary').getByRole('button').filter({ hasText: sourceTitle })
  const turn = (name: string) => page.getByRole('navigation', { name: 'Pages of what is waiting' }).getByRole('button', { name })
  const canTurn = async (name: string) => (await turn(name).count()) > 0 && (await turn(name).isEnabled())
  while (!(await row.count()) && (await canTurn('Previous'))) await turn('Previous').click()
  while (!(await row.count()) && (await canTurn('Next'))) await turn('Next').click()
  return row
}

// Opens a card of the review page the browser is on: it is the open card already, or in the list beside it, on whichever page.
export async function openFromList(page: Page, sourceTitle: string) {
  const heading = page.getByRole('heading', { name: sourceTitle })
  await expect(page.getByRole('article').first()).toBeVisible()
  if (!(await heading.count())) await (await rowInList(page, sourceTitle)).click()
  await expect(heading).toBeVisible()
}
