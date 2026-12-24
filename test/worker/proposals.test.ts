import { env } from 'cloudflare:workers'
import { getServerByName } from 'partyserver'
import { beforeAll, describe, expect, it } from 'vitest'
import { NEWS_READER_ID, type Proposal, type ProposalDraft, type ProposalItem } from '../../shared/schema.ts'
import type { Tracker } from '../../worker/tracker.ts'
import { buildTracker } from '../../src/lib/build-tracker.ts'
import { buildStories, buildWaiting } from '../../src/lib/feed.ts'
import { loadRecord } from '../../worker/record.ts'
import { editor, mailbox, mcpClient, nextIp, partySocket, post, postAs, proposal, reader, rows, seed, noOutsidePages, claims, editorsSay, until } from './helpers.ts'

const tracker = () => getServerByName<Env, Tracker>(env.Tracker, 'main')
// What the Worker answers a proposal it queued, and one it already had.
const QUEUED = { ok: true, duplicate: false, published: false, proposal_id: expect.any(String) }
const DUPLICATE = { ok: true, duplicate: true, published: false, proposal_id: null }
const count = async (table: string) => (await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0].n
const totals = async () => ({
  sources: await count('sources'),
  proposals: await count('proposals'),
  items: await count('proposal_items'),
  notes: await count('proposal_notes'),
})

let send: ReturnType<typeof postAs>
let personId = ''

beforeAll(async () => {
  noOutsidePages()
  await seed()
  await env.DB.batch(
    [
      `INSERT INTO questions (id, slug, body_id, parent_id, kind, title, short_title, is_hot, status, chamber, archived_at) VALUES
        ('shelved', 'shelved', 'congress', NULL, 'position', 'Shelved question?', 'Shelved Topic', 0, 'open', NULL, '2026-06-01T00:00:00.000Z'),
        ('under-shelved', 'under-shelved', 'congress', 'shelved', 'position', 'A step under an archived question?', 'Step Under Shelved', 0, 'open', NULL, NULL),
        ('under-closed', 'under-closed', 'congress', 'closed', 'position', 'A step under a closed question?', 'Step Under Closed', 0, 'open', NULL, NULL),
        ('upper-only', 'upper-only', 'congress', NULL, 'position', 'Upper chamber question?', 'Upper Only', 0, 'open', 'Upper', NULL),
        ('ask-bob', 'ask-bob', 'congress', 'hot', 'position', 'Will the chair schedule it?', 'Schedule It', 0, 'open', NULL, NULL)`,
      `INSERT INTO question_deciders (id, question_id, decider_id, role_label) VALUES ('ask-bob:bob', 'ask-bob', 'bob', 'Chair')`,
      `INSERT INTO question_bodies (id, question_id, body_id) VALUES ('qb-ask-bob-senate', 'ask-bob', 'senate')`,
    ].map((sql) => env.DB.prepare(sql)),
  )
  const signedIn = await reader('proposer@reader.test')
  send = signedIn.send
  personId = signedIn.personId
})

describe('POST /api/proposals: refused input', () => {
  it.each([
    ['text that is not JSON', 'not json'],
    ['JSON null', 'null'],
  ])('refuses %s', async (_, raw) => {
    const res = await send('/api/proposals', raw)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Expected a JSON body.' })
  })

  it.each([
    ['a JSON array', '[]'],
    ['a JSON string', '"I support it"'],
    ['a JSON number', '42'],
  ])('refuses %s with a 400 and writes nothing', async (_, raw) => {
    const before = await totals()
    expect((await send('/api/proposals', raw)).status).toBe(400)
    expect(await totals()).toEqual(before)
  })

  it.each([
    ['quote', { quote: 'too short' }],
    ['quote', { quote: 'x'.repeat(2001) }],
    ['source_url', { source_url: `https://news.example/${'x'.repeat(2000)}` }],
    ['source_url', { source_url: 'javascript:alert(document.cookie)' }],
    ['source_url', { source_url: 'data:text/html,<script>alert(1)</script>' }],
    ['source_url', { source_url: 'ftp://news.example/story' }],
    ['source_title', { source_title: 'x'.repeat(301) }],
    ['submitter_note', { submitter_note: 'x'.repeat(1001) }],
  ])('refuses a bad %s and writes nothing', async (field, bad) => {
    const before = await totals()
    const res = await send('/api/proposals', proposal(bad))
    expect(res.status).toBe(400)
    expect(((await res.json()) as { error: string }).error).toMatch(new RegExp(`^${field}: `))
    expect(await totals()).toEqual(before)
  })

  it('ignores fields only the server or an editor sets', async () => {
    const url = 'https://news.example/forged-fields'
    const res = await send('/api/proposals', {
      ...proposal({ source_url: url }),
      id: 'forged-proposal',
      proposal_id: 'forged-proposal',
      act_id: 'forged-act',
      origin: 'model',
      status: 'accepted',
      weight: 'concrete',
      passage: 'A forged passage.',
      unread: 'refused',
      context: { before: 'Forged.', after: 'Forged.' },
      mentions: [{ decider_id: 'bob', words: 'Forged.' }],
      sort: 99,
      submitted_by: 'admin',
      reviewed_at: '2026-11-01',
    })
    const answer = await res.json()
    expect(answer).toEqual(QUEUED)
    const [row] = (await claims()).filter((c) => c.url === url)
    expect(row).toMatchObject({ origin: 'reader', proposal_status: 'pending', submitted_by: personId, reviewed_at: null, unread: null, verdict: 'waiting', weight: 'clear', passage: null, sort: 0 })
    expect([row.proposal_id, row.id, row.act_id]).not.toContain('forged-proposal')
    expect((answer as { proposal_id: string }).proposal_id).toBe(row.proposal_id)
    expect(row.act_id).not.toBe('forged-act')
    expect(await rows(`SELECT id FROM proposal_contexts WHERE proposal_id = ?1 UNION ALL SELECT id FROM proposal_mentions WHERE proposal_id = ?1`, row.proposal_id)).toEqual([])
  })

  it('answers a filled-in honeypot as if it worked and writes nothing', async () => {
    const before = await totals()
    const res = await send('/api/proposals', { ...proposal({ source_url: 'https://news.example/honeypot' }), website: 'https://spam.example' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(await totals()).toEqual(before)
  })

  it.each([
    ['question', { question_id: 'no-such-question' }],
    ['decider', { decider_id: 'no-such-person' }],
  ])('refuses an unknown %s and leaves no source behind', async (_, bad) => {
    const before = await totals()
    const res = await send('/api/proposals', proposal({ ...bad, source_url: `https://news.example/unknown-${_}` }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Unknown question or decider.' })
    expect(await totals()).toEqual(before)
  })

  it('limits one address to six posts a minute', async () => {
    const statuses: number[] = []
    for (let i = 0; i < 7; i++) {
      statuses.push((await send('/api/proposals', proposal({ quote: 'too short' }), '192.0.2.77')).status)
    }
    expect(statuses).toEqual([400, 400, 400, 400, 400, 400, 429])
  })
})

describe('POST /api/proposals: a new source', () => {
  it('writes a source, a pending proposal, one item and the submitter note', async () => {
    const url = 'https://news.example/new-source'
    const res = await send('/api/proposals', proposal({ source_url: `${url}#comments`, submitter_note: 'Second paragraph.' }))
    expect(res.status).toBe(200)
    const answer = (await res.json()) as { proposal_id: string }
    expect(answer).toEqual(QUEUED)

    const [source] = await rows<{ id: string; title: string }>(`SELECT * FROM sources WHERE url = ?`, url)
    expect(source.title).toBe('Ann Alpha backs the bill')
    const proposals = await rows(`SELECT * FROM proposals WHERE source_id = ?`, source.id)
    expect(proposals).toMatchObject([{ id: answer.proposal_id, origin: 'reader', status: 'pending', unread: null, reviewed_at: null }])
    const items = (await claims()).filter((c) => c.proposal_id === proposals[0].id)
    expect(items).toMatchObject([
      {
        question_id: 'hot',
        decider_id: 'ann',
        kind: 'says',
        reading: 'aligned',
        weight: 'clear',
        passage: null,
        verdict: 'waiting',
        quote: 'I will vote for this bill when it comes up.',
        occurred_on: '2026-11-01',
      },
    ])
    expect(await rows(`SELECT kind, body, proposal_item_id FROM proposal_notes WHERE proposal_id = ?`, proposals[0].id)).toEqual([
      { kind: 'submitter', body: 'Second paragraph.', proposal_item_id: null },
    ])
  })

  it('writes no note when the submitter left none', async () => {
    await send('/api/proposals', proposal({ source_url: 'https://news.example/no-note' }))
    expect(await rows(`SELECT n.id FROM proposal_notes n JOIN proposals p ON p.id = n.proposal_id JOIN sources s ON s.id = p.source_id WHERE s.url = ?`, 'https://news.example/no-note')).toEqual([])
  })
})

describe('POST /api/proposals: duplicates from the same source', () => {
  const url = 'https://news.example/duplicates'
  const itemsFor = async (decider: string) => (await claims()).filter((c) => c.url === url && c.decider_id === decider)
  const submit = async (overrides: Record<string, unknown>) =>
    (await (await send('/api/proposals', proposal({ source_url: url, ...overrides }))).json()) as { ok: boolean; duplicate: boolean; proposal_id: string | null }

  it('a pending item blocks the same person and question, whatever the quote', async () => {
    expect(await submit({ decider_id: 'bob' })).toEqual(QUEUED)
    expect(await submit({ decider_id: 'bob', quote: 'A different sentence from the article.' })).toEqual(DUPLICATE)
    expect(await submit({ decider_id: 'bob', source_url: `${url}#later` })).toEqual(DUPLICATE)
    expect(await itemsFor('bob')).toHaveLength(1)
  })

  it('does not block another person or another question, and reuses the source', async () => {
    expect(await submit({ decider_id: 'eve' })).toEqual(QUEUED)
    expect(await submit({ decider_id: 'eve', question_id: 'cold' })).toEqual(QUEUED)
    expect(await rows(`SELECT id FROM sources WHERE url = ?`, url)).toHaveLength(1)
  })

  it('a published item blocks the same person and question', async () => {
    expect(await submit({ decider_id: 'fay' })).toEqual(QUEUED)
    await editorsSay((await itemsFor('fay'))[0].id, 'aligned')
    expect(await submit({ decider_id: 'fay', quote: 'A different sentence from the article.' })).toEqual(DUPLICATE)
  })

  it('a rejected item blocks a reader only for the same quote', async () => {
    expect(await submit({ decider_id: 'ann', quote: 'The words that were turned down.' })).toEqual(QUEUED)
    await editorsSay((await itemsFor('ann'))[0].id, null)
    expect(await submit({ decider_id: 'ann', quote: 'The words that were turned down.' })).toEqual(DUPLICATE)
    expect(await submit({ decider_id: 'ann', quote: 'A better quote from the same article.' })).toEqual(QUEUED)
    expect((await itemsFor('ann')).map((i) => i.verdict)).toEqual(['turned_down', 'waiting'])
  })

  it('a rejected item blocks the news search whatever the quote', async () => {
    const newsUrl = 'https://news.example/rejected-lead'
    const draft = (quote: string) => ({ source: { url: newsUrl, title: null }, note: null, items: [{ question_id: 'hot', decider_id: 'ann', kind: 'says' as const, occurred_on: null, quote, reading: null }] })
    expect(await (await tracker()).propose(draft('Ann Alpha said something.'), 'news_search')).toEqual({ ok: true, queued: 1, published: false, proposal_id: expect.any(String), source_id: expect.any(String), undated: true })
    // A lead is turned down by reviewing its proposal without publishing it.
    await env.DB.prepare(`UPDATE proposals SET status = 'reviewed' WHERE source_id IN (SELECT id FROM sources WHERE url = ?)`)
      .bind(newsUrl)
      .run()
    expect(await (await tracker()).propose(draft('Ann Alpha said something else.'), 'news_search')).toEqual({ ok: true, queued: 0, published: false, proposal_id: null, source_id: expect.any(String), undated: true })
    expect(await (await tracker()).propose(draft('Ann Alpha said something.'), 'news_search')).toEqual({ ok: true, queued: 0, published: false, proposal_id: null, source_id: expect.any(String), undated: true })
  })
})

describe('Tracker.propose', () => {
  type DraftItem = ProposalDraft['items'][number]
  const draftItem = (over: Partial<DraftItem> = {}): DraftItem => ({ question_id: 'hot', decider_id: 'ann', kind: 'says', occurred_on: null, quote: 'Some words from the article.', reading: 'aligned', ...over })
  const propose = async (name: string, items: DraftItem[], more: Partial<ProposalDraft> = {}, origin: 'reader' | 'news_search' | 'model' = 'model') => {
    const result = await (await tracker()).propose({ source: { url: `https://news.example/propose-${name}`, title: null }, note: null, items, ...more }, origin)
    if (!result.ok || !result.proposal_id) throw new Error(`not queued: ${JSON.stringify(result)}`)
    return result.proposal_id
  }
  const itemsOf = async (proposalId: string) => (await claims()).filter((c) => c.proposal_id === proposalId)

  it('returns the id of the proposal it wrote', async () => {
    const id = await propose('id', [draftItem()])
    expect(await rows(`SELECT s.url FROM proposals p JOIN sources s ON s.id = p.source_id WHERE p.id = ?`, id)).toEqual([{ url: 'https://news.example/propose-id' }])
  })

  it("writes an act, its report and the news reader's review for each act the model found, and only an item for a lead", async () => {
    const id = await propose('came-in', [draftItem({ occurred_on: '2026-11-10', passage: 'Ann said: Some words from the article.' }), draftItem({ decider_id: 'bob', reading: null, quote: 'A search excerpt.' })])
    const [found, lead] = await rows<{ act_id: string | null; excerpt: string | null }>(`SELECT act_id, excerpt FROM proposal_items WHERE proposal_id = ? ORDER BY sort`, id)
    expect(lead).toEqual({ act_id: null, excerpt: 'A search excerpt.' })
    expect(await rows(`SELECT decider_id, kind, occurred_on, body FROM acts WHERE id = ?`, found.act_id)).toEqual([{ decider_id: 'ann', kind: 'says', occurred_on: '2026-11-10', body: 'Some words from the article.' }])
    expect(await rows(`SELECT s.url, r.passage FROM reports r JOIN sources s ON s.id = r.source_id WHERE r.act_id = ?`, found.act_id)).toEqual([
      { url: 'https://news.example/propose-came-in', passage: 'Ann said: Some words from the article.' },
    ])
    expect(await rows(`SELECT reviewer_id, question_id, alignment, weight FROM reviews WHERE act_id = ?`, found.act_id)).toEqual([{ reviewer_id: NEWS_READER_ID, question_id: 'hot', alignment: 'aligned', weight: 'clear' }])
    expect(await rows(`SELECT submitted_by FROM proposals WHERE id = ?`, id)).toEqual([{ submitted_by: NEWS_READER_ID }])
  })

  it("writes a signed-in reader's submission as their own review", async () => {
    const answer = (await (await send('/api/proposals', proposal({ source_url: 'https://news.example/own-review' }))).json()) as { proposal_id: string }
    const [row] = await rows<{ act_id: string }>(`SELECT act_id FROM proposal_items WHERE proposal_id = ?`, answer.proposal_id)
    expect(await rows(`SELECT reviewer_id, alignment FROM reviews WHERE act_id = ?`, row.act_id)).toEqual([{ reviewer_id: personId, alignment: 'aligned' }])
  })

  it('keeps an act the model could not date, undated', async () => {
    const id = await propose('undated', [draftItem()])
    expect(await rows(`SELECT a.occurred_on FROM acts a JOIN proposal_items i ON i.act_id = a.id WHERE i.proposal_id = ?`, id)).toEqual([{ occurred_on: null }])
  })

  it('gives an item that came with no weight the usual one for its kind', async () => {
    const id = await propose('usual-weight', [draftItem(), draftItem({ decider_id: 'bob', kind: 'commits' }), draftItem({ decider_id: 'eve', kind: 'does', reading: 'against' })])
    expect((await itemsOf(id)).map((i) => [i.decider_id, i.weight])).toEqual([
      ['ann', 'clear'],
      ['bob', 'concrete'],
      ['eve', 'concrete'],
    ])
  })

  it('keeps the weight an item came with', async () => {
    const id = await propose('given-weight', [draftItem({ weight: 'passing' }), draftItem({ decider_id: 'bob', kind: 'does', weight: 'passing' }), draftItem({ decider_id: 'eve', weight: 'concrete' })])
    expect((await itemsOf(id)).map((i) => [i.decider_id, i.weight])).toEqual([
      ['ann', 'passing'],
      ['bob', 'passing'],
      ['eve', 'concrete'],
    ])
  })

  it('gives a lead no weight, whatever came with it', async () => {
    const id = await propose('lead-weight', [draftItem({ reading: null }), draftItem({ decider_id: 'bob', kind: 'does', reading: null, weight: 'concrete' })], {}, 'news_search')
    expect((await itemsOf(id)).map((i) => [i.decider_id, i.weight])).toEqual([
      ['ann', null],
      ['bob', null],
    ])
  })

  it('stores the passage an item came with, and none for an item without one', async () => {
    const id = await propose('passage', [draftItem({ passage: 'Ann Alpha said some words from the article. Then she left.' }), draftItem({ decider_id: 'bob' })])
    expect((await itemsOf(id)).map((i) => i.passage)).toEqual(['Ann Alpha said some words from the article. Then she left.', null])
  })

  it('stores why a lead’s article was not read, and nothing when no reason is given', async () => {
    const unread = await propose('unread', [draftItem({ reading: null })], { unread: 'no_text' }, 'news_search')
    const read = await propose('read', [draftItem()])
    expect(await rows(`SELECT id, unread FROM proposals WHERE id IN (?, ?) ORDER BY unread IS NULL`, unread, read)).toEqual([
      { id: unread, unread: 'no_text' },
      { id: read, unread: null },
    ])
  })

  it('stores the text either side of a passage against its item, only for the items that have it', async () => {
    const id = await propose('context', [draftItem(), draftItem({ decider_id: 'bob', context: { before: 'The paragraph before.', after: 'The paragraph after.' } })])
    const [, bob] = await itemsOf(id)
    expect(await rows(`SELECT proposal_id, proposal_item_id, before, after FROM proposal_contexts WHERE proposal_id = ?`, id)).toEqual([
      { proposal_id: id, proposal_item_id: bob.id, before: 'The paragraph before.', after: 'The paragraph after.' },
    ])
    expect((await itemsOf(id)).filter((c) => c.quote.includes('The paragraph before.') || c.passage?.includes('The paragraph before.'))).toEqual([])
  })

  it('stores the people the article only names', async () => {
    const id = await propose('mentions', [draftItem()], { mentions: [{ decider_id: 'bob', words: 'Bob Beta was absent' }, { decider_id: 'eve', words: 'Eve Epsilon did not comment' }] })
    expect(await rows(`SELECT decider_id, words FROM proposal_mentions WHERE proposal_id = ? ORDER BY decider_id`, id)).toEqual([
      { decider_id: 'bob', words: 'Bob Beta was absent' },
      { decider_id: 'eve', words: 'Eve Epsilon did not comment' },
    ])
  })

  it('writes no context or mention for a draft that has none', async () => {
    const id = await propose('bare', [draftItem()])
    expect(await rows(`SELECT id FROM proposal_contexts WHERE proposal_id = ?1 UNION ALL SELECT id FROM proposal_mentions WHERE proposal_id = ?1`, id)).toEqual([])
  })

  it('writes nothing when a draft names an unknown person as only named', async () => {
    const before = await totals()
    const url = 'https://news.example/propose-unknown-mention'
    const result = await (await tracker()).propose({ source: { url, title: null }, note: null, items: [draftItem()], mentions: [{ decider_id: 'no-such-person', words: 'Was absent' }] }, 'model')
    expect(result).toEqual({ ok: false, status: 400, error: 'Unknown question or decider.' })
    expect(await totals()).toEqual(before)
    expect(await count('proposal_mentions WHERE decider_id = \'no-such-person\'')).toBe(0)
  })
})

describe('Tracker.propose: calls that arrive together', () => {
  const lead = (url: string, quote = 'Ann Alpha said something.'): ProposalDraft => ({ source: { url, title: null }, note: null, items: [{ question_id: 'hot', decider_id: 'ann', kind: 'says', occurred_on: null, quote, reading: null }] })
  const itemsFrom = (url: string) => rows(`SELECT i.id FROM proposal_items i JOIN proposals p ON p.id = i.proposal_id JOIN sources s ON s.id = p.source_id WHERE s.url = ?`, url)
  const queuedBy = (results: Awaited<ReturnType<Tracker['propose']>>[]) => results.map((r) => (r.ok ? r.queued : r.error))

  it('queues a lead once when three calls propose it from a source already on file', async () => {
    const url = 'https://news.example/together-known'
    const room = await tracker()
    await room.catalogue({ url, title: null })
    const results = await Promise.all([room.propose(lead(url), 'news_search'), room.propose(lead(url), 'news_search'), room.propose(lead(url), 'news_search')])
    expect(queuedBy(results)).toEqual([1, 0, 0])
    expect(await itemsFrom(url)).toHaveLength(1)
  })

  it('queues a lead once when three calls propose it from a new source', async () => {
    const url = 'https://news.example/together-new'
    const room = await tracker()
    const results = await Promise.all([room.propose(lead(url), 'news_search'), room.propose(lead(url), 'news_search'), room.propose(lead(url), 'news_search')])
    expect(queuedBy(results)).toEqual([1, 0, 0])
    expect(await rows(`SELECT id FROM sources WHERE url = ?`, url)).toHaveLength(1)
    expect(await itemsFrom(url)).toHaveLength(1)
  })

  it('writes one act when a model reading and the same reading arrive together', async () => {
    const url = 'https://news.example/together-model'
    const room = await tracker()
    await room.catalogue({ url, title: null })
    const reading: ProposalDraft = { source: { url, title: null }, note: null, items: [{ question_id: 'hot', decider_id: 'eve', kind: 'says', occurred_on: null, quote: 'Eve Epsilon said she backs it.', reading: 'aligned' }] }
    expect(queuedBy(await Promise.all([room.propose(reading, 'model'), room.propose(reading, 'model')]))).toEqual([1, 0])
    expect(await rows(`SELECT a.id FROM acts a JOIN reports r ON r.act_id = a.id JOIN sources s ON s.id = r.source_id WHERE s.url = ?`, url)).toHaveLength(1)
  })

  it('answers one of two posts of the same evidence at once as a duplicate', async () => {
    const sent = proposal({ decider_id: 'fay', source_url: 'https://news.example/together-posted' })
    const answers = await Promise.all([send('/api/proposals', sent), send('/api/proposals', sent)].map(async (res) => (await res).json()))
    expect(answers).toEqual(expect.arrayContaining([QUEUED, DUPLICATE]))
  })

  it('still runs a call queued behind one that threw', async () => {
    const room = await tracker()
    const unknownMention: ProposalDraft = { ...lead('https://news.example/together-threw'), mentions: [{ decider_id: 'no-such-person', words: 'Named in passing.' }] }
    const [refused, queued] = await Promise.all([room.propose(unknownMention, 'model'), room.propose(lead('https://news.example/together-after'), 'news_search')])
    expect(refused).toMatchObject({ ok: false, status: 400 })
    expect(queued).toMatchObject({ ok: true, queued: 1 })
  })
})

describe('evidence on a question that is archived or not put to the person', () => {
  const NOT_PUT_TO_DAN = { error: '"Hot Topic" is not put to Dan Delta.' }

  it.each([
    ['someone with no seat in any body the question is put to', { decider_id: 'dan' }, NOT_PUT_TO_DAN],
    ['someone whose seat is in another body', { decider_id: 'cara' }, { error: '"Hot Topic" is not put to Cara Gamma.' }],
    ['someone seated outside the chamber the question names', { question_id: 'upper-only' }, { error: '"Upper Only" is not put to Ann Alpha.' }],
    ['someone an ask does not name', { question_id: 'ask-bob' }, { error: '"Schedule It" is not put to Ann Alpha.' }],
    ['an archived question', { question_id: 'shelved' }, { error: '"Shelved Topic" is archived, so nothing more is added to its record.' }],
    ['an open step under an archived question', { question_id: 'under-shelved' }, { error: '"Step Under Shelved" is under "Shelved Topic", which is archived, so nothing more is added to its record.' }],
    ['an open step under a closed question', { question_id: 'under-closed' }, { error: '"Step Under Closed" is under "Closed Topic", which is closed, so nothing more is added to its record.' }],
  ])('refuses a member’s evidence for %s and writes nothing', async (_, over, error) => {
    const before = await totals()
    const res = await send('/api/proposals', proposal({ ...over, source_url: `https://news.example/refused-${crypto.randomUUID()}` }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual(error)
    expect(await totals()).toEqual(before)
  })

  it.each([
    ['a question whose closing date lies ahead', { question_id: 'closing' }],
    ['a question that has closed', { question_id: 'closed' }],
    ['the person an ask names', { question_id: 'ask-bob', decider_id: 'bob' }],
    ['someone seated in a second body the question is put to', { decider_id: 'bob' }],
  ])('takes a member’s evidence for %s', async (_, over) => {
    const res = await send('/api/proposals', proposal({ ...over, source_url: `https://news.example/taken-${crypto.randomUUID()}` }))
    expect(await res.json()).toEqual(QUEUED)
  })

  it('takes evidence for someone added by a write that skipped the sync log, after the record was built', async () => {
    expect(await (await send('/api/proposals', proposal({ source_url: 'https://news.example/before-seeding' }))).json()).toEqual(QUEUED)
    await (await tracker()).catalogue({ url: 'https://news.example/builds-the-record', title: null })
    expect((await send('/api/proposals', proposal({ decider_id: 'gus', source_url: 'https://news.example/unseeded' }))).status).toBe(400)
    await env.DB.batch(
      [
        `INSERT INTO deciders (id, slug, name, sort_name) VALUES ('gus', 'gus-eta', 'Gus Eta', 'Eta, Gus')`,
        `INSERT INTO seats (id, body_id, label) VALUES ('s-gus', 'congress', 'Seat 4')`,
        `INSERT INTO roles (id, seat_id, decider_id) VALUES ('r-gus', 's-gus', 'gus')`,
      ].map((sql) => env.DB.prepare(sql)),
    )
    expect(await (await send('/api/proposals', proposal({ decider_id: 'gus', source_url: 'https://news.example/seeded' }))).json()).toEqual(QUEUED)
  })

  it('refuses an editor’s evidence the same way', async () => {
    const { send: sendAsEditor } = await editor('refused-editor@reader.test')
    const res = await sendAsEditor('/api/proposals', proposal({ decider_id: 'dan', source_url: 'https://news.example/refused-editor' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual(NOT_PUT_TO_DAN)
  })

  it('refuses a signed-out reader before looking at the evidence', async () => {
    const res = await post('/api/proposals', proposal({ decider_id: 'dan', source_url: 'https://news.example/refused-signed-out' }))
    expect(res.status).toBe(401)
  })

  it('leaves out of a model’s reading the acts that cannot be taken and queues the rest', async () => {
    const url = 'https://news.example/refused-model'
    const act = (over: Partial<ProposalDraft['items'][number]>) => ({ question_id: 'hot', decider_id: 'ann', kind: 'says' as const, occurred_on: null, quote: 'Some words from the article.', reading: 'aligned' as const, ...over })
    const result = await (await tracker()).propose({ source: { url, title: null }, note: null, items: [act({ decider_id: 'dan' }), act({}), act({ question_id: 'shelved' })] }, 'model')
    expect(result).toMatchObject({ ok: true, queued: 1 })
    expect((await claims()).filter((c) => c.url === url).map((c) => [c.question_id, c.decider_id])).toEqual([['hot', 'ann']])
  })

  it('queues nothing and keeps the source when no act in a model’s reading can be taken', async () => {
    const url = 'https://news.example/refused-model-all'
    const result = await (await tracker()).propose({ source: { url, title: null }, note: null, items: [{ question_id: 'hot', decider_id: 'dan', kind: 'says', occurred_on: null, quote: 'Dan Delta said something.', reading: 'aligned' }] }, 'model')
    expect(result).toMatchObject({ ok: true, queued: 0, proposal_id: null })
    expect(await rows(`SELECT id FROM sources WHERE url = ?`, url)).toHaveLength(1)
    expect(await rows(`SELECT id FROM acts WHERE decider_id = 'dan'`)).toEqual([])
  })
})

// Last in the file: it fills the queue for every test after it.
describe('POST /api/proposals: an editor’s own submission', () => {
  type Answer = { ok: boolean; duplicate: boolean; published: boolean; proposal_id: string }
  const answerOf = async (res: Promise<Response>) => (await (await res).json()) as Answer
  const proposalRow = async (id: string) => (await rows(`SELECT origin, submitted_by, status, reviewed_by FROM proposals WHERE id = ?`, id))[0]
  const decisionsOn = (proposalId: string) =>
    rows<{ question_id: string; alignment: string; weight: string; decided_by: string; decided_at: string }>(
      `SELECT d.question_id, d.alignment, d.weight, d.decided_by, d.decided_at FROM decisions d JOIN proposal_items i ON i.act_id = d.act_id WHERE i.proposal_id = ?`,
      proposalId,
    )
  const today = async () => buildTracker(await loadRecord(env.DB), new Date().toISOString().slice(0, 10))
  const waitingIds = async () => buildWaiting(await today(), await rows<Proposal>(`SELECT * FROM proposals`), await rows<ProposalItem>(`SELECT * FROM proposal_items`)).map((w) => w.proposal.id)

  it('is published as it is stored, by the editor’s own decision at the Worker’s time', async () => {
    const own = await editor('adds-directly@reader.test')
    const before = new Date().toISOString()
    const answer = await answerOf(own.send('/api/proposals', proposal({ decider_id: 'bob', kind: 'commits', source_url: 'https://news.example/own-published', decided_by: 'someone-else' })))
    const after = new Date().toISOString()
    expect(answer).toEqual({ ok: true, duplicate: false, published: true, proposal_id: expect.any(String) })

    const made = await decisionsOn(answer.proposal_id)
    expect(made).toEqual([{ question_id: 'hot', alignment: 'aligned', weight: 'concrete', decided_by: own.personId, decided_at: expect.any(String) }])
    expect(made[0].decided_at >= before && made[0].decided_at <= after).toBe(true)
    expect(await proposalRow(answer.proposal_id)).toEqual({ origin: 'reader', submitted_by: own.personId, status: 'reviewed', reviewed_by: own.personId })
    expect(await rows(`SELECT reviewed_at FROM proposals WHERE id = ?`, answer.proposal_id)).toEqual([{ reviewed_at: made[0].decided_at }])

    // On the record as checked, in the feed at the time of the decision, and nowhere among what waits.
    const tracker = await today()
    const [{ act_id }] = await rows<{ act_id: string }>(`SELECT act_id FROM proposal_items WHERE proposal_id = ?`, answer.proposal_id)
    expect(tracker.recordFor(tracker.questionById.get('hot')!, 'bob').find((e) => e.act.id === act_id)).toMatchObject({ checked: true, reading: { alignment: 'aligned' } })
    expect(buildStories(tracker).find((s) => s.source.url === 'https://news.example/own-published')).toMatchObject({ at: made[0].decided_at })
    expect(await waitingIds()).not.toContain(answer.proposal_id)
  })

  it('reaches an open page already reviewed, never as waiting', async () => {
    const own = await editor('adds-live@reader.test')
    const socket = await partySocket()
    socket.send({ subscribe: 'proposals' })
    const sent = (channel: string) => socket.frames.filter((f) => f.channel === channel).flatMap((f) => f.ops.map((op) => op.value))
    await until(() => sent('proposals').length > 0)
    const { proposal_id } = await answerOf(own.send('/api/proposals', proposal({ decider_id: 'eve', source_url: 'https://news.example/own-live' })))
    await until(() => sent('proposals').some((p) => p.id === proposal_id))
    expect(sent('proposals').filter((p) => p.id === proposal_id).map((p) => p.status)).toEqual(['reviewed'])
    expect(sent('decisions').filter((d) => d.decided_by === own.personId)).toHaveLength(1)
    socket.close()
  })

  it('on a sub-question is one decision there, which the counting rules carry up', async () => {
    const own = await editor('adds-under@reader.test')
    const { proposal_id } = await answerOf(own.send('/api/proposals', proposal({ question_id: 'ask-bob', decider_id: 'bob', source_url: 'https://news.example/own-under' })))
    expect((await decisionsOn(proposal_id)).map((d) => d.question_id)).toEqual(['ask-bob'])
    const [{ act_id }] = await rows<{ act_id: string }>(`SELECT act_id FROM proposal_items WHERE proposal_id = ?`, proposal_id)
    const tracker = await today()
    expect(tracker.recordFor(tracker.questionById.get('hot')!, 'bob').find((e) => e.act.id === act_id)).toMatchObject({ checked: true })
  })

  it('answers a repeat as a repeat and decides nothing more', async () => {
    const own = await editor('adds-twice@reader.test')
    const sent = proposal({ decider_id: 'fay', source_url: 'https://news.example/own-twice' })
    const first = await answerOf(own.send('/api/proposals', sent))
    expect(first.published).toBe(true)
    expect(await answerOf(own.send('/api/proposals', sent))).toEqual(DUPLICATE)
    expect(await rows(`SELECT id FROM decisions WHERE decided_by = ?`, own.personId)).toHaveLength(1)
  })

  it('leaves a member’s waiting proposal waiting when an editor sends the same one', async () => {
    const own = await editor('adds-after@reader.test')
    const sent = proposal({ decider_id: 'bob', source_url: 'https://news.example/member-first' })
    const { proposal_id } = await answerOf(send('/api/proposals', sent))
    expect(await answerOf(own.send('/api/proposals', sent))).toEqual(DUPLICATE)
    expect(await waitingIds()).toContain(proposal_id)
    expect(await decisionsOn(proposal_id)).toEqual([])
  })

  it('goes by the role in the session, not the public copy of it', async () => {
    const member = await reader('says-editor@reader.test')
    await env.DB.prepare(`UPDATE people SET role = 'editor' WHERE id = ?`).bind(member.personId).run()
    const waits = await answerOf(member.send('/api/proposals', proposal({ source_url: 'https://news.example/copy-says-editor' })))
    expect(waits.published).toBe(false)
    expect(await waitingIds()).toContain(waits.proposal_id)

    const own = await editor('says-member@reader.test')
    await env.DB.prepare(`UPDATE people SET role = 'member' WHERE id = ?`).bind(own.personId).run()
    expect((await answerOf(own.send('/api/proposals', proposal({ source_url: 'https://news.example/copy-says-member' })))).published).toBe(true)
  })

  it('is published from the MCP tool too, when the editor is signed in and sent no key', async () => {
    const own = await editor('adds-by-mcp@reader.test')
    const client = await mcpClient(undefined, undefined, own.cookie)
    const { submitter_note: _, ...evidence } = proposal({ source_url: 'https://news.example/own-mcp' })
    const { structuredContent } = await client.callTool({ name: 'submit_evidence', arguments: evidence })
    expect(structuredContent).toMatchObject({ queued: false, duplicate: false, published: true, url: 'https://sporelight.test/q/hot/ann-alpha' })
    expect(await decisionsOn((structuredContent as Answer).proposal_id)).toHaveLength(1)
    await client.close()
  })

  it('waits like anyone’s when it is sent with a key the editor made', async () => {
    const own = await editor('adds-by-key@reader.test')
    const made = await mailbox().call('/api/auth/api-key/create', { name: 'script' }, nextIp(), own.cookie)
    const { key } = (await made.json()) as { key: string }
    const client = await mcpClient(undefined, key)
    const { submitter_note: _, ...evidence } = proposal({ source_url: 'https://news.example/own-key' })
    const { structuredContent } = await client.callTool({ name: 'submit_evidence', arguments: evidence })
    expect(structuredContent).toMatchObject({ queued: true, published: false, sent_as: { id: own.personId } })
    expect(await waitingIds()).toContain((structuredContent as Answer).proposal_id)
    await client.close()
  })

  it('is never an agent’s: no route makes an agent an editor, and one made so by hand still waits', async () => {
    const client = await mcpClient()
    const agent = (await client.callTool({ name: 'sign_up', arguments: { name: 'Eager bot' } })).structuredContent as { id: string; api_key: string }
    await client.close()
    const admin = await editor('promotes-agents@reader.test')
    const promoted = await mailbox().call('/api/auth/admin/set-role', { userId: agent.id, role: 'editor' }, nextIp(), admin.cookie)
    expect(promoted.status).toBe(400)

    await env.DB.prepare(`UPDATE auth_users SET role = 'editor' WHERE id = ?`).bind(agent.id).run()
    const asAgent = await mcpClient(undefined, agent.api_key)
    const { submitter_note: _, ...evidence } = proposal({ source_url: 'https://news.example/agent-editor' })
    const { structuredContent } = await asAgent.callTool({ name: 'submit_evidence', arguments: evidence })
    expect(structuredContent).toMatchObject({ queued: true, published: false })
    const { proposal_id } = structuredContent as Answer
    expect(await proposalRow(proposal_id)).toEqual({ origin: 'reader', submitted_by: agent.id, status: 'pending', reviewed_by: null })
    expect(await decisionsOn(proposal_id)).toEqual([])
    expect(await waitingIds()).toContain(proposal_id)
    await asAgent.close()
  })
})

describe('POST /api/proposals: a full queue', () => {
  it('refuses a new proposal once 500 are pending', async () => {
    const pending = await count(`proposals WHERE status = 'pending'`)
    await env.DB.prepare(`INSERT INTO sources (id, url, created_at) VALUES ('filler', 'https://news.example/filler', '2026-11-01')`).run()
    const fill = Array.from({ length: 500 - pending }, (_, i) =>
      env.DB.prepare(`INSERT INTO proposals (id, source_id, origin, created_at) VALUES (?, 'filler', 'reader', '2026-11-01')`).bind(`filler-${i}`),
    )
    await env.DB.batch(fill)
    expect(await count(`proposals WHERE status = 'pending'`)).toBe(500)

    const before = await totals()
    const res = await send('/api/proposals', proposal({ source_url: 'https://news.example/one-too-many' }))
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ error: 'The review queue is full right now. Please try again later.' })
    expect(await totals()).toEqual(before)
  })

  it('takes proposals again once one is reviewed', async () => {
    await env.DB.prepare(`UPDATE proposals SET status = 'reviewed' WHERE id = 'filler-0'`).run()
    const res = await send('/api/proposals', proposal({ source_url: 'https://news.example/after-review' }))
    expect(await res.json()).toEqual(QUEUED)
  })
})
