import { env, exports } from 'cloudflare:workers'
import { beforeAll, describe, expect, it } from 'vitest'
import { allCollections } from '../../shared/schema.ts'
import { PARTY, type Frame, editor, keyOf, mcpClient, nextIp, noOutsidePages, partyWrite, proposal, reader, rows, seed, setZone, until } from './helpers.ts'

const SITE = 'https://sporelight.test'
type Credential = { cookie: string } | { 'x-api-key': string } | { cookie: string; 'x-api-key': string }

const request = (path: string, method: string, as: Credential, body?: unknown) =>
  exports.default.fetch(`${SITE}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': nextIp(), origin: SITE, ...as },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const write = (channel: string, type: string, value: Record<string, unknown>, as: Credential) =>
  exports.default.fetch(PARTY, { method: 'POST', headers: { 'content-type': 'application/json', ...as }, body: JSON.stringify([{ channel, ops: [{ type, value }] }]) })

let boss: Awaited<ReturnType<typeof editor>>
let session: { cookie: string }
let key: { 'x-api-key': string }
let member: Awaited<ReturnType<typeof reader>>
let proposalId: string

const decision = (id: string) => ({ id, act_id: 'act-one', question_id: 'hot', alignment: 'aligned', weight: 'clear', decided_by: boss.personId, decided_at: '2026-11-24T00:00:00.000Z' })
const mark = () => ({ act_id: 'act-two', same_as_id: 'act-one', marked_by: boss.personId, marked_at: '2026-11-25T00:00:00.000Z' })

beforeAll(async () => {
  noOutsidePages()
  await seed()
  boss = await editor('editor@reader.test', 'An Editor')
  session = { cookie: boss.cookie }
  key = { 'x-api-key': await keyOf(boss.cookie) }
  member = await reader('member@reader.test', 'A Member')
  await env.DB.batch(
    ['act-one', 'act-two'].map((id) => env.DB.prepare(`INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES (?, 'ann', 'says', '2026-11-20', 'I am for it.', '2026-11-20T00:00:00Z')`).bind(id)),
  )
  const sent = await member.send('/api/proposals', proposal({ submitter_note: 'Only signed-in people should read this.' }))
  proposalId = ((await sent.json()) as { proposal_id: string }).proposal_id
})

describe('an editor’s API key in the sync room', () => {
  it('makes no decision and no same-act mark, and reviews no proposal', async () => {
    expect((await write('decisions', 'insert', decision('by-key'), key)).status).toBe(401)
    expect((await write('same_acts', 'insert', mark(), key)).status).toBe(401)
    expect((await write('proposals', 'update', { id: proposalId, status: 'reviewed' }, key)).status).toBe(401)
    expect(await rows(`SELECT id FROM decisions WHERE id = 'by-key'`)).toEqual([])
    expect(await rows(`SELECT act_id FROM same_acts`)).toEqual([])
    expect(await rows(`SELECT status, reviewed_by FROM proposals WHERE id = ?`, proposalId)).toEqual([{ status: 'pending', reviewed_by: null }])
  })

  it.each(allCollections.map((c) => c.name))('writes nothing to %s', async (channel) => {
    for (const type of ['insert', 'update', 'delete']) expect((await write(channel, type, { id: 'forged', act_id: 'forged' }, key)).status, type).toBe(401)
  })

  it('writes no review of the editor’s own, and neither does the key of an agent that signed up', async () => {
    const agent = (await (await mcpClient()).callTool({ name: 'sign_up', arguments: { name: 'Reviewing agent' } })).structuredContent as { id: string; api_key: string }
    const now = new Date().toISOString()
    const review = (reviewer_id: string) => ({ id: crypto.randomUUID(), reviewer_id, act_id: 'act-one', question_id: 'cold', alignment: 'aligned', weight: 'clear', based_on: null, created_at: now, updated_at: now })
    expect((await write('reviews', 'insert', review(boss.personId), key)).status).toBe(401)
    expect((await write('reviews', 'insert', review(agent.id), { 'x-api-key': agent.api_key })).status).toBe(401)
    expect(await rows(`SELECT id FROM reviews WHERE act_id = 'act-one'`)).toEqual([])
  })

  it('is refused also when the editor’s session cookie comes with it', async () => {
    expect((await write('site', 'update', { id: 'site', time_zone: 'Asia/Tokyo' }, { ...key, ...session })).status).toBe(401)
    expect(await rows(`SELECT time_zone FROM site`)).toEqual([{ time_zone: 'UTC' }])
  })

  it('opens a socket that is sent only what a signed-out reader is', async () => {
    // How many rows of each table the first snapshot holds.
    const snapshotFor = async (as: Partial<Credential>) => {
      const { webSocket } = await exports.default.fetch(PARTY, { headers: { upgrade: 'websocket', ...as } })
      const sent: Record<string, number> = {}
      webSocket!.addEventListener('message', (e) => {
        const { channel, ops } = JSON.parse(e.data as string) as Frame
        if (ops) sent[channel] = (sent[channel] ?? 0) + ops.length
      })
      webSocket!.accept()
      await until(() => 'site' in sent)
      // Let the rest of the snapshot arrive: an absence below means nothing before that.
      await new Promise((r) => setTimeout(r, 100))
      webSocket!.close()
      return sent
    }
    expect((await snapshotFor(session)).proposal_notes).toBe(1)
    const signedOut = await snapshotFor({})
    expect(signedOut.proposal_notes ?? 0).toBe(0)
    expect(await snapshotFor(key)).toEqual(signedOut)
  })
})

describe('an editor’s API key on the Worker’s routes', () => {
  it.each([
    ['GET', '/api/editor/news-runs'],
    ['GET', '/api/editor/news-reader'],
    ['GET', '/api/editor/account-dates'],
    ['GET', '/api/editor/news-runs/none'],
    ['POST', '/api/editor/news-search'],
    ['POST', '/api/editor/past-search'],
  ])('%s %s refuses it', async (method, path) => {
    const body = method === 'POST' ? {} : undefined
    expect((await request(path, method, key, body)).status).toBe(403)
    expect((await request(path, method, { ...key, ...session }, body)).status).toBe(403)
  })

  it('changes nobody’s role and deactivates nobody', async () => {
    const account = () => rows(`SELECT role, banned FROM auth_users WHERE id = ?`, member.personId)
    const before = await account()
    const asks = [
      ['set-role', { userId: member.personId, role: 'editor' }],
      ['ban-user', { userId: member.personId, reviews: 'keep' }],
      ['unban-user', { userId: member.personId }],
    ] as const
    for (const [path, body] of asks) expect((await request(`/api/auth/admin/${path}`, 'POST', key, body)).status, path).toBe(401)
    expect(await account()).toEqual(before)
  })

  it('is held to the limit on a member’s tool requests', async () => {
    const statuses: number[] = []
    for (let i = 0; i < 6; i++) statuses.push((await request('/api/archive', 'POST', key, { source_id: `none-${i}` })).status)
    expect(statuses.slice(0, 5)).not.toContain(429)
    expect(statuses[5]).toBe(429)
  })
})

describe('an editor’s API key as an agent’s', () => {
  it('still reads and sends evidence through MCP, which waits for an editor', async () => {
    const client = await mcpClient(nextIp(), key['x-api-key'])
    const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as { isError?: boolean; structuredContent?: Record<string, unknown> }
    expect((await call('whoami', {})).structuredContent).toMatchObject({ signed_in: true, id: boss.personId })
    const sent = await call('submit_evidence', { question_id: 'hot', decider_id: 'eve', kind: 'says', reading: 'aligned', quote: 'Eve Epsilon said she would vote for it.', source_url: 'https://news.example/by-key' })
    expect(sent.structuredContent).toMatchObject({ queued: true })
    const id = sent.structuredContent!.proposal_id as string
    expect(await rows(`SELECT submitted_by, status, reviewed_by FROM proposals WHERE id = ?`, id)).toEqual([{ submitted_by: boss.personId, status: 'pending', reviewed_by: null }])
    expect(await rows(`SELECT d.id FROM decisions d JOIN proposal_items i ON i.act_id = d.act_id WHERE i.proposal_id = ?`, id)).toEqual([])
  })
})

describe('the same editor’s session', () => {
  it('still decides, marks the same act, reviews a proposal and changes the site through the room', async () => {
    expect((await write('decisions', 'insert', decision('by-session'), session)).status).toBe(200)
    expect((await write('same_acts', 'insert', mark(), session)).status).toBe(200)
    expect((await write('proposals', 'update', { id: proposalId, status: 'reviewed' }, session)).status).toBe(200)
    expect((await partyWrite(setZone('UTC'), undefined, boss.cookie)).status).toBe(200)
    expect(await rows(`SELECT decided_by FROM decisions WHERE id = 'by-session'`)).toEqual([{ decided_by: boss.personId }])
    expect(await rows(`SELECT marked_by FROM same_acts`)).toEqual([{ marked_by: boss.personId }])
    expect(await rows(`SELECT status, reviewed_by FROM proposals WHERE id = ?`, proposalId)).toEqual([{ status: 'reviewed', reviewed_by: boss.personId }])
  })

  it('still uses the editors’ routes and changes a role', async () => {
    expect((await request('/api/editor/news-runs', 'GET', session)).status).toBe(200)
    expect((await request('/api/auth/admin/set-role', 'POST', session, { userId: member.personId, role: 'editor' })).status).toBe(200)
    expect((await request('/api/auth/admin/set-role', 'POST', session, { userId: member.personId, role: 'member' })).status).toBe(200)
  })
})
