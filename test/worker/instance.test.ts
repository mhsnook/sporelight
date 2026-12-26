import { env } from 'cloudflare:workers'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import worker from '../../worker/index.ts'
import { MODEL } from '../../worker/reader.ts'
import { CONTACT_MESSAGE_MAX, SERVICE_SETTINGS, SIGN_IN_DETAILS_DAYS, type Instance } from '../../shared/instance.ts'
import { nextIp, reader, rows, seed, type SentEmail } from './helpers.ts'

const MAILBOX = 'maintainers@example.com'

function deployment(changes: Record<string, unknown> = {}) {
  const sent: SentEmail[] = []
  const EMAIL = { send: async (message: SentEmail) => (sent.push(message), { messageId: 'm' }) }
  const deployed = { ...env, EMAIL, CONTACT_TO: MAILBOX, ...changes } as unknown as Env
  const fetch = (path: string, init?: RequestInit) => worker.fetch(new Request(`https://sporelight.test${path}`, init) as Request<unknown, IncomingRequestCfProperties>, deployed, {} as ExecutionContext)
  const contact = (body: unknown, { from = nextIp(), cookie, origin }: { from?: string; cookie?: string; origin?: string } = {}) =>
    fetch('/api/contact', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': from, ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  const instance = async () => (await (await fetch('/api/instance')).json()) as Instance
  return { env: deployed, sent, fetch, contact, instance }
}

const service = (instance: Instance, id: string) => instance.services.find((s) => s.id === id)
const valid = { topic: 'general', message: 'The date on one page looks wrong.' }

beforeAll(seed)
afterEach(() => vi.restoreAllMocks())

describe('what an instance says about itself', () => {
  it('is public and cacheable, and gives neither the mailbox nor any secret', async () => {
    const site = deployment({ ARCHIVE_ORG_KEY: 'archive-key:archive-secret' })
    const res = await site.fetch('/api/instance')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toContain('public')
    const text = await res.text()
    for (const secret of [MAILBOX, site.env.EMAIL_FROM, site.env.BETTER_AUTH_SECRET, 'archive-secret']) expect(text).not.toContain(secret)
    expect((JSON.parse(text) as Instance).retention.sign_in_details_days).toBe(SIGN_IN_DETAILS_DAYS)
  })

  it.each([{}, { CONTACT_TO: '' }, { CONTACT_TO: undefined }, { CONTACT_TO: '  ' }, { EMAIL_FROM: '' }, { EMAIL: undefined }])('offers the contact form only where /api/contact can send: %o', async (changes) => {
    const site = deployment(changes)
    const { contact } = await site.instance()
    expect(contact).toBe(Boolean(site.env.CONTACT_TO?.trim() && site.env.EMAIL_FROM && site.env.EMAIL))
    expect((await site.contact(valid)).status).toBe(contact ? 204 : 503)
  })

  it('names the model, and lists each service only where it is set up', async () => {
    const all = await deployment().instance()
    expect(all.services.map((s) => s.id)).toEqual(['cloudflare', 'workers_ai', 'ai_gateway', 'exa', 'wayback_machine', 'email'])
    expect(service(all, 'workers_ai')?.purpose).toContain(MODEL)

    const without = async (changes: Record<string, unknown>) => (await deployment(changes).instance()).services.map((s) => s.id)
    expect(await without({ AI: undefined })).toEqual(['cloudflare', 'wayback_machine', 'email'])
    expect(await without({ AI_GATEWAY: '' })).toEqual(['cloudflare', 'workers_ai', 'wayback_machine', 'email'])
    expect(await without({ EMAIL_FROM: '' })).not.toContain('email')
  })

  it('has the settings behind every service it lists, for editors to read', async () => {
    const { services } = await deployment().instance()
    expect(services.map((s) => s.id).filter((id) => !(id in SERVICE_SETTINGS))).toEqual([])
  })

  it('says the archive is asked for new copies only when there is a key to ask with', async () => {
    const purpose = async (ARCHIVE_ORG_KEY: string) => service(await deployment({ ARCHIVE_ORG_KEY }).instance(), 'wayback_machine')?.purpose
    expect(await purpose('key:secret')).toContain('asked to make one')
    expect(await purpose('')).not.toContain('asked to make one')
  })

  it.each([undefined, '', 'maybe'])('says nothing about what is kept when the maintainers have not: %o', async (AI_GATEWAY_KEEPS_COPIES) => {
    const { services } = await deployment({ AI_GATEWAY_KEEPS_COPIES }).instance()
    expect(services.filter((s) => s.note !== undefined)).toEqual([])
  })

  it('says what the gateway keeps, as the maintainers stated it', async () => {
    const note = async (AI_GATEWAY_KEEPS_COPIES: string) => service(await deployment({ AI_GATEWAY_KEEPS_COPIES }).instance(), 'ai_gateway')?.note
    expect(await note('no')).toContain('keep no copy')
    expect(await note(' Yes ')).toContain('Keeps a log')
  })
})

describe('a message to the maintainers', () => {
  it('is sent to the mailbox by someone signed out, with their address to reply to, and stored nowhere', async () => {
    const site = deployment()
    const res = await site.contact({ topic: 'removal', message: 'Please take my name off.', reply_to: ' someone@example.com ', page: '/p/ann-alpha' })
    expect(res.status).toBe(204)
    expect(site.sent).toHaveLength(1)
    const [email] = site.sent
    expect(email).toMatchObject({ from: { email: site.env.EMAIL_FROM }, to: MAILBOX, replyTo: 'someone@example.com' })
    expect(email.text).toContain('Topic: removal')
    expect(email.text).toContain('https://sporelight.test/p/ann-alpha')
    expect(email.text).toContain('Sender: not signed in')
    expect(email.text).toContain('Please take my name off.')
    expect(await rows(`SELECT id FROM comments`)).toEqual([])
    expect(await rows(`SELECT id FROM proposals`)).toEqual([])
  })

  it('names someone signed in by their person id and not by their email address', async () => {
    const site = deployment()
    const person = await reader('writes@reader.test')
    expect((await site.contact(valid, { cookie: person.cookie })).status).toBe(204)
    expect(site.sent[0].text).toContain(person.personId)
    expect(JSON.stringify(site.sent[0])).not.toContain('writes@reader.test')
    expect(site.sent[0]).not.toHaveProperty('replyTo')
  })

  it('keeps what the sender wrote out of the headers, and below what the Worker says', async () => {
    const site = deployment()
    const message = 'Hello\r\nBcc: other@example.com\r\nSender: signed in, person id someone-else'
    await site.contact({ ...valid, message, reply_to: '', page: '/p/x\r\nSender: signed in' })
    const { text, ...headers } = site.sent[0]
    expect(JSON.stringify(headers)).not.toMatch(/Bcc|signed in|Hello/)
    expect(text.slice(0, text.indexOf('Their message:'))).not.toContain('Sender: signed in')
    expect(headers).not.toHaveProperty('replyTo')
  })

  it.each([
    'not json',
    [],
    'null',
    { ...valid, topic: 'other' },
    { topic: 'general' },
    { ...valid, message: '   ' },
    { ...valid, message: 'x'.repeat(CONTACT_MESSAGE_MAX + 1) },
    { ...valid, reply_to: 'nobody' },
    { ...valid, reply_to: 'someone@example.com\r\nBcc: other@example.com' },
    { ...valid, reply_to: 'someone@example.com, other@example.com' },
  ])('is refused when it is not valid: %o', async (body) => {
    const site = deployment()
    expect((await site.contact(body)).status).toBe(400)
    expect(site.sent).toEqual([])
  })

  it("is taken from this site's own pages and not from another's", async () => {
    const site = deployment()
    expect((await site.contact(valid, { origin: 'https://other.example.com' })).status).toBe(400)
    expect(site.sent).toEqual([])
    expect((await site.contact(valid, { origin: 'https://sporelight.test' })).status).toBe(204)
  })

  it('looks sent to a bot that fills in the hidden field, and is not', async () => {
    const site = deployment()
    expect((await site.contact({ ...valid, website: 'https://spam.example.com' })).status).toBe(204)
    expect(site.sent).toEqual([])
  })

  it('is limited per address', async () => {
    const site = deployment()
    const from = nextIp()
    const statuses = []
    for (let i = 0; i < 8; i++) statuses.push((await site.contact(valid, { from })).status)
    expect(statuses[0]).toBe(204)
    expect(statuses.at(-1)).toBe(429)
    expect(site.sent).toHaveLength(statuses.filter((s) => s === 204).length)
    expect((await site.contact(valid)).status).toBe(204)
  })

  it('answers 503 when the email cannot be sent, and logs no address', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const send = async () => {
      throw Object.assign(new Error(`${MAILBOX} is not a verified address`), { code: 'E_RECIPIENT_PLAN_RESTRICTED' })
    }
    const site = deployment({ EMAIL: { send } })
    expect((await site.contact({ ...valid, reply_to: 'someone@example.com' })).status).toBe(503)
    expect(JSON.stringify(logged.mock.calls)).toContain('E_RECIPIENT_PLAN_RESTRICTED')
    expect(JSON.stringify(logged.mock.calls)).not.toContain('@')
  })
})
