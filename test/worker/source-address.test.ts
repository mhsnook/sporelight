import { createScheduledController } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { getServerByName } from 'partyserver'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { fetchArticle } from '../../worker/article.ts'
import worker from '../../worker/index.ts'
import type { SearchHit } from '../../worker/leads.ts'
import { NEWS_CRON, searchNews } from '../../worker/news.ts'
import { readPage } from '../../worker/publish-date.ts'
import type { Tracker } from '../../worker/tracker.ts'
import { FILLER, page, partySocket, proposal, reader, rows, seed, stubbedReading, until } from './helpers.ts'

const NOW = new Date('2026-11-19T12:00:00Z')
const TODAY = NOW.toISOString().slice(0, 10)

let send: Awaited<ReturnType<typeof reader>>['send']

beforeAll(async () => {
  await seed()
  await env.DB.prepare(`INSERT INTO questions (id, slug, body_id, kind, title, short_title, is_hot, status) VALUES ('second', 'second', 'congress', 'position', 'Second question?', 'Second Topic', 1, 'open')`).run()
  send = (await reader('addresses@reader.test')).send
})

afterEach(() => {
  vi.restoreAllMocks()
})

const tracker = () => getServerByName<Env, Tracker>(env.Tracker, 'main')
const hit = (url: string): SearchHit => ({ url, title: 'Ann Alpha on the plan', description: 'Rep. Alpha spoke about the plan this week.', lastModifiedDate: '2026-11-17T09:00:00Z' })
const said = 'Ann Alpha said: “I will vote for this bill when it reaches the floor.”'
const act = { person_id: 'ann', question_id: 'hot', kind: 'says', quote: 'I will vote for this bill when it reaches the floor', occurred_on: '2026-11-16', alignment: 'aligned', weight: 'clear', reason: 'A direct statement.' }
const canonical = (href: string) => `<link rel="canonical" href="${href}" />`

// A run in which the search returns `hits` for one question, every page in `pages` can be fetched, and the model finds `acts`.
const run = async (hits: SearchHit[], pages: Record<string, string | number>, acts: unknown[] = [act], topic = 'Hot Topic') => {
  const stubs = stubbedReading({ search: (query) => (query.includes(`"${topic}"`) ? hits : []), pages, answer: () => ({ acts }) })
  const report = await searchNews(stubs.env, await tracker(), NOW)
  vi.restoreAllMocks()
  return { ...stubs, report, fetched: stubs.fetcher.mock.calls.map(([input]) => String(input)) }
}

// Sources stored on a path, with the other addresses kept for each.
const sourcesOn = async (path: string) => {
  const stored = await rows<{ id: string; url: string }>(`SELECT id, url FROM sources WHERE url LIKE ? ORDER BY url`, `%${path}%`)
  const others = await rows<{ url: string; source_id: string }>(`SELECT url, source_id FROM source_addresses ORDER BY url`)
  return stored.map((s) => ({ url: s.url, others: others.filter((o) => o.source_id === s.id).map((o) => o.url) }))
}
const proposalsOn = async (path: string) => (await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM proposals p JOIN sources s ON s.id = p.source_id WHERE s.url LIKE ?`, `%${path}%`))[0].n
const noPages = () => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('not found', { status: 404 }))

describe('one article under several addresses', () => {
  it('takes a reader’s proposal under a second variant of the address as a repeat of the first', async () => {
    noPages()
    const first = await send('/api/proposals', proposal({ source_url: 'https://news.example/variants-reader?utm_source=newsletter&utm_medium=email' }))
    expect(await first.json()).toMatchObject({ ok: true, duplicate: false })
    for (const variant of ['https://news.example/variants-reader?ref=1', 'https://News.example/variants-reader?fbclid=IwAR0abc#comments', 'https://news.example:443/variants-reader']) {
      expect(await (await send('/api/proposals', proposal({ source_url: variant }))).json()).toEqual({ ok: true, duplicate: true, published: false, proposal_id: null })
    }
    expect(await sourcesOn('/variants-reader')).toEqual([{ url: 'https://news.example/variants-reader', others: [] }])
    expect(await proposalsOn('/variants-reader')).toBe(1)
  })

  it('keeps two articles told apart by a parameter as two sources', async () => {
    noPages()
    for (const id of [123, 124]) {
      expect(await (await send('/api/proposals', proposal({ source_url: `https://news.example/variants-by-id?id=${id}&utm_source=x` }))).json()).toMatchObject({ ok: true, duplicate: false })
    }
    expect(await sourcesOn('/variants-by-id')).toEqual([
      { url: 'https://news.example/variants-by-id?id=123', others: [] },
      { url: 'https://news.example/variants-by-id?id=124', others: [] },
    ])
  })

  it('does not fetch or read a search result again under another variant of its address', async () => {
    const tracked = 'https://news.example/variants-search?utm_campaign=daily'
    const first = await run([hit(tracked)], { 'https://news.example/variants-search': page(said) })
    expect(first.report.questions.find((q) => q.question === 'Hot Topic')).toMatchObject({ read: 1, queued: 1 })

    const second = await run([hit('https://news.example/variants-search?gclid=abc'), hit('https://NEWS.example/variants-search#top')], {})
    expect(second.fetched).toEqual([])
    expect(second.run).not.toHaveBeenCalled()
    expect(await sourcesOn('/variants-search')).toEqual([{ url: 'https://news.example/variants-search', others: [] }])
    expect(await proposalsOn('/variants-search')).toBe(1)
  })
})

describe('a page that names its own address', () => {
  it('stores the source under the canonical link and finds it again under either address', async () => {
    const found = 'https://news.example/canonical-link?edition=us'
    const own = 'https://news.example/canonical-link'
    await run([hit(`${found}&utm_source=x`)], { [found]: page(said, canonical(`${own}?utm_source=share#top`)) })
    expect(await sourcesOn('/canonical-link')).toEqual([{ url: own, others: [found] }])
    expect(await proposalsOn('/canonical-link')).toBe(1)

    const again = await run([hit(found), hit(own), hit(`${own}?fbclid=abc`)], {})
    expect(again.fetched).toEqual([])
    expect(await sourcesOn('/canonical-link')).toEqual([{ url: own, others: [found] }])
  })

  it('refuses a reader’s proposal under the address the page was found at as a repeat of the one stored under the canonical address', async () => {
    const found = 'https://news.example/canonical-repeat?edition=us'
    await run([hit(found)], { [found]: page(said, canonical('/canonical-repeat')) })
    noPages()
    const res = await send('/api/proposals', proposal({ source_url: `${found}&ref=home`, quote: 'I will vote for this bill when it reaches the floor' }))
    expect(await res.json()).toEqual({ ok: true, duplicate: true, published: false, proposal_id: null })
    expect(await sourcesOn('/canonical-repeat')).toEqual([{ url: 'https://news.example/canonical-repeat', others: [found] }])
  })

  it('stores a second address of the page as the same source when it is read for another question', async () => {
    const own = 'https://news.example/canonical-two-ways'
    const mobile = 'https://m.news.example/canonical-two-ways'
    await run([hit(own)], { [own]: page(said, canonical(own)) })
    await run([hit(mobile)], { [mobile]: page(said, canonical(own)) }, [{ ...act, question_id: 'second' }], 'Second Topic')
    expect(await sourcesOn('/canonical-two-ways')).toEqual([{ url: own, others: [mobile] }])
    expect(await proposalsOn('/canonical-two-ways')).toBe(2)
  })

  it('falls back to og:url when the page has no canonical link', async () => {
    const found = 'https://news.example/canonical-og?session=9'
    await run([hit(found)], { [found]: page(said, '<meta property="og:url" content="https://news.example/canonical-og" />') })
    expect(await sourcesOn('/canonical-og')).toEqual([{ url: 'https://news.example/canonical-og', others: [found] }])
  })

  it('ignores a canonical link to another site', async () => {
    const found = 'https://news.example/canonical-elsewhere'
    await run([hit(found)], { [found]: page(said, canonical('https://syndicator.example/canonical-elsewhere')) })
    expect(await sourcesOn('/canonical-elsewhere')).toEqual([{ url: found, others: [] }])
  })

  it('ignores a canonical link to the site’s home page', async () => {
    const found = 'https://news.example/canonical-home'
    await run([hit(found)], { [found]: page(said, canonical('https://news.example/')) })
    expect(await sourcesOn('/canonical-home')).toEqual([{ url: found, others: [] }])
  })

  it('stores an article the model found nothing in under its canonical address', async () => {
    const found = 'https://news.example/canonical-nothing?edition=us'
    await run([hit(found)], { [found]: page(said, canonical('https://news.example/canonical-nothing')) }, [])
    expect(await sourcesOn('/canonical-nothing')).toEqual([{ url: 'https://news.example/canonical-nothing', others: [found] }])
    expect((await run([hit(found)], {})).fetched).toEqual([])
  })

  it('moves a source on file to the canonical address once a page gives one, keeping its id and what points at it', async () => {
    const found = 'https://news.example/canonical-moved?edition=us'
    const own = 'https://news.example/canonical-moved'
    await env.DB.prepare(`INSERT INTO sources (id, url, title, created_at) VALUES ('src-moved', ?, 'On file', '2026-01-01')`).bind(found).run()
    const socket = await partySocket()
    await run([hit(found)], { [found]: page(said, canonical(own)) })
    expect(await rows(`SELECT id, url FROM sources WHERE url LIKE '%/canonical-moved%'`)).toEqual([{ id: 'src-moved', url: own }])
    expect(await sourcesOn('/canonical-moved')).toEqual([{ url: own, others: [found] }])
    expect(await rows(`SELECT COUNT(*) AS n FROM proposals WHERE source_id = 'src-moved'`)).toEqual([{ n: 1 }])
    // Open browsers are sent the new address.
    await until(() => socket.frames.some((f) => f.channel === 'sources' && f.ops.some((op) => op.type === 'update' && op.value.id === 'src-moved' && op.value.url === own)))
    socket.close()
  })

  it('moves the source of a reader’s proposal to the canonical address after answering them', async () => {
    const found = 'https://news.example/canonical-reader?edition=us'
    const own = 'https://news.example/canonical-reader'
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(page(said, canonical(own)), { headers: { 'content-type': 'text/html' } }))
    expect((await send('/api/proposals', proposal({ source_url: found }))).status).toBe(200)
    await until(async () => (await sourcesOn('/canonical-reader'))[0]?.url === own)
    expect(await sourcesOn('/canonical-reader')).toEqual([{ url: own, others: [found] }])
    expect(await proposalsOn('/canonical-reader')).toBe(1)
  })

  it('leaves both sources as they are, and lists them, when a reader’s page names an address another source holds', async () => {
    const found = 'https://news.example/canonical-clash?edition=us'
    const own = 'https://news.example/canonical-clash'
    await env.DB.prepare(`INSERT INTO sources (id, url, title, created_at) VALUES ('src-clash-own', ?, 'On file', '2026-01-01')`).bind(own).run()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(page(said, canonical(own)), { headers: { 'content-type': 'text/html' } }))
    expect((await send('/api/proposals', proposal({ source_url: found }))).status).toBe(200)
    await until(async () => (await rows(`SELECT 1 FROM source_addresses WHERE url = ?`, found)).length === 1)
    expect(await sourcesOn('/canonical-clash')).toEqual([
      { url: own, others: [found] },
      { url: found, others: [] },
    ])
    expect(await clashes('/canonical-clash')).toEqual([{ url: found, keep: 'src-clash-own', duplicate: expect.any(String) }])
  })
})

// The query the migration gives for two sources that are one page.
const clashes = (path: string) =>
  rows<{ url: string; keep: string; duplicate: string }>(
    `SELECT a.url, a.source_id AS keep, s.id AS duplicate FROM source_addresses a JOIN sources s ON s.url = a.url AND s.id <> a.source_id WHERE a.url LIKE ? ORDER BY a.url`,
    `%${path}%`,
  )

describe('sources stored before addresses were normalised', () => {
  const store = (id: string, url: string, createdAt: string) => env.DB.prepare(`INSERT INTO sources (id, url, title, created_at) VALUES (?, ?, 'On file', ?)`).bind(id, url, createdAt).run()
  const stored = (path: string) => rows<{ id: string; url: string }>(`SELECT id, url FROM sources WHERE url LIKE ? ORDER BY id`, `%${path}%`)

  it('moves a source to its address in the new form, and sends open browsers the change', async () => {
    await store('old-tracked', 'https://news.example/stored-alone?utm_source=x&id=5', '2026-01-01')
    await store('old-shouting', 'HTTPS://News.example/stored-shouting', '2026-01-01')
    await store('old-fine', 'https://news.example/stored-fine?id=5', '2026-01-01')
    const socket = await partySocket()
    await (await tracker()).readdressSources()
    expect(await stored('/stored-')).toEqual([
      { id: 'old-fine', url: 'https://news.example/stored-fine?id=5' },
      { id: 'old-shouting', url: 'https://news.example/stored-shouting' },
      { id: 'old-tracked', url: 'https://news.example/stored-alone?id=5' },
    ])
    await until(() => socket.frames.some((f) => f.channel === 'sources' && f.ops.some((op) => op.value.id === 'old-tracked' && op.value.url === 'https://news.example/stored-alone?id=5')))
    socket.close()
    expect(await clashes('/stored-')).toEqual([])
  })

  it('leaves a source whose new address another source holds as it is, and lists the two', async () => {
    await store('clash-held', 'https://news.example/clash-held', '2026-02-01')
    await store('clash-older', 'https://news.example/clash-held?utm_source=x', '2026-01-01')
    await env.DB.prepare(`INSERT INTO article_reads (source_id, question_id, read_at, outcome) VALUES ('clash-older', 'hot', '2026-01-01', 'no_acts')`).run()
    expect(await (await tracker()).readdressSources()).toMatchObject({ clashing: 1 })
    expect(await stored('/clash-held')).toEqual([
      { id: 'clash-held', url: 'https://news.example/clash-held' },
      { id: 'clash-older', url: 'https://news.example/clash-held?utm_source=x' },
    ])
    expect(await clashes('/clash-held')).toEqual([{ url: 'https://news.example/clash-held?utm_source=x', keep: 'clash-held', duplicate: 'clash-older' }])
    expect(await rows(`SELECT source_id FROM article_reads WHERE source_id LIKE 'clash-%'`)).toEqual([{ source_id: 'clash-older' }])
  })

  it('moves the oldest of several sources that come to one free address, and lists the rest against it', async () => {
    await store('pair-newer', 'https://news.example/clash-pair?fbclid=b', '2026-02-01')
    await store('pair-older', 'https://news.example/clash-pair?fbclid=a', '2026-01-01')
    await (await tracker()).readdressSources()
    expect(await stored('/clash-pair')).toEqual([
      { id: 'pair-newer', url: 'https://news.example/clash-pair?fbclid=b' },
      { id: 'pair-older', url: 'https://news.example/clash-pair' },
    ])
    expect(await clashes('/clash-pair')).toEqual([{ url: 'https://news.example/clash-pair?fbclid=b', keep: 'pair-older', duplicate: 'pair-newer' }])
  })

  it('moves no more than its limit in one pass, and the rest in the next', async () => {
    for (const n of [1, 2, 3]) await store(`limit-${n}`, `https://news.example/stored-limit-${n}?utm_source=x`, `2026-01-0${n}`)
    expect(await (await tracker()).readdressSources(2)).toMatchObject({ moved: 2, left: 1 })
    expect(await stored('/stored-limit-')).toEqual([
      { id: 'limit-1', url: 'https://news.example/stored-limit-1' },
      { id: 'limit-2', url: 'https://news.example/stored-limit-2' },
      { id: 'limit-3', url: 'https://news.example/stored-limit-3?utm_source=x' },
    ])
    expect(await (await tracker()).readdressSources(2)).toMatchObject({ moved: 1, left: 0 })
    expect((await stored('/stored-limit-')).map((s) => s.url)).toEqual([1, 2, 3].map((n) => `https://news.example/stored-limit-${n}`))
  })

  it('remembers the address of each source left in place, however many there are', async () => {
    await store('many-held', 'https://news.example/clash-many', '2026-01-01')
    for (let n = 0; n < 120; n++) await store(`many-${n}`, `https://news.example/clash-many?utm_source=${n}`, '2026-02-01')
    expect(await (await tracker()).readdressSources()).toMatchObject({ moved: 0 })
    expect(await clashes('/clash-many')).toHaveLength(120)
    expect(await (await tracker()).readdressSources()).toMatchObject({ moved: 0, left: 0 })
    expect(await clashes('/clash-many')).toHaveLength(120)
  })

  it('changes nothing when run again', async () => {
    const before = await rows(`SELECT id, url FROM sources ORDER BY id`)
    const others = await rows(`SELECT url, source_id FROM source_addresses ORDER BY url`)
    expect(await (await tracker()).readdressSources()).toMatchObject({ moved: 0 })
    expect(await rows(`SELECT id, url FROM sources ORDER BY id`)).toEqual(before)
    expect(await rows(`SELECT url, source_id FROM source_addresses ORDER BY url`)).toEqual(others)
  })

  it('runs before the scheduled news search', async () => {
    await store('old-cron', 'https://news.example/stored-cron?utm_source=x', '2026-01-01')
    await env.DB.prepare(`UPDATE proposals SET status = 'reviewed', reviewed_at = '2026-11-19T02:00:00Z' WHERE status = 'pending'`).run()
    const { env: stubbedEnv, fetcher } = stubbedReading({ search: () => [hit('https://news.example/stored-cron?utm_source=y')], pages: { 'https://news.example/stored-cron': page(said) }, answer: () => ({ acts: [] }) })
    await worker.scheduled(createScheduledController({ scheduledTime: NOW, cron: NEWS_CRON }), stubbedEnv)
    expect(fetcher).toHaveBeenCalled()
    expect(await stored('/stored-cron')).toEqual([{ id: 'old-cron', url: 'https://news.example/stored-cron' }])
  })
})

describe('readPage', () => {
  const html = (head: string) => `<!doctype html><html><head><title>T</title>${head}</head><body><p>Text.</p></body></html>`
  const stated = async (head: string) => (await readPage(html(head), TODAY)).statedAddress

  it('gives the canonical link as the page wrote it', async () => {
    expect(await stated('<link rel="canonical" href="/a?b=1" />')).toBe('/a?b=1')
    expect(await stated('<link rel="stylesheet" href="/s.css"><LINK REL="Canonical" HREF="https://news.example/a">')).toBe('https://news.example/a')
    expect(await stated('<link rel="shortlink canonical" href="https://news.example/a">')).toBe('https://news.example/a')
  })

  it('takes the first canonical link, and the link before og:url', async () => {
    expect(await stated('<link rel="canonical" href="https://news.example/first"><link rel="canonical" href="https://news.example/second">')).toBe('https://news.example/first')
    expect(await stated('<meta property="og:url" content="https://news.example/og"><link rel="canonical" href="https://news.example/link">')).toBe('https://news.example/link')
  })

  it('falls back to og:url, and gives nothing for a page with neither', async () => {
    expect(await stated('<meta property="og:url" content="https://news.example/og">')).toBe('https://news.example/og')
    expect(await stated('<link rel="alternate" href="https://news.example/feed"><link rel="canonical">')).toBeNull()
  })

  it('reads the publish date in the same pass', async () => {
    expect(await readPage(html('<meta property="article:published_time" content="2018-07-19" /><link rel="canonical" href="https://news.example/a">'), TODAY)).toEqual({ publishedOn: '2018-07-19', statedAddress: 'https://news.example/a' })
  })
})

describe('fetchArticle', () => {
  const ai = { toMarkdown: async (doc: { blob: Blob }) => ({ format: 'text', data: (await doc.blob.text()).replace(/<[^>]+>/g, ' ') }) }
  const fetched = (url: string, head: string, finalUrl?: string) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const res = new Response(page(`Ann Alpha spoke.${FILLER}`, head), { headers: { 'content-type': 'text/html' } })
      if (finalUrl) Object.defineProperty(res, 'url', { value: finalUrl })
      return res
    })
    return fetchArticle({ AI: ai } as unknown as Env, url, TODAY)
  }

  it('gives the page’s canonical address, resolved against the address the fetch ended at', async () => {
    expect(await fetched('https://news.example/a?edition=us', canonical('https://news.example/a?utm_source=x'))).toMatchObject({ ok: true, canonical: 'https://news.example/a' })
    expect(await fetched('https://news.example/old/a', canonical('a'), 'https://news.example/2026/a-renamed')).toMatchObject({ ok: true, canonical: 'https://news.example/2026/a' })
    expect(await fetched('https://news.example/a', '')).toMatchObject({ ok: true, canonical: null })
  })

  it('gives none for a page with almost no text, which may be a wall served for many articles', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(`<html><head>${canonical('/sign-in')}</head><body><p>Sign in to read.</p></body></html>`, { headers: { 'content-type': 'text/html' } }))
    const unread = await fetchArticle({ AI: ai } as unknown as Env, 'https://news.example/a', TODAY)
    expect(unread).toMatchObject({ ok: false, unread: 'no_text' })
    expect(unread).not.toHaveProperty('canonical')
  })

  it('gives none when a redirect ended on another site, whose page names itself', async () => {
    expect(await fetched('https://news.example/a', canonical('/consent'), 'https://consent.example/consent?next=a')).toMatchObject({ ok: true, canonical: null })
  })
})
