import { createScheduledController } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import worker from '../../worker/index.ts'
import { ARCHIVE_CRON } from '../../worker/archive.ts'
import { SIGN_IN_DETAILS_DAYS } from '../../shared/instance.ts'
import type { AccountDates } from '../../shared/schema.ts'
import { PARTY, editor, type Frame, partySocket, post, reader, rows, seed, until } from './helpers.ts'

// What the public does not see about people who sign in, and how long the site keeps it.

const DAY_MS = 86_400_000
const NOW = new Date('2026-12-20T12:00:00.000Z')
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS)

type Signed = Awaited<ReturnType<typeof reader>>
let member: Signed
let chief: Signed

beforeAll(async () => {
  await seed()
  member = await reader('member@reader.test', 'A Member')
  chief = await editor('chief@editor.test', 'An Editor')
})
afterEach(() => vi.restoreAllMocks())

describe('the scheduled pass on old sign-in details', () => {
  const run = async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('no', { status: 503 }))
    vi.spyOn(console, 'log').mockImplementation(() => {})
    await worker.scheduled(createScheduledController({ scheduledTime: NOW, cron: ARCHIVE_CRON }), env)
  }
  const session = async (of: Signed) =>
    (await rows<{ ipAddress: string | null; userAgent: string | null; updatedAt: string }>(`SELECT "ipAddress", "userAgent", "updatedAt" FROM auth_sessions WHERE "userId" = ?`, of.personId))[0]
  // Signs someone in and moves that sign-in to `days` before the pass, used since, so it has not ended.
  const signedInAgo = async (email: string, days: number) => {
    const person = await reader(email)
    const [row] = await rows<{ ipAddress: string }>(`SELECT "ipAddress" FROM auth_sessions WHERE "userId" = ?`, person.personId)
    expect(row.ipAddress).not.toBe('')
    await env.DB.prepare(`UPDATE auth_sessions SET "createdAt" = ?, "userAgent" = 'A Browser' WHERE "userId" = ?`).bind(daysAgo(days).toISOString(), person.personId).run()
    return person
  }

  it('clears the IP address and browser of a sign-in past the limit and nothing else, keeps those of a newer one, and signs nobody out', async () => {
    const older = await signedInAgo('older@reader.test', SIGN_IN_DETAILS_DAYS + 1)
    const newer = await signedInAgo('newer@reader.test', SIGN_IN_DETAILS_DAYS - 1)
    const [before, kept] = [await session(older), await session(newer)]
    await run()
    // updatedAt is what /editors/accounts shows as when they were last seen.
    expect(await session(older)).toEqual({ ipAddress: null, userAgent: null, updatedAt: before.updatedAt })
    expect(await session(newer)).toEqual(kept)
    expect(kept.userAgent).toBe('A Browser')
    for (const person of [older, newer]) {
      const res = await exports.default.fetch('http://sporelight.test/api/auth/get-session', { headers: { cookie: person.cookie } })
      expect(((await res.json()) as { user: { id: string } }).user.id).toBe(person.personId)
      expect((await post('/api/me/name', { display_name: 'Still Here' }, undefined, undefined, person.cookie)).status).toBe(200)
    }
  })

  it('deletes a count of requests from an address past the limit and keeps a newer one', async () => {
    const count = (key: string, days: number) =>
      env.DB.prepare(`INSERT INTO auth_rate_limits (id, key, count, "lastRequest") VALUES (?1, ?1, 1, ?2)`).bind(key, daysAgo(days).getTime())
    await env.DB.batch([count('192.0.2.1|/old', SIGN_IN_DETAILS_DAYS + 1), count('192.0.2.1|/new', SIGN_IN_DETAILS_DAYS - 1)])
    await run()
    expect(await rows(`SELECT key FROM auth_rate_limits WHERE key LIKE '192.0.2.1%'`)).toEqual([{ key: '192.0.2.1|/new' }])
  })
})

describe('when someone first signed in', () => {
  const peopleIn = (frames: Frame[]) => frames.filter((f) => f.channel === 'people').flatMap((f) => f.ops.map((op) => op.value))
  const joinedOf = async (person: Signed) => (await rows<{ created_at: string }>(`SELECT created_at FROM people WHERE id = ?`, person.personId))[0].created_at

  it('is sent to nobody on connecting, whoever they are', async () => {
    for (const cookie of [undefined, member.cookie, chief.cookie]) {
      const socket = await partySocket(undefined, cookie)
      await until(() => peopleIn(socket.frames).some((p) => p.id === member.personId))
      expect(peopleIn(socket.frames).find((p) => p.id === member.personId)).toMatchObject({ display_name: 'A Member', role: 'member' })
      for (const person of peopleIn(socket.frames)) expect(person).not.toHaveProperty('created_at')
      socket.close()
    }
  })

  it('is not sent as someone joins or changes their name, and is stored', async () => {
    const socket = await partySocket()
    await until(() => socket.frames.some((f) => f.channel === 'people'))
    const before = socket.frames.length
    const joiner = await reader('joiner@reader.test', 'Just Joined')
    const heard = () => peopleIn(socket.frames.slice(before)).filter((p) => p.id === joiner.personId)
    await until(() => heard().some((p) => p.display_name === 'Just Joined'))
    expect(heard()).toHaveLength(2)
    for (const person of heard()) expect(person).not.toHaveProperty('created_at')
    socket.close()
    expect(await joinedOf(joiner)).toMatch(/^\d{4}-\d\d-\d\dT/)
  })

  it('is left out of the changes a returning browser catches up on, which are logged with it', async () => {
    const [logged] = await rows<{ seq: number; ops: string }>(`SELECT seq, ops FROM _oplog WHERE channel = 'people' AND ops LIKE ? ORDER BY seq LIMIT 1`, `%${member.personId}%`)
    expect(logged.ops).toContain(await joinedOf(member))
    const res = await exports.default.fetch(`${PARTY}&since=${logged.seq - 1}`, { headers: { upgrade: 'websocket' } })
    const frames: Frame[] = []
    res.webSocket!.addEventListener('message', (e) => void frames.push(JSON.parse(e.data as string)))
    res.webSocket!.accept()
    await until(() => peopleIn(frames).some((p) => p.id === member.personId))
    // A replay, not a snapshot: it starts from the write that added the person.
    expect(frames.find((f) => f.channel === 'people')!.seq).toBe(logged.seq)
    for (const person of peopleIn(frames)) expect(person).not.toHaveProperty('created_at')
    res.webSocket!.close()
  })

  it('is told to an editor, with when each account was last used, and refused to anyone else', async () => {
    const ask = (cookie?: string) => exports.default.fetch('http://sporelight.test/api/editor/account-dates', cookie ? { headers: { cookie } } : undefined)
    expect((await ask()).status).toBe(401)
    expect((await ask(member.cookie)).status).toBe(403)
    const answer = await (await ask(chief.cookie)).text()
    const { accounts } = JSON.parse(answer) as { accounts: Record<string, AccountDates> }
    expect(accounts[member.personId].joined).toBe(await joinedOf(member))
    expect(accounts[member.personId].last_seen).not.toBeNull()
    expect(answer).not.toContain('@')
  })
})
