import { env, exports } from 'cloudflare:workers'
import { beforeAll, describe, expect, it } from 'vitest'
import worker from '../../worker/index.ts'
import { editor, mailbox, nextIp, post, reader, rows, seed } from './helpers.ts'

const CHECK = 'http://sporelight.test/api/setup'
const check = (cookie?: string) => exports.default.fetch(CHECK, cookie ? { headers: { cookie } } : undefined)
const roles = () => rows(`SELECT id, role, banned FROM auth_users ORDER BY id`)

type Signed = Awaited<ReturnType<typeof reader>>
let first: Signed
let second: Signed
let deactivated: Signed
let member: Signed

beforeAll(async () => {
  await seed()
  first = await editor('one@editor.test')
  second = await editor('two@editor.test')
  deactivated = await editor('gone@editor.test')
  member = await reader('member@reader.test')
  const banned = await mailbox().call('/api/auth/admin/ban-user', { userId: deactivated.personId, reviews: 'keep' }, nextIp(), first.cookie)
  expect(banned.status).toBe(200)
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO auth_users (id, name, email, emailVerified, createdAt, updatedAt, isAnonymous, role) VALUES ('agent-1', 'Agent', 'agent-1@agents.sporelight.invalid', 0, 't', 't', 1, 'member')`),
    env.DB.prepare(`INSERT INTO people (id, kind, display_name, created_at) VALUES ('agent-1', 'agent', 'Agent', 't')`),
  ])
})

describe('a site with two editors, a deactivated editor, a member and an agent', () => {
  it('answers everyone that it needs no first editor, and lets nothing keep the answer', async () => {
    for (const cookie of [undefined, member.cookie, deactivated.cookie, first.cookie]) {
      const res = await check(cookie)
      expect(await res.json()).toEqual({ needed: false })
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
  })

  it('makes nobody the first editor: not a signed-out reader, a member, a deactivated editor or an editor', async () => {
    const before = await roles()
    const ask = async (cookie?: string) => (await post('/api/setup', {}, undefined, undefined, cookie)).status
    expect(await ask()).toBe(401)
    expect(await ask(member.cookie)).toBe(409)
    expect(await ask(deactivated.cookie)).toBe(401)
    expect(await ask(second.cookie)).toBe(409)
    expect(await roles()).toEqual(before)
  })

  it('does not answer that an editor is needed when the accounts cannot be read', async () => {
    const DB = {
      prepare() {
        throw new Error('D1 is unavailable')
      },
    }
    const answer = worker.fetch(new Request(CHECK) as Request<unknown, IncomingRequestCfProperties>, { ...env, DB } as unknown as Env, {} as ExecutionContext)
    await expect(answer).rejects.toThrow('D1 is unavailable')
  })
})
