import { env } from 'cloudflare:workers'
import { getServerByName } from 'partyserver'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SearchHit } from '../../worker/leads.ts'
import { searchNews } from '../../worker/news.ts'
import type { Tracker } from '../../worker/tracker.ts'
import { DEFAULT_DATE_STYLE } from '../../shared/schema.ts'
import { claims, editor, partyWrite, rows, seed } from './helpers.ts'

const NOW = new Date('2026-11-19T12:00:00Z')

// Every query gets the same results, so the second query onward also shows that a
// hit already queued is not queued again.
const HITS: SearchHit[] = [
  { url: 'https://news.example/ann', title: 'Ann Alpha backs the plan', description: 'Rep. Alpha said on Monday she would vote for it.', lastModifiedDate: '2026-11-18T09:00:00Z' },
  { url: 'https://news.example/bob', title: 'Senator speaks', description: 'Bob Beta, who sits in the Senate, came out against it.' },
  { url: 'https://news.example/both', title: 'Ann Alpha and Bob Beta trade words', description: 'The two disagreed on the floor.' },
  { url: 'https://news.example/cara', title: 'Cara Gamma weighs in', description: 'Cara Gamma sits on a demo council only.' },
  { url: 'https://news.example/dan', title: 'Dan Delta weighs in', description: 'Dan Delta holds no seat.' },
  { url: 'https://news.example/nobody', title: 'The plan, explained', description: 'A long explainer naming nobody on the roster.' },
]

function stubbedEnv(respond: (query: string) => Response | Promise<Response> = () => Response.json({ items: HITS })) {
  const websearch = vi.fn(async ({ query }: { query: string }) => respond(query))
  return { env: { ...env, AI: { websearch } } as unknown as Env, websearch }
}

const tracker = () => getServerByName<Env, Tracker>(env.Tracker, 'main')

const leads = async () =>
  (await claims())
    .map(({ url, question_id, decider_id, origin, reading, occurred_on }) => ({ url, question_id, decider_id, origin, reading, occurred_on }))
    .sort((a, b) => a.url.localeCompare(b.url) || a.question_id.localeCompare(b.question_id) || a.decider_id.localeCompare(b.decider_id))

beforeAll(seed)

// Every article refuses the fetch, so each hit falls back to a lead built from
// the search excerpt. Reading articles is tested in reading.test.ts.
beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('no', { status: 403 }))
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('searchNews', () => {
  it('searches only open, in-the-news, non-demo questions and queues hits naming the roster', async () => {
    const { env, websearch } = stubbedEnv()
    const report = await searchNews(env, await tracker(), NOW)

    const searched = (title: string) => websearch.mock.calls.some(([args]) => args.query.includes(`"${title}"`))
    // A question closed in the past, one not in the news and the demo body's
    // question are not searched; one whose closing date lies ahead still is.
    expect(['Hot Topic', 'Closing Topic', 'Cold Topic', 'Closed Topic', 'Demo Topic'].map(searched)).toEqual([true, true, false, false, false])

    // The hot question is put to the Senate as well, so Bob is on its roster. The
    // closing question is put to Congress alone, so only Ann is.
    expect(await leads()).toEqual([
      { url: 'https://news.example/ann', question_id: 'closing', decider_id: 'ann', origin: 'news_search', reading: null, occurred_on: null },
      { url: 'https://news.example/ann', question_id: 'hot', decider_id: 'ann', origin: 'news_search', reading: null, occurred_on: null },
      { url: 'https://news.example/bob', question_id: 'hot', decider_id: 'bob', origin: 'news_search', reading: null, occurred_on: null },
      { url: 'https://news.example/both', question_id: 'closing', decider_id: 'ann', origin: 'news_search', reading: null, occurred_on: null },
      { url: 'https://news.example/both', question_id: 'hot', decider_id: 'ann', origin: 'news_search', reading: null, occurred_on: null },
      { url: 'https://news.example/both', question_id: 'hot', decider_id: 'bob', origin: 'news_search', reading: null, occurred_on: null },
    ])
    // A lead puts forward no act, so its search date is the source's.
    expect(await rows(`SELECT published_on FROM sources WHERE url = 'https://news.example/ann'`)).toEqual([{ published_on: '2026-11-18' }])
    expect(report.error).toBeUndefined()
    expect(report.questions.map((q) => [q.question, q.queued])).toEqual([
      ['Hot Topic', 4],
      ['Closing Topic', 2],
    ])
  })

  it('leaves out an open question under a closed or archived one, until the one above is open and unarchived', async () => {
    await env.DB.batch(
      [
        `INSERT INTO questions (id, slug, body_id, parent_id, kind, title, short_title, is_hot, status, archived_at) VALUES
          ('shelved', 'shelved', 'congress', NULL, 'position', 'the shelved plan', 'Shelved Topic', 0, 'open', '2026-06-01T00:00:00.000Z'),
          ('under-shelved', 'under-shelved', 'congress', 'shelved', 'position', 'a step of the shelved plan', 'Under Shelved', 1, 'open', NULL),
          ('under-closed', 'under-closed', 'congress', 'closed', 'position', 'a step of the closed plan', 'Under Closed', 1, 'open', NULL)`,
      ].map((sql) => env.DB.prepare(sql)),
    )
    const searched = async () => {
      const { env, websearch } = stubbedEnv(() => Response.json({ items: [] }))
      await searchNews(env, await tracker(), NOW)
      return ['Under Shelved', 'Under Closed'].map((title) => websearch.mock.calls.some(([args]) => args.query.includes(`"${title}"`)))
    }
    try {
      expect(await searched()).toEqual([false, false])
      await env.DB.prepare(`UPDATE questions SET archived_at = NULL WHERE id = 'shelved'`).run()
      await env.DB.prepare(`UPDATE questions SET closed_on = '2999-01-01' WHERE id = 'closed'`).run()
      expect(await searched()).toEqual([true, true])
    } finally {
      await env.DB.prepare(`UPDATE questions SET closed_on = '2020-01-01' WHERE id = 'closed'`).run()
      await env.DB.prepare(`DELETE FROM questions WHERE id IN ('under-shelved', 'under-closed')`).run()
      await env.DB.prepare(`DELETE FROM questions WHERE id = 'shelved'`).run()
    }
  })

  it('marks every lead as an unchecked excerpt in a note only signed-in people are sent', async () => {
    const leadsWithNotes = await rows<{ notes: number; body: string | null }>(
      `SELECT COUNT(n.id) AS notes, MAX(n.body) AS body FROM proposals p LEFT JOIN proposal_notes n ON n.proposal_id = p.id GROUP BY p.id`,
    )
    expect(leadsWithNotes.length).toBeGreaterThan(0)
    for (const lead of leadsWithNotes) {
      expect(lead.notes).toBe(1)
      expect(lead.body).toMatch(/not a verified quote/i)
      // Every article in this file refuses the fetch, so the editor is told why the lead is only an excerpt.
      expect(lead.body).toMatch(/The article was not read: The site answered 403\./)
    }
  })

  it('queues nothing new on a second run over the same results', async () => {
    const before = await leads()
    const report = await searchNews(stubbedEnv().env, await tracker(), NOW)
    expect(report.questions.map((q) => q.queued)).toEqual([0, 0])
    expect(await leads()).toEqual(before)
  })

  it('stops and reports a failed search', async () => {
    const { env, websearch } = stubbedEnv(() => new Response('gateway says no', { status: 502 }))
    const report = await searchNews(env, await tracker(), NOW)
    expect(websearch).toHaveBeenCalledTimes(1)
    expect(report).toEqual({ error: 'Web search failed (502: gateway says no)', questions: [{ question: 'Hot Topic', hits: 0, read: 0, queued: 0, failed: 0 }], deferred: 0 })
  })

  it('stops and reports a search that throws', async () => {
    const { env } = stubbedEnv(() => Promise.reject(new Error('network down')))
    const report = await searchNews(env, await tracker(), NOW)
    expect(report.error).toBe('Web search failed (Error: network down)')
  })

  it('finds someone by an other name an editor gave them, and not by it before', async () => {
    const hit = (n: number): SearchHit => ({ url: `https://news.example/evie-${n}`, title: 'Evie Epsilon backs the plan', description: 'She said so on Monday in a long interview.' })
    const queuedFor = async (n: number) => (await leads()).filter((l) => l.url === hit(n).url).map((l) => [l.question_id, l.decider_id])
    await searchNews(stubbedEnv(() => Response.json({ items: [hit(1)] })).env, await tracker(), NOW)
    expect(await queuedFor(1)).toEqual([])

    const { cookie } = await editor(`news-${crypto.randomUUID()}@reader.test`)
    expect((await partyWrite([{ channel: 'deciders', ops: [{ type: 'update', value: { id: 'eve', other_names: ['Evie Epsilon'] } }] }], undefined, cookie)).status).toBe(200)
    expect(await rows(`SELECT other_names FROM deciders WHERE id = 'eve'`)).toEqual([{ other_names: '["Evie Epsilon"]' }])
    await searchNews(stubbedEnv(() => Response.json({ items: [hit(2)] })).env, await tracker(), NOW)
    expect(await queuedFor(2)).toEqual([
      ['closing', 'eve'],
      ['hot', 'eve'],
    ])
  })

  describe('on the site’s calendar', () => {
    const setZone = (zone: string) => env.DB.prepare(`UPDATE site SET time_zone = ?`).bind(zone).run()
    // 03:00 UTC on 1 December, which is still 30 November in New York.
    const monthTurning = new Date('2026-12-01T03:00:00Z')
    const monthSearched = async () => {
      const { env: stubbed, websearch } = stubbedEnv()
      const report = await searchNews(stubbed, await tracker(), monthTurning)
      expect(report.error).toBeUndefined()
      return websearch.mock.calls.map(([args]) => /statement (\w+ \w+)$/.exec(args.query)?.[1]).find(Boolean)
    }
    afterEach(() => setZone('UTC'))

    it('names the month it is in the site’s time zone', async () => {
      expect(await monthSearched()).toBe('December 2026')
      await setZone('America/New_York')
      expect(await monthSearched()).toBe('November 2026')
    })

    it('runs on UTC when the time zone on file is one the Worker does not know', async () => {
      await setZone('Mars/Olympus_Mons')
      expect(await monthSearched()).toBe('December 2026')
    })

    it('names the month in the site’s date style', async () => {
      const setStyle = (style: string) => env.DB.prepare(`UPDATE site SET date_style = ?`).bind(style).run()
      try {
        await setStyle('day_first')
        expect(await monthSearched()).toBe('December 2026')
        await setStyle('year_first')
        expect(await monthSearched()).toBe('2026 December')
      } finally {
        await setStyle(DEFAULT_DATE_STYLE)
      }
    })
  })
})

// Last in the file: it fills the queue.
describe('searchNews with a full queue', () => {
  it('stops at the first lead the queue refuses and spends no more searches', async () => {
    const pending = (await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM proposals WHERE status = 'pending'`))[0].n
    await env.DB.prepare(`INSERT INTO sources (id, url, created_at) VALUES ('filler', 'https://news.example/filler', '2026-11-01')`).run()
    await env.DB.batch(
      Array.from({ length: 500 - pending }, (_, i) =>
        env.DB.prepare(`INSERT INTO proposals (id, source_id, origin, created_at) VALUES (?, 'filler', 'reader', '2026-11-01')`).bind(`filler-${i}`),
      ),
    )
    const fresh = HITS.map((h) => ({ ...h, url: `${h.url}/again` }))
    const { env: stubbed, websearch } = stubbedEnv(() => Response.json({ items: fresh }))
    const report = await searchNews(stubbed, await tracker(), NOW)
    expect(report.error).toBe('The review queue is full right now. Please try again later.')
    expect(websearch).toHaveBeenCalledTimes(1)
    expect(await rows(`SELECT id FROM sources WHERE url LIKE '%/again'`)).toEqual([])
  })
})
