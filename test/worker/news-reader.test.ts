import { env, exports } from 'cloudflare:workers'
import { getServerByName } from 'partyserver'
import { beforeAll, describe, expect, it } from 'vitest'
import type { NewsReader } from '../../shared/news-run.ts'
import { MAX_READS_PER_RUN, NEWS_CRON } from '../../worker/news.ts'
import { MODEL } from '../../worker/reader.ts'
import type { Tracker } from '../../worker/tracker.ts'
import { editor, reader, seed } from './helpers.ts'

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

describe(PATH, () => {
  it('is refused signed out and to a member', async () => {
    expect((await get()).status).toBe(401)
    expect((await get(member)).status).toBe(403)
  })

  it('gives an editor the settings the Worker runs with, the questions the daily search covers, and nothing else', async () => {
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
      questions: expect.any(Array),
      queue: { paused: false, waiting: 0, reviewed_at: null, review_lasts_hours: expect.any(Number) },
    })
    // Not the question that is not in the news, the one that has closed or the demo body's.
    expect(answer.questions.toSorted((a, b) => a.slug.localeCompare(b.slug))).toEqual([
      { slug: 'closing', short_title: 'Closing Topic', body_name: 'Congress' },
      { slug: 'hot', short_title: 'Hot Topic', body_name: 'Congress' },
    ])
  })

  it('says the daily search is paused while a lead waits unreviewed, and not after a review in the last day', async () => {
    await env.DB.prepare(`DELETE FROM proposals`).run()
    await queueLead('https://news.example/one')
    expect((await setup()).queue).toEqual({ paused: true, waiting: 1, reviewed_at: null, review_lasts_hours: expect.any(Number) })

    const justNow = new Date().toISOString()
    await setQueue('reviewed', justNow)
    await queueLead('https://news.example/two')
    expect((await setup()).queue).toEqual({ paused: false, waiting: 1, reviewed_at: justNow, review_lasts_hours: expect.any(Number) })
  })
})
