import { env, exports } from 'cloudflare:workers'
import { getServerByName } from 'partyserver'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import worker from '../../worker/index.ts'
import type { SearchHit } from '../../worker/leads.ts'
import { MAX_READS_PER_RUN, searchNews, searchPast } from '../../worker/news.ts'
import { readingContext } from '../../worker/reader.ts'
import type { Tracker } from '../../worker/tracker.ts'
import { MAX_PAST_MONTHS, type NewsRun, type NewsStep, type PastSearch } from '../../shared/news-run.ts'
import { claims, editor, mcpClient, page, reader, rows, seed, stubbedReading } from './helpers.ts'

const NOW = new Date('2026-11-19T12:00:00Z')
const TODAY = NOW.toISOString().slice(0, 10)

// `closed` lapsed in 2020, so the news search leaves it alone. Under it, a step
// nobody closed. Under `cold`, which is open, a step that has lapsed and `closed-ask`,
// put to Eve alone. `closed-upper` is put to the upper chamber only, where
// nobody seeded sits. `shelved` is archived, and `shelved-step` sits under it.
beforeAll(async () => {
  await seed()
  await env.DB.batch(
    [
      `INSERT INTO questions (id, slug, body_id, parent_id, chamber, kind, title, short_title, is_hot, status, closed_on, archived_at) VALUES
        ('under-closed', 'under-closed', 'congress', 'closed', NULL, 'position', 'A step of the closed question?', 'Step under closed', 0, 'open', NULL, NULL),
        ('closed-step', 'closed-step', 'congress', 'cold', NULL, 'formal_act', 'Did they vote for the closed bill?', 'Closed bill vote', 0, 'lapsed', '2020-01-01', NULL),
        ('closed-upper', 'closed-upper', 'congress', NULL, 'upper', 'position', 'Closed upper question?', 'Upper Topic', 0, 'lapsed', '2020-01-01', NULL),
        ('shelved', 'shelved', 'congress', NULL, NULL, 'position', 'Shelved question?', 'Shelved Topic', 0, 'lapsed', '2020-01-01', '2021-01-01T00:00:00Z'),
        ('shelved-step', 'shelved-step', 'congress', 'shelved', NULL, 'position', 'A step of the shelved question?', 'Shelved step', 0, 'lapsed', '2020-01-01', NULL),
        ('closed-ask', 'closed-ask', 'congress', 'cold', NULL, 'position', 'Will Eve bring the closed bill to the floor?', 'Closed ask', 0, 'lapsed', '2020-01-01', NULL)`,
      `INSERT INTO question_deciders (id, question_id, decider_id) VALUES ('qd-closed-ask-eve', 'closed-ask', 'eve')`,
    ].map((sql) => env.DB.prepare(sql)),
  )
})

afterEach(() => {
  vi.restoreAllMocks()
})

const tracker = () => getServerByName<Env, Tracker>(env.Tracker, 'main')
const closed = { id: 'closed', short_title: 'Closed Topic', body_id: 'congress' }
const asked = (over: Partial<PastSearch> = {}): PastSearch => ({ question_id: 'closed', terms: 'Closed Topic bill', from: '2019-11-03', to: '2019-11-28', site: null, ...over })

const hit = (url: string): SearchHit => ({ url, title: 'Ann Alpha on the closed bill', description: 'Rep. Alpha spoke about the bill this week.', lastModifiedDate: '2024-03-02T09:00:00Z' })
const PUBLISHED = '<meta property="article:published_time" content="2019-11-06" />'
const said = 'Ann Alpha said: “I will vote for this bill when it reaches the floor.”'
const act = (over: Record<string, unknown> = {}) => ({
  person_id: 'ann',
  question_id: 'closed',
  kind: 'says',
  quote: 'I will vote for this bill when it reaches the floor',
  occurred_on: '2019-11-05',
  alignment: 'aligned',
  weight: 'clear',
  reason: 'A direct statement of how she will vote.',
  ...over,
})
const claimsAt = async (url: string) =>
  (await claims()).filter((c) => c.url === url).map(({ question_id, decider_id, origin, quote, occurred_on, reading }) => ({ question_id, decider_id, origin, quote, occurred_on, reading }))
const sourceOf = async (url: string) => (await rows<{ published_on: string | null; published_on_from: string | null }>(`SELECT published_on, published_on_from FROM sources WHERE url = ?`, url))[0]
const queriesOf = (s: ReturnType<typeof stubbedReading>) => s.websearch.mock.calls.map(([args]) => args.query)

describe('searchPast', () => {
  it('searches a closed question once for each month of the range, in the editor’s words, where the news search does not search it', async () => {
    const s = stubbedReading({ search: () => [], pages: {}, answer: () => ({ acts: [] }) })
    const steps: NewsStep[] = []
    const search = asked({ from: '2019-10-20', to: '2019-12-02' })
    const report = await searchPast(s.env, await tracker(), closed, search, NOW, (step) => steps.push(step))

    expect(queriesOf(s)).toEqual(['Closed Topic bill October 2019', 'Closed Topic bill November 2019', 'Closed Topic bill December 2019'])
    expect(s.websearch.mock.calls[0][0]).toMatchObject({ gatewayId: env.AI_GATEWAY })
    expect(steps[0]).toEqual({ kind: 'plan', questions: ['Closed Topic'], queriesPerQuestion: 3, maxReads: MAX_READS_PER_RUN, past: search })
    expect(report).toEqual({ questions: [{ question: 'Closed Topic', hits: 0, read: 0, queued: 0, failed: 0 }], deferred: 0 })

    s.websearch.mockClear()
    await searchNews(s.env, await tracker(), NOW)
    expect(queriesOf(s).some((query) => query.includes('Closed Topic'))).toBe(false)
  })

  it('does not search a month that has not begun', async () => {
    const s = stubbedReading({ search: () => [], pages: {}, answer: () => ({ acts: [] }) })
    await searchPast(s.env, await tracker(), closed, asked({ from: '2026-10-01', to: '2027-03-31' }), NOW)
    expect(queriesOf(s)).toEqual(['Closed Topic bill October 2026', 'Closed Topic bill November 2026'])
  })

  it('queues what the model finds on the closed question, with the page’s own publish date on the source', async () => {
    const url = 'https://news.example/past-1'
    const s = stubbedReading({ search: () => [hit(url)], pages: { [url]: page(said, PUBLISHED) }, answer: () => ({ acts: [act()] }) })
    const report = await searchPast(s.env, await tracker(), closed, asked(), NOW)

    expect(report.questions[0]).toMatchObject({ read: 1, queued: 1 })
    expect(await claimsAt(url)).toEqual([
      { question_id: 'closed', decider_id: 'ann', origin: 'model', quote: 'I will vote for this bill when it reaches the floor', occurred_on: '2019-11-05', reading: 'aligned' },
    ])
    expect(await sourceOf(url)).toEqual({ published_on: '2019-11-06', published_on_from: 'page' })
    expect(s.run.mock.calls[0][1].messages[1].content).toContain(`${url}\nPublished 2019-11-06, according to the page`)
  })

  it('queues nothing from an article when the words the model quotes are not in it', async () => {
    const url = 'https://news.example/past-misquote'
    const s = stubbedReading({ search: () => [hit(url)], pages: { [url]: page(said, PUBLISHED) }, answer: () => ({ acts: [act({ quote: 'I will never vote for this bill' })] }) })
    const report = await searchPast(s.env, await tracker(), closed, asked(), NOW)

    expect(report.questions[0]).toMatchObject({ read: 1, queued: 0 })
    expect(await claimsAt(url)).toEqual([])
  })

  it('names a site in each search and reads only the results on it', async () => {
    const onSite = 'https://www.paper.example/past-site'
    const elsewhere = 'https://other.example/past-site'
    const s = stubbedReading({ search: () => [hit(elsewhere), hit(onSite)], pages: { [onSite]: page(said, PUBLISHED) }, answer: () => ({ acts: [act()] }) })
    const steps: NewsStep[] = []
    await searchPast(s.env, await tracker(), closed, asked({ site: 'paper.example' }), NOW, (step) => steps.push(step))

    expect(queriesOf(s)).toEqual(['Closed Topic bill November 2019 paper.example'])
    expect(s.fetcher.mock.calls.map(([fetched]) => String(fetched))).toEqual([onSite])
    expect(steps[1]).toMatchObject({ kind: 'searched', hits: 1, named: 1 })
    expect(await claimsAt(elsewhere)).toEqual([])
  })

  it('queues nothing for someone the question is not put to, and keeps the article as read', async () => {
    const url = 'https://news.example/past-not-put'
    const s = stubbedReading({ search: () => [hit(url)], pages: { [url]: page(said, PUBLISHED) }, answer: () => ({ acts: [act({ question_id: 'closed-upper' })] }) })
    const steps: NewsStep[] = []
    const upper = { id: 'closed-upper', short_title: 'Upper Topic', body_id: 'congress' }
    const report = await searchPast(s.env, await tracker(), upper, asked({ question_id: 'closed-upper' }), NOW, (step) => steps.push(step))

    expect(report.questions[0]).toMatchObject({ read: 1, queued: 0 })
    expect(await claimsAt(url)).toEqual([])
    expect(steps.at(-1)).toMatchObject({ kind: 'read', outcome: 'nothing', detail: expect.stringContaining('not put to that person') })
    expect(await rows(`SELECT r.outcome FROM article_reads r JOIN sources s ON s.id = r.source_id WHERE s.url = ?`, url)).toEqual([{ outcome: 'no_acts' }])
  })

  it('reads an ask only for the people it is put to', async () => {
    const [aboutAnn, aboutEve] = ['https://news.example/past-ask-ann', 'https://news.example/past-ask-eve']
    const eveSaid = 'Eve Epsilon said: “I will bring this bill to the floor before the session ends.”'
    const s = stubbedReading({
      search: () => [hit(aboutAnn), { ...hit(aboutEve), title: 'Eve Epsilon on the closed bill', description: 'Rep. Epsilon spoke about the bill this week.' }],
      pages: { [aboutEve]: page(eveSaid, PUBLISHED) },
      answer: () => ({ acts: [act({ person_id: 'eve', question_id: 'closed-ask', quote: 'I will bring this bill to the floor before the session ends' })] }),
    })
    const steps: NewsStep[] = []
    const ask = { id: 'closed-ask', short_title: 'Closed ask', body_id: 'congress' }
    const report = await searchPast(s.env, await tracker(), ask, asked({ question_id: 'closed-ask' }), NOW, (step) => steps.push(step))

    expect(steps).toContainEqual(expect.objectContaining({ kind: 'searched', hits: 2, named: 1 }))
    expect(s.fetcher.mock.calls.map(([input]) => String(input instanceof Request ? input.url : input))).toEqual([aboutEve])
    expect(report.questions).toEqual([{ question: 'Closed ask', hits: 2, read: 1, queued: 1, failed: 0 }])
    expect((await claimsAt(aboutEve)).map((c) => [c.question_id, c.decider_id])).toEqual([['closed-ask', 'eve']])
  })

  it('gives the model a sub-question that has closed, which reading for the news search leaves out', async () => {
    const url = 'https://news.example/past-step'
    const s = stubbedReading({ search: () => [hit(url)], pages: { [url]: page(said, PUBLISHED) }, answer: () => ({ acts: [] }) })
    await searchPast(s.env, await tracker(), { id: 'cold', short_title: 'Cold Topic', body_id: 'congress' }, asked({ question_id: 'cold' }), NOW)
    expect(s.run.mock.calls[0][1].messages[1].content).toContain('"question_id": "closed-step"')

    const ann = [{ id: 'ann', name: 'Ann Alpha' }]
    expect((await readingContext(env.DB, 'cold', ann, TODAY))?.subQuestions).toEqual([])
    expect((await readingContext(env.DB, 'cold', ann, TODAY, true))?.people[0].questions).toEqual(['cold', 'closed-step'])
  })

  it('gives the model no sub-question or linked question that takes no evidence, past coverage or not', async () => {
    await env.DB.batch(
      [
        `INSERT INTO questions (id, slug, body_id, parent_id, kind, title, short_title, is_hot, status, archived_at) VALUES ('shelved-under-cold', 'shelved-under-cold', 'congress', 'cold', 'position', 'a shelved step', 'Shelved under cold', 0, 'open', '2021-01-01T00:00:00Z')`,
        `INSERT INTO question_relations (id, question_id, related_id, kind) VALUES ('rel-shelved', 'cold', 'shelved', 'related'), ('rel-under-closed', 'cold', 'under-closed', 'related'), ('rel-closed', 'cold', 'closed', 'related')`,
      ].map((sql) => env.DB.prepare(sql)),
    )
    const context = async (id: string, past: boolean) => {
      const read = (await readingContext(env.DB, id, [], TODAY, past))!
      return [read.subQuestions.map((q) => q.id), read.relatedQuestions.map((q) => q.id)]
    }
    expect(await context('cold', false)).toEqual([[], []])
    expect(await context('cold', true)).toEqual([['closed-step', 'closed-ask'], ['closed']])
    expect(await context('closed', true)).toEqual([[], []])
    expect(await context('shelved', true)).toEqual([[], []])
  })

  it('reads at most MAX_READS_PER_RUN articles in a run, and the same search run again reads the rest', async () => {
    const urls = Array.from({ length: MAX_READS_PER_RUN + 3 }, (_, i) => `https://news.example/past-cap-${i}`)
    const pages = Object.fromEntries(urls.map((url) => [url, page('Nothing of note.')]))
    const first = stubbedReading({ search: () => urls.map(hit), pages, answer: () => ({ acts: [] }) })
    const report = await searchPast(first.env, await tracker(), closed, asked(), NOW)
    expect(report.questions[0].read).toBe(MAX_READS_PER_RUN)
    expect(report.deferred).toBe(3)
    vi.restoreAllMocks()

    const second = stubbedReading({ search: () => urls.map(hit), pages, answer: () => ({ acts: [] }) })
    const again = await searchPast(second.env, await tracker(), closed, asked(), NOW)
    expect(second.fetcher.mock.calls.map(([fetched]) => String(fetched))).toEqual(urls.slice(MAX_READS_PER_RUN))
    expect(again.deferred).toBe(0)
  })
})

describe('/api/editor/past-search', () => {
  const PATH = '/api/editor/past-search'
  const send = (body: unknown, headers: Record<string, string> = {}) =>
    exports.default.fetch(`http://sporelight.test${PATH}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
  const runCount = async () => (await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM news_runs`))[0].n

  let editorCookie = ''
  beforeAll(async () => {
    editorCookie = (await editor('past-editor@reader.test')).cookie
  })

  async function agentKey(name: string) {
    const signedUp = (await (await mcpClient()).callTool({ name: 'sign_up', arguments: { name } })) as { structuredContent: { api_key: string } }
    return signedUp.structuredContent.api_key
  }

  it('is refused to a signed-out reader, a member and an agent, and searches nothing', async () => {
    const websearch = vi.spyOn(env.AI, 'websearch')
    const before = await runCount()
    const member = (await reader('past-member@reader.test')).cookie
    const agent = await agentKey('Past coverage bot')

    expect((await send(asked())).status).toBe(401)
    expect((await send(asked(), { cookie: 'better-auth.session_token=not-a-real-session' })).status).toBe(401)
    expect((await send(asked(), { cookie: member })).status).toBe(403)
    const asAgent = await send(asked(), { 'x-api-key': agent })
    expect(asAgent.status).toBe(403)
    expect(await asAgent.json()).toEqual({ error: 'Only editors can do this.' })

    expect(websearch).not.toHaveBeenCalled()
    expect(await runCount()).toBe(before)
  })

  it.each([
    ['no question', { question_id: undefined }, 400, 'question_id: Invalid input: expected string, received undefined'],
    ['a range that ends before it starts', { from: '2019-12-01' }, 400, 'to: The last day is before the first.'],
    ['a range longer than one run covers', { from: '2018-11-01' }, 400, `to: One run covers at most ${MAX_PAST_MONTHS} months. Search a longer stretch as several runs.`],
    ['a range that has not begun', { from: '2999-01-01', to: '2999-02-01' }, 400, 'from: The first day is after today.'],
    ['a site that is not a host name', { site: 'the paper' }, 400, 'site: Give the site as a host name, such as example.com, or the address of a page on it.'],
    ['a run id that is not a UUID', { run_id: '../other' }, 400, 'Expected a run_id that is a UUID.'],
    ['a question that does not exist', { question_id: 'no-such-question' }, 404, 'Unknown question.'],
    ['an archived question', { question_id: 'shelved' }, 400, '"Shelved Topic" is archived, so nothing more is added to its record.'],
    ['a question under an archived one', { question_id: 'shelved-step' }, 400, '"Shelved step" is under "Shelved Topic", which is archived, so nothing more is added to its record.'],
    ['an open question under a closed one', { question_id: 'under-closed' }, 400, '"Step under closed" is under "Closed Topic", which is closed, so nothing more is added to its record.'],
  ])('refuses %s, without searching or recording a run', async (_, over, status, error) => {
    const websearch = vi.spyOn(env.AI, 'websearch')
    const before = await runCount()
    const res = await send({ ...asked(), ...over }, { cookie: editorCookie })
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error })
    expect(websearch).not.toHaveBeenCalled()
    expect(await runCount()).toBe(before)
  })

  it('answers 503, and records no run, when the question cannot be looked up', async () => {
    const websearch = vi.spyOn(env.AI, 'websearch')
    const before = await runCount()
    const lookupFails = new Proxy(env.DB, {
      get(db, key) {
        if (key !== 'prepare') return Reflect.get(db, key)
        return (sql: string) => {
          if (sql.includes('JOIN questions root')) throw new Error('D1 is not answering')
          return db.prepare(sql)
        }
      },
    })
    const res = await worker.fetch(
      new Request(`http://sporelight.test${PATH}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: editorCookie }, body: JSON.stringify(asked()) }) as Request<unknown, IncomingRequestCfProperties>,
      { ...env, DB: lookupFails } as unknown as Env,
      { waitUntil: () => {} } as unknown as ExecutionContext,
    )

    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: expect.stringContaining('The search could not be checked') })
    expect(websearch).not.toHaveBeenCalled()
    expect(await runCount()).toBe(before)
  })

  it('records the run as started by an editor, with what was searched for, and lists it among the searches made for its question', async () => {
    const url = 'https://news.example/past-recorded'
    const s = stubbedReading({ search: () => [hit(url)], pages: { [url]: page(said, PUBLISHED) }, answer: () => ({ acts: [act()] }) })
    const runId = crypto.randomUUID()
    const search = asked({ site: 'news.example' })
    const started = await worker.fetch(
      new Request(`http://sporelight.test${PATH}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: editorCookie }, body: JSON.stringify({ ...search, run_id: runId, site: 'https://www.news.example/topic/bills' }) }) as Request<unknown, IncomingRequestCfProperties>,
      s.env,
      { waitUntil: () => {} } as unknown as ExecutionContext,
    )
    expect(started.status).toBe(200)
    expect(await started.json()).toEqual({ questions: [{ question: 'Closed Topic', hits: 1, read: 1, queued: 1, failed: 0 }], deferred: 0 })

    const get = async <T>(path: string) => (await (await exports.default.fetch(`http://sporelight.test${path}`, { headers: { cookie: editorCookie } })).json()) as T
    const { run, steps } = await get<{ run: NewsRun; steps: NewsStep[] }>(`/api/editor/news-runs/${runId}`)
    expect(run).toMatchObject({ id: runId, started_by: 'editor', outcome: 'searched', past: search })
    expect(steps.map((step) => step.kind)).toEqual(['plan', 'searched', 'reading', 'read'])

    vi.spyOn(env.AI, 'websearch').mockImplementation(async () => Response.json({ items: [] }))
    const newsRunId = crypto.randomUUID()
    await exports.default.fetch('http://sporelight.test/api/editor/news-search', { method: 'POST', headers: { 'content-type': 'application/json', cookie: editorCookie }, body: JSON.stringify({ run_id: newsRunId }) })
    const every = (await get<{ runs: NewsRun[] }>('/api/editor/news-runs')).runs
    expect(every.find((r) => r.id === newsRunId)).toMatchObject({ past: null })
    expect(every.find((r) => r.id === runId)).toMatchObject({ past: search })
    expect((await get<{ runs: NewsRun[] }>('/api/editor/news-runs?past_of=closed')).runs.map((r) => r.id)).toEqual([runId])
    expect((await get<{ runs: NewsRun[] }>('/api/editor/news-runs?past_of=hot')).runs).toEqual([])
  })
})
