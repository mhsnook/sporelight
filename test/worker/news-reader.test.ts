import { env, exports } from 'cloudflare:workers'
import { getServerByName } from 'partyserver'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { NewsReader } from '../../shared/news-run.ts'
import { MAX_READS_PER_RUN, NEWS_CRON } from '../../worker/news.ts'
import { MODEL } from '../../worker/reader.ts'
import type { Tracker } from '../../worker/tracker.ts'
import { editor, post, reader, rows, seed } from './helpers.ts'

const PATH = '/api/editor/news-reader'
const get = (cookie?: string) => exports.default.fetch(`http://sporelight.test${PATH}`, { headers: cookie ? { cookie } : {} })

let member = ''
let editorCookie = ''
beforeAll(async () => {
  await seed()
  member = (await reader('member@reader.test')).cookie
  editorCookie = (await editor('editor@reader.test')).cookie
})

const setup = async () => (await (await get(editorCookie)).json()) as NewsReader
const setQueue = (status: string, reviewedAt: string | null) => env.DB.prepare(`UPDATE proposals SET status = ?, reviewed_at = ?`).bind(status, reviewedAt).run()
const queueLead = async (url: string) =>
  (await getServerByName<Env, Tracker>(env.Tracker, 'main')).propose({ source: { url, title: null }, note: null, items: [{ question_id: 'hot', decider_id: 'ann', kind: 'says', occurred_on: null, quote: 'A lead nobody has looked at.', reading: null }] }, 'news_search')

beforeEach(async () => {
  await env.DB.prepare(`UPDATE reader_settings SET frequency = 'daily', name_near_quote = 0`).run()
})

describe(PATH, () => {
  it('is refused signed out and to a member', async () => {
    expect((await get()).status).toBe(401)
    expect((await get(member)).status).toBe(403)
  })

  it('gives an editor the settings the Worker runs with, the questions the scheduled search covers, and nothing else', async () => {
    await env.DB.prepare(`DELETE FROM proposals`).run()
    const res = await get(editorCookie)
    expect(res.status).toBe(200)
    const answer = (await res.json()) as NewsReader
    expect(answer).toEqual({
      gateway: env.AI_GATEWAY,
      model: MODEL,
      search_provider: expect.any(String),
      schedule: NEWS_CRON,
      max_reads: MAX_READS_PER_RUN,
      searches_per_question: expect.any(Number),
      settings: { frequency: 'daily', name_near_quote: false },
      has_searched: expect.any(Boolean),
      questions: expect.any(Array),
      queue: { paused: false, waiting: 0, reviewed_at: null, review_lasts_hours: expect.any(Number) },
    })
    // Not the question that is not in the news, the one that has closed or the demo body's.
    expect(answer.questions.toSorted((a, b) => a.slug.localeCompare(b.slug))).toEqual([
      { slug: 'closing', short_title: 'Closing Topic', body_name: 'Congress' },
      { slug: 'hot', short_title: 'Hot Topic', body_name: 'Congress' },
    ])
  })

  it('says a search has finished only once one that had a question to search for has, however many runs came after', async () => {
    const record = (outcome: string, detail: string | null) =>
      env.DB.prepare(`INSERT INTO news_runs (id, started_at, started_by, outcome, detail) VALUES (?, ?, 'cron', ?, ?)`).bind(crypto.randomUUID(), new Date().toISOString(), outcome, detail).run()
    const report = (over: object) => JSON.stringify({ questions: [], deferred: 0, ...over })
    const searched = { questions: [{ question: 'Hot Topic', hits: 0, read: 0, queued: 0, failed: 0 }] }
    await env.DB.prepare(`DELETE FROM news_runs`).run()
    await record('running', null)
    await record('skipped', 'Proposals are waiting.')
    await record('failed', 'It threw.')
    await record('stopped', report({ ...searched, error: 'The gateway did not answer.' }))
    await record('searched', report({}))
    expect((await setup()).has_searched).toBe(false)
    await record('searched', report(searched))
    for (let i = 0; i < 70; i++) await record('skipped', 'Proposals are waiting.')
    expect((await setup()).has_searched).toBe(true)
  })

  it('says the scheduled search is paused while a lead waits unreviewed, and not after a review in the last day', async () => {
    await env.DB.prepare(`DELETE FROM proposals`).run()
    await queueLead('https://news.example/one')
    expect((await setup()).queue).toEqual({ paused: true, waiting: 1, reviewed_at: null, review_lasts_hours: expect.any(Number) })

    const justNow = new Date().toISOString()
    await setQueue('reviewed', justNow)
    await queueLead('https://news.example/two')
    expect((await setup()).queue).toEqual({ paused: false, waiting: 1, reviewed_at: justNow, review_lasts_hours: expect.any(Number) })
  })
})

describe(`a change to ${PATH}`, () => {
  const change = (body: unknown, cookie?: string) => post(PATH, body, undefined, undefined, cookie)
  const onFile = () => rows(`SELECT frequency, name_near_quote FROM reader_settings`)
  const asItWas = [{ frequency: 'daily', name_near_quote: 0 }]

  it('is refused signed out and to a member, and to a member whose public row says editor', async () => {
    expect((await change({ frequency: 'hourly' })).status).toBe(401)
    expect((await change({ frequency: 'hourly' }, member)).status).toBe(403)
    await env.DB.prepare(`UPDATE people SET role = 'editor' WHERE id = (SELECT id FROM auth_users WHERE email = 'member@reader.test')`).run()
    expect((await change({ frequency: 'hourly' }, member)).status).toBe(403)
    expect(await onFile()).toEqual(asItWas)
  })

  it('saves what an editor sends, leaves the rest, and answers with the settings as they are', async () => {
    const res = await change({ frequency: 'six_hourly' }, editorCookie)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ settings: { frequency: 'six_hourly', name_near_quote: false } })
    await change({ name_near_quote: true }, editorCookie)
    expect((await setup()).settings).toEqual({ frequency: 'six_hourly', name_near_quote: true })
    await change({ name_near_quote: false }, editorCookie)
    expect((await setup()).settings).toEqual({ frequency: 'six_hourly', name_near_quote: false })
  })

  it.each([[{ frequency: 'every_minute' }], [{ name_near_quote: 1 }], [{ frequency: 'hourly', words_in_article: false }], [{}], ['not json']])('refuses %j and changes nothing', async (body) => {
    expect((await change(body, editorCookie)).status).toBe(400)
    expect(await onFile()).toEqual(asItWas)
  })

  it('reads a frequency this code does not know as once a day', async () => {
    await env.DB.prepare(`UPDATE reader_settings SET frequency = 'fortnightly'`).run()
    expect((await setup()).settings.frequency).toBe('daily')
  })

  it('drops reader trials, finished or going, when the rule for quotes changes, and not when only the frequency does', async () => {
    const trials = () => rows<{ target: string }>(`SELECT target FROM tool_runs WHERE tool = 'read_article' ORDER BY target`)
    await env.DB.prepare(`INSERT INTO tool_runs (tool, target, started_at, finished_at, result) VALUES ('read_article', 'done', 't', 't', '{}'), ('read_article', 'going', 't', NULL, NULL)`).run()
    await change({ frequency: 'hourly' }, editorCookie)
    expect(await trials()).toEqual([{ target: 'done' }, { target: 'going' }])
    await change({ name_near_quote: true }, editorCookie)
    expect(await trials()).toEqual([])
  })
})
