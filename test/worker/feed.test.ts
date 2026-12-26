import { env, exports } from 'cloudflare:workers'
import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_DATE_STYLE, EDITORS_ID } from '../../shared/schema.ts'
import { type Frame, partySocket, postAs, proposal, reader, rows, seed, until, noOutsidePages, claims, editorsSay } from './helpers.ts'

const rowsOn = (frames: Frame[], channel: string) => frames.filter((f) => f.channel === channel).flatMap((f) => f.ops.map((op) => op.value))
const storyIds = (xml: string) => [...xml.matchAll(/<id>urn:sporelight:story:([^:<]+):[^<]+<\/id>/g)].map((m) => m[1])
const feed = (query = '') => exports.default.fetch(`http://sporelight.test/feed.xml${query}`)

const PUBLISHED = `<b>"Medicare" & 'you'</b>\u0007 — I am for it.`
const WAITING = 'A pending claim nobody has checked yet, with a reading.'
const REJECTED = 'A claim an editor turned down after reading the source.'

// Two published stories. The first source reports Ann on the hot question and
// its measure, and Bob on the hot question. The second reports Ann on the cold
// question. A pending proposal and a rejected one sit beside them.
let send: ReturnType<typeof postAs>

beforeAll(async () => {
  noOutsidePages()
  await seed()
  send = (await reader('feed@reader.test')).send
  await env.DB.batch(
    [
      `INSERT INTO questions (id, slug, body_id, parent_id, kind, title, short_title, is_hot, status, against_parent) VALUES
        ('hot-bill', 'hot-bill', 'congress', 'hot', 'formal_act', 'the bill to end the program', 'Bill', 0, 'open', 1)`,
      `INSERT INTO sources (id, url, title, created_at) VALUES
        ('src-1', 'https://news.example/a?x=1&y=2', 'Ann <signs> on', '2026-11-10T00:00:00.000Z'),
        ('src-2', 'https://news.example/b', NULL, '2026-11-11T00:00:00.000Z')`,
      `INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES
        ('act-hot', 'ann', 'says', '2026-11-09', ?1, '2026-11-10T09:00:00.000Z'),
        ('act-cold', 'ann', 'does', '2026-11-01', 'Voted to table the cold motion.', '2026-11-11T09:00:00.000Z'),
        ('act-bob', 'bob', 'says', '2026-11-08', 'I will vote against it.', '2026-11-10T09:00:00.000Z')`,
      `INSERT INTO reports (id, source_id, act_id, created_at) VALUES
        ('rep-1', 'src-1', 'act-hot', '2026-11-10T09:00:00.000Z'), ('rep-2', 'src-2', 'act-cold', '2026-11-11T09:00:00.000Z'),
        ('rep-3', 'src-1', 'act-bob', '2026-11-10T09:00:00.000Z')`,
      `INSERT INTO decisions (id, act_id, question_id, alignment, weight, decided_by, decided_at) VALUES
        ('rd-1', 'act-hot', 'hot-bill', 'aligned', 'clear', '${EDITORS_ID}', '2026-11-10T09:00:00.000Z'),
        ('rd-3', 'act-cold', 'cold', 'against', 'passing', '${EDITORS_ID}', '2026-11-11T09:00:00.000Z'),
        ('rd-4', 'act-bob', 'hot', 'against', 'clear', '${EDITORS_ID}', '2026-11-10T09:00:00.000Z')`,
    ].map((sql) => (sql.includes('?1') ? env.DB.prepare(sql).bind(PUBLISHED) : env.DB.prepare(sql))),
  )
  for (const [quote, url] of [
    [WAITING, 'https://news.example/waiting'],
    [REJECTED, 'https://news.example/rejected'],
  ]) {
    expect(await (await send('/api/proposals', proposal({ quote, source_url: url }))).json()).toMatchObject({ ok: true, duplicate: false })
  }
  const rejected = (await claims()).find((c) => c.quote === REJECTED)!
  await editorsSay(rejected.id, null)
})

describe('GET /feed.xml', () => {
  it('serves Atom with one entry per story, newest into the record first', async () => {
    const res = await feed()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/atom+xml; charset=utf-8')
    const xml = await res.text()
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="utf-8"\?>\n<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">/)
    expect(storyIds(xml)).toEqual(['src-2', 'src-1'])
    expect(xml).toContain('<updated>2026-11-11T09:00:00.000Z</updated>')
    expect(xml).toContain('<title>Ann &lt;signs&gt; on (2 people)</title>')
    expect(xml).toContain('<link rel="related" type="text/html" title="Ann Alpha" href="http://sporelight.test/p/ann-alpha"/>')
    expect(xml).toContain('<link rel="related" type="text/html" title="Bob Beta" href="http://sporelight.test/p/bob-beta"/>')
  })

  it('carries nothing that is waiting for review or was rejected', async () => {
    const xml = await (await feed()).text()
    expect((await claims()).filter((c) => c.quote === WAITING).map((c) => c.verdict)).toEqual(['waiting'])
    expect(xml).not.toContain(WAITING)
    expect(xml).not.toContain(REJECTED)
    expect(xml).not.toContain('news.example/waiting')
    expect(xml).not.toContain('news.example/rejected')
  })

  it('escapes the words, titles and links it carries and drops characters XML cannot hold', async () => {
    const xml = await (await feed()).text()
    expect(xml).toContain('“&lt;b&gt;&quot;Medicare&quot; &amp; &apos;you&apos;&lt;/b&gt; — I am for it.”')
    expect(xml).toContain('href="https://news.example/a?x=1&amp;y=2"')
    expect(xml).toContain('Source: Ann &lt;signs&gt; on https://news.example/a?x=1&amp;y=2')
    expect(xml).not.toContain('<b>')
    expect(xml).not.toContain('\u0007')
  })

  it('says who is in each story and what each act shows on each question', async () => {
    const xml = await (await feed()).text()
    expect(xml).toContain('Came out against it · the bill to end the program\nSupports the hot plan (through Bill)\nhttp://sporelight.test/q/hot-bill/ann-alpha')
    expect(xml).toContain('Bob Beta, statement on 8 Nov 2026:\n“I will vote against it.”\nOpposes the hot plan\n')
  })

  it('marks a passing reading as a signal', async () => {
    const xml = await (await feed()).text()
    expect(xml).toContain('Opposes the cold plan (a signal)')
    expect(xml).not.toContain('Opposes the hot plan (a signal)')
  })

  it('gives the archived copy beside a source that has one', async () => {
    await env.DB.prepare(`UPDATE sources SET archive_url = ? WHERE id = 'src-2'`).bind('https://web.archive.org/web/20261111000000/https://news.example/b').run()
    // An earlier test's response is still in the five-minute cache.
    await caches.default.delete(new Request('http://sporelight.test/feed.xml'))
    const xml = await (await feed()).text()
    expect(xml).toContain('Source: news.example (Publish date not known) (archived: https://web.archive.org/web/20261111000000/https://news.example/b)')
    expect(xml).toContain('Source: Ann &lt;signs&gt; on https://news.example/a?x=1&amp;y=2 (Publish date not known)</content>')
    await env.DB.prepare(`UPDATE sources SET archive_url = NULL WHERE id = 'src-2'`).run()
    await caches.default.delete(new Request('http://sporelight.test/feed.xml'))
  })

  it('gives the source’s publish date in the title and beside the source', async () => {
    await env.DB.prepare(`UPDATE sources SET published_on = '2018-07-19', published_on_from = 'page' WHERE id = 'src-1'`).run()
    await caches.default.delete(new Request('http://sporelight.test/feed.xml'))
    const xml = await (await feed()).text()
    expect(xml).toContain('<title>Ann &lt;signs&gt; on (Published 19 Jul 2018; 2 people)</title>')
    expect(xml).toContain('Source: Ann &lt;signs&gt; on https://news.example/a?x=1&amp;y=2 (Published 19 Jul 2018)')
    // The entry's own times stay the day it entered the record.
    expect(xml).toContain('<published>2026-11-10T09:00:00.000Z</published>')
    await env.DB.prepare(`UPDATE sources SET published_on = NULL, published_on_from = NULL WHERE id = 'src-1'`).run()
    await caches.default.delete(new Request('http://sporelight.test/feed.xml'))
  })

  it('writes the dates people read in the site’s style, and the feed’s own times as they were', async () => {
    const setStyle = async (style: string) => {
      await env.DB.prepare(`UPDATE site SET date_style = ?`).bind(style).run()
      await caches.default.delete(new Request('http://sporelight.test/feed.xml'))
    }
    try {
      await setStyle('month_first')
      const xml = await (await feed()).text()
      expect(xml).toContain('Bob Beta, statement on Nov 8, 2026:')
      expect(xml).toContain('<updated>2026-11-11T09:00:00.000Z</updated>')
      await setStyle('week_first')
      expect(await (await feed()).text()).toContain('Bob Beta, statement on 8 Nov 2026:')
    } finally {
      await setStyle(DEFAULT_DATE_STYLE)
    }
  })

  it('takes a question and everything under it', async () => {
    const ids = async (query: string) => storyIds(await (await feed(query)).text())
    expect(await ids('?question=hot')).toEqual(['src-1'])
    expect(await ids('?question=hot-bill')).toEqual(['src-1'])
    expect(await ids('?question=cold')).toEqual(['src-2'])
    expect(await ids('?body=congress')).toEqual(['src-2', 'src-1'])
    expect(await ids('?body=demo')).toEqual([])
    // Bob sits in the Senate, so a Congress-only feed leaves him out of the story.
    expect(await (await feed('?body=congress')).text()).not.toContain('Bob Beta')
  })

  it('names the selection and links back to the same slice of the page', async () => {
    const xml = await (await feed('?question=hot')).text()
    expect(xml).toContain('<title>Sporelight: latest on the record (Hot Topic)</title>')
    expect(xml).toContain('<link rel="alternate" type="text/html" href="http://sporelight.test/news?question=hot"/>')
  })

  it('puts a report published late at the top, above 20 that came in after it, and never dates it back', async () => {
    const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}T09:00:00.000Z`
    const file = (name: string, arrived: string) => [
      env.DB.prepare(`INSERT INTO sources (id, url, created_at) VALUES (?1, 'https://news.example/' || ?1, ?2)`).bind(`src-${name}`, arrived),
      env.DB.prepare(`INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES (?1, 'ann', 'says', '2026-11-01', ?1, ?2)`).bind(`act-${name}`, arrived),
      env.DB.prepare(`INSERT INTO reports (id, source_id, act_id, created_at) VALUES (?1, ?2, ?3, ?4)`).bind(`rep-${name}`, `src-${name}`, `act-${name}`, arrived),
    ]
    const decide = (name: string, id: string, decidedAt: string) =>
      env.DB.prepare(`INSERT INTO decisions (id, act_id, question_id, alignment, weight, decided_by, decided_at) VALUES (?, ?, 'cold', 'against', 'clear', '${EDITORS_ID}', ?)`).bind(id, `act-${name}`, decidedAt)
    const later = Array.from({ length: 20 }, (_, i) => `later-${i}`)
    await env.DB.batch([...file('late', day(1)), decide('late', 'd-late', day(29)), ...later.flatMap((name) => [...file(name, day(20)), decide(name, `d-${name}`, day(20))])])
    const entries = async () => {
      await caches.default.delete(new Request('http://sporelight.test/feed.xml'))
      return (await (await feed()).text()).split('<entry>')
    }

    const [head, first, ...rest] = await entries()
    expect(rest).toHaveLength(19)
    expect(head).toContain(`<updated>${day(29)}</updated>`)
    expect(first).toContain(`<id>urn:sporelight:story:src-late:${day(1)}</id>`)
    expect(first).toContain(`<published>${day(29)}</published>`)
    expect(first).toContain(`<updated>${day(29)}</updated>`)

    // Another decision on it, later still, leaves the entry as it was.
    await decide('late', 'd-late-again', day(30)).run()
    expect((await entries())[1]).toBe(first)
  })

  it('answers 404 for a question or body that does not exist', async () => {
    expect((await feed('?question=nope')).status).toBe(404)
    expect((await feed('?body=nope')).status).toBe(404)
  })
})

describe('what a reader socket is sent of proposals', () => {
  it('sends none until the reader subscribes, then the whole table', async () => {
    const reader = await partySocket()
    await until(() => reader.channels().has('bodies') && reader.channels().has('reviews'))

    // A new proposal while connected: its source reaches the reader, the proposal does not.
    const seen = reader.frames.length
    expect(await (await send('/api/proposals', proposal({ quote: 'Posted while a reader is connected.', source_url: 'https://news.example/live' }))).json()).toMatchObject({
      ok: true,
      duplicate: false,
    })
    await until(() => reader.frames.slice(seen).some((f) => f.channel === 'sources'))
    expect(reader.channels().has('proposals')).toBe(false)
    expect(reader.channels().has('proposal_items')).toBe(false)

    // What the feed's waiting mode asks for: both tables, unsliced.
    reader.send({ subscribe: 'proposals' })
    reader.send({ subscribe: 'proposal_items' })
    await until(() => rowsOn(reader.frames, 'proposal_items').length > 0 && rowsOn(reader.frames, 'proposals').length > 0)
    const sentIn = new Set(rowsOn(reader.frames, 'proposal_items').map((i) => i.act_id))
    const acts = await rows<{ id: string }>(`SELECT id FROM acts WHERE body IN (?, ?)`, WAITING, 'Posted while a reader is connected.')
    expect(acts).toHaveLength(2)
    for (const a of acts) expect(sentIn).toContain(a.id)
    expect(rowsOn(reader.frames, 'proposal_notes')).toEqual([])
    reader.close()
  })
})
