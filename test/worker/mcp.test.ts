import { env, exports } from 'cloudflare:workers'
import { beforeAll, describe, expect, it } from 'vitest'
import { EDITORS_ID, dayIn } from '../../shared/schema.ts'
import { AGENT_KEY_PREFIX } from '../../worker/auth.ts'
import { FIND_LIMIT } from '../../worker/mcp.ts'
import { PARTY, editor, mailbox, mcpClient, nextIp, partyWrite, post, reader, rows, seed, setZone } from './helpers.ts'

type ToolResult = { isError?: boolean; content: { type: string; text: string }[]; structuredContent?: Record<string, unknown> }
const call = async (name: string, args: Record<string, unknown>, key?: string) => (await (await mcpClient(nextIp(), key)).callTool({ name, arguments: args })) as ToolResult
const signUp = async (name: string) => (await call('sign_up', { name })).structuredContent as { id: string; api_key: string; kind: string }
const textOf = (result: ToolResult) => result.content.map((c) => c.text).join('\n')

const evidence = (over: Record<string, unknown> = {}) => ({
  question_id: 'hot',
  decider_id: 'ann',
  kind: 'says',
  reading: 'aligned',
  quote: 'I will vote for it when it reaches the floor.',
  source_url: `https://news.example/mcp-${crypto.randomUUID()}`,
  ...over,
})

beforeAll(async () => {
  await seed()
  await env.DB.batch(
    [
      `INSERT INTO sources (id, url, title, created_at) VALUES ('src-ann', 'https://news.example/ann-speech', 'Ann speaks', '2026-10-01T00:00:00Z')`,
      `INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('act-ann', 'ann', 'says', '2026-10-01', 'I support this, plainly.', '2026-10-01T00:00:00Z')`,
      `INSERT INTO reports (id, source_id, act_id, created_at) VALUES ('rep-ann', 'src-ann', 'act-ann', '2026-10-01T00:00:00Z')`,
      `INSERT INTO decisions (id, act_id, question_id, alignment, weight, decided_by, decided_at) VALUES ('read-ann', 'act-ann', 'hot', 'aligned', 'clear', '${EDITORS_ID}', '2026-10-01T00:00:00Z')`,
      `INSERT INTO questions (id, slug, body_id, parent_id, kind, title, short_title, against_parent) VALUES ('weakening', 'weakening', 'congress', 'hot', 'position', 'the weakening amendment', 'Weakening', 1)`,
      `INSERT INTO questions (id, slug, body_id, parent_id, kind, title, short_title, archived_at) VALUES ('shelved-step', 'shelved-step', 'congress', 'hot', 'position', 'the shelved step', 'Shelved step', '2026-06-01T00:00:00.000Z')`,
      `INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('act-weakening', 'ann', 'says', '2026-10-02', 'Not a fan of the amendment.', '2026-10-02T00:00:00Z')`,
      // Passing, so nothing is carried up to the question the other tests read.
      `INSERT INTO decisions (id, act_id, question_id, alignment, weight, decided_by, decided_at) VALUES ('read-weakening', 'act-weakening', 'weakening', 'aligned', 'passing', '${EDITORS_ID}', '2026-10-02T00:00:00Z')`,
      `UPDATE roles SET affiliation = 'Unity' WHERE decider_id IN ('ann', 'eve')`,
      `INSERT INTO group_speakers (id, decider_id, body_id, affiliation) SELECT 'speaks-ann', 'ann', s.body_id, 'Unity' FROM roles r JOIN seats s ON s.id = r.seat_id WHERE r.decider_id = 'ann'`,
    ].map((sql) => env.DB.prepare(sql)),
  )
})

describe('/mcp: reading the record', () => {
  it('offers the read tools, sign_up, whoami and submit_evidence', async () => {
    const { tools } = await (await mcpClient()).listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(['find_deciders', 'get_positions', 'get_record', 'list_questions', 'sign_up', 'submit_evidence', 'whoami'])
    const submit = tools.find((t) => t.name === 'submit_evidence')!
    expect(submit.inputSchema.required).toEqual(expect.arrayContaining(['question_id', 'decider_id', 'quote', 'source_url']))
    expect(submit.inputSchema.required).not.toContain('source_title')
    expect(tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name)).not.toContain('submit_evidence')
  })

  it('lists open questions and leaves out closed ones, and an archived one under an open one', async () => {
    const { questions } = (await call('list_questions', {})).structuredContent as { questions: { id: string; bodies: { slug: string }[]; sub_questions: { id: string }[] }[] }
    const ids = questions.map((q) => q.id)
    expect(ids).toEqual(expect.arrayContaining(['hot', 'cold', 'demo-hot', 'closing']))
    expect(ids).not.toContain('closed')
    expect(questions.find((q) => q.id === 'hot')).toMatchObject({ title: 'the hot plan', asks: 'Whether to support the hot plan' })
    expect(questions.find((q) => q.id === 'hot')!.sub_questions.map((q) => q.id)).toEqual(['weakening'])
    expect(questions.find((q) => q.id === 'hot')!.bodies.map((b) => b.slug)).toEqual(['congress', 'senate'])
  })

  it('works out positions from the published record, in every body the question is put to', async () => {
    const { people } = (await call('get_positions', { question: 'hot' })).structuredContent as { people: { decider_id: string; standing: string; acts_on_record: number }[] }
    expect(people.map((p) => p.decider_id).sort()).toEqual(['ann', 'bob', 'eve', 'fay'])
    expect(people.find((p) => p.decider_id === 'ann')).toMatchObject({ standing: 'aligned', acts_on_record: 1 })
    expect(people.find((p) => p.decider_id === 'eve')).toMatchObject({ standing: 'unknown', acts_on_record: 0 })
  })

  it('says where someone stands on the thing itself beside whether they are aligned', async () => {
    const record = (await call('get_record', { question: 'weakening', person: 'ann' })).structuredContent
    expect(record).toMatchObject({ question: 'Whether to oppose the weakening amendment', standing: 'lean_aligned', standing_label: 'Probably opposes', record: [{ reading: 'aligned', reading_label: 'Opposes' }] })
  })

  it('gives a presumed position in a field of its own, and leaves the standing and the record as they are', async () => {
    const presumed = { alignment: 'aligned', from: [expect.objectContaining({ speaker_id: 'ann', speaks_for: 'Unity', group_kind: 'party', alignment: 'aligned' })] }
    const { people } = (await call('get_positions', { question: 'hot' })).structuredContent as { people: { decider_id: string }[] }
    expect(people.find((p) => p.decider_id === 'eve')).toMatchObject({ standing: 'unknown', from_record: 'unknown', acts_on_record: 0, presumed })
    for (const id of ['ann', 'bob']) expect(people.find((p) => p.decider_id === id)).toMatchObject({ presumed: null })
    expect((await call('get_record', { question: 'hot', person: 'eve' })).structuredContent).toMatchObject({ standing: 'unknown', record: [], presumed })
  })

  it('narrows positions to one body or one standing', async () => {
    const inSenate = (await call('get_positions', { question: 'hot', body: 'senate' })).structuredContent as { people: { decider_id: string }[] }
    expect(inSenate.people.map((p) => p.decider_id)).toEqual(['bob'])
    const supporters = (await call('get_positions', { question: 'hot', standing: 'aligned' })).structuredContent as { people: { decider_id: string }[] }
    expect(supporters.people.map((p) => p.decider_id)).toEqual(['ann'])
  })

  it('gives the acts behind a position with their sources, by id or slug', async () => {
    const result = (await call('get_record', { question: 'hot', person: 'ann-alpha' })).structuredContent as { record: { words: string; sources: { url: string }[] }[] }
    expect(result.record).toEqual([expect.objectContaining({ words: 'I support this, plainly.', checked: true, sources: [expect.objectContaining({ url: 'https://news.example/ann-speech' })] })])
  })

  it('finds deciders by part of a name', async () => {
    const found = (await call('find_deciders', { name: 'alph' })).structuredContent as { deciders: { id: string; seats: { body: string }[] }[]; more: number }
    expect(found).toEqual({ deciders: [expect.objectContaining({ id: 'ann', seats: [expect.objectContaining({ body: 'Congress' })], url: expect.stringMatching(/\/p\/ann-alpha$/) })], more: 0 })
  })

  it('finds deciders by an other name, and gives their other names', async () => {
    const { cookie } = await editor(`mcp-${crypto.randomUUID()}@reader.test`)
    expect((await partyWrite([{ channel: 'deciders', ops: [{ type: 'update', value: { id: 'eve', other_names: ['Evie Epsilon'] } }] }], undefined, cookie)).status).toBe(200)
    const found = (await call('find_deciders', { name: 'evie' })).structuredContent as { deciders: { id: string; other_names: string[] }[] }
    expect(found.deciders.map((d) => [d.id, d.other_names])).toEqual([['eve', ['Evie Epsilon']]])
    const unnamed = (await call('find_deciders', { name: 'alph' })).structuredContent as { deciders: { other_names: string[] }[] }
    expect(unnamed.deciders.map((d) => d.other_names)).toEqual([[]])
  })

  it('returns at most FIND_LIMIT deciders, and says how many more matched', async () => {
    const extra = Array.from({ length: FIND_LIMIT + 5 }, (_, i) => ({ id: `many-${i}`, slug: `many-${i}`, name: `Manyname ${i}`, sort_name: `Manyname, ${i}`, external_id: null, url: null }))
    expect((await partyWrite([{ channel: 'deciders', ops: extra.map((value) => ({ type: 'insert', value })) }], undefined, (await editor(`mcp-${crypto.randomUUID()}@reader.test`)).cookie)).status).toBe(200)
    const found = (await call('find_deciders', { name: 'manyname' })).structuredContent as { deciders: unknown[]; more: number }
    expect(found.deciders).toHaveLength(FIND_LIMIT)
    expect(found.more).toBe(5)
  })

  it('says so when a question does not exist', async () => {
    const result = await call('get_positions', { question: 'no-such-question' })
    expect(result.isError).toBe(true)
    expect(textOf(result)).toMatch(/No question "no-such-question"/)
  })
})

describe('the site’s day', () => {
  const openIds = async () => ((await call('list_questions', {})).structuredContent as { questions: { id: string }[] }).questions.map((q) => q.id)

  // The two zones are 25 hours apart, so at any moment the first is a calendar day ahead of the second.
  it('closes a question when its closing day arrives in the site’s time zone, not in UTC', async () => {
    const ahead = 'Pacific/Kiritimati'
    const behind = 'Pacific/Pago_Pago'
    const closesOn = dayIn(ahead)
    expect(dayIn(behind) < closesOn).toBe(true)
    const editorCookie = (await editor(`mcp-${crypto.randomUUID()}@reader.test`)).cookie
    const closing = [{ channel: 'questions', ops: [{ type: 'insert', value: { id: 'closes-today', slug: 'closes-today', body_id: 'congress', parent_id: null, kind: 'position', title: 'the closing question', short_title: 'Closes Today', description: null, reference_url: null, chamber: null, is_hot: false, sort: 9, threshold: null, act_label: null, status: 'lapsed', closed_on: closesOn, closed_note: null, archived_at: null, decides_on: null, against_parent: false } }] }]
    expect((await partyWrite(closing, undefined, editorCookie)).status).toBe(200)

    expect((await partyWrite(setZone(behind), undefined, editorCookie)).status).toBe(200)
    expect(await openIds()).toContain('closes-today')
    expect((await partyWrite(setZone(ahead), undefined, editorCookie)).status).toBe(200)
    expect(await openIds()).not.toContain('closes-today')

    expect((await partyWrite(setZone('UTC'), undefined, editorCookie)).status).toBe(200)
  })

  it('refuses an agent changing the time zone', async () => {
    const agent = await signUp('Clock bot')
    const res = await exports.default.fetch(PARTY, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': agent.api_key }, body: JSON.stringify(setZone('Asia/Tokyo')) })
    expect(res.status).toBe(403)
    expect(await rows(`SELECT time_zone FROM site`)).toEqual([{ time_zone: 'UTC' }])
  })
})

describe('/mcp: agents sign up and send evidence as people', () => {
  // One signed-up agent for the tests about what it sends, not about signing up.
  let shared: Promise<{ id: string; api_key: string }> | undefined
  const sender = () => (shared ??= signUp('Shared test agent'))

  it('signs an agent up as a person labelled agent, under the name it gives, with a key shown once', async () => {
    const agent = await signUp('Harbor Watch monitor')
    expect(agent.kind).toBe('agent')
    expect(agent.api_key.startsWith(AGENT_KEY_PREFIX)).toBe(true)
    expect(await rows(`SELECT kind, display_name FROM people WHERE id = ?`, agent.id)).toEqual([{ kind: 'agent', display_name: 'Harbor Watch monitor' }])
    // Better Auth keeps a hash of the key, never the key.
    const stored = await rows<{ key: string }>(`SELECT key FROM auth_api_keys WHERE referenceId = ?`, agent.id)
    expect(stored).toHaveLength(1)
    expect(stored[0].key).not.toContain(agent.api_key.slice(AGENT_KEY_PREFIX.length))
    // The session it signed up with is ended, so the key is the only way in.
    expect(await rows(`SELECT id FROM auth_sessions WHERE userId = ?`, agent.id)).toEqual([])
  })

  it('knows the agent by its key', async () => {
    const agent = await signUp('Council watcher')
    expect((await call('whoami', {}, agent.api_key)).structuredContent).toEqual({ signed_in: true, id: agent.id, name: 'Council watcher', kind: 'agent' })
    expect((await call('whoami', {})).structuredContent).toEqual({ signed_in: false })
  })

  it('queues what a signed-up agent sends as a reader’s proposal under its person', async () => {
    const agent = await signUp('Ferry desk bot')
    const result = await call('submit_evidence', evidence({ submitter_note: 'From our council monitor.' }), agent.api_key)
    expect(result.structuredContent).toMatchObject({ queued: true, duplicate: false, sent_as: { id: agent.id, name: 'Ferry desk bot' } })
    const proposalId = result.structuredContent!.proposal_id as string
    expect(await rows(`SELECT origin, submitted_by, status FROM proposals WHERE id = ?`, proposalId)).toEqual([{ origin: 'reader', submitted_by: agent.id, status: 'pending' }])
    expect((await rows<{ body: string }>(`SELECT body FROM proposal_notes WHERE proposal_id = ?`, proposalId)).map((n) => n.body)).toEqual(['From our council monitor.'])
    // The act is on file with the agent's own review of it, and the editors have not reviewed it.
    expect(await rows(`SELECT reviewer_id, alignment FROM reviews WHERE act_id IN (SELECT act_id FROM proposal_items WHERE proposal_id = ?)`, proposalId)).toEqual([{ reviewer_id: agent.id, alignment: 'aligned' }])
  })

  it('refuses an agent’s evidence for someone the question is not put to and writes nothing, and takes it on a closed question', async () => {
    const agent = await signUp('Out of scope bot')
    const notPutTo = await call('submit_evidence', evidence({ decider_id: 'dan' }), agent.api_key)
    expect(notPutTo.isError).toBe(true)
    expect(textOf(notPutTo)).toBe('"Hot Topic" is not put to Dan Delta.')
    expect(await rows(`SELECT id FROM proposals WHERE submitted_by = ?`, agent.id)).toEqual([])
    expect(await rows(`SELECT id FROM reviews WHERE reviewer_id = ?`, agent.id)).toEqual([])
    const onClosed = await call('submit_evidence', evidence({ question_id: 'closed' }), agent.api_key)
    expect(onClosed.isError).toBeFalsy()
    expect(await rows(`SELECT question_id FROM reviews WHERE reviewer_id = ?`, agent.id)).toEqual([{ question_id: 'closed' }])
  })

  it('returns what an agent sent in the record at once, marked as not checked by an editor', async () => {
    const agent = await signUp('Fay watcher')
    await call('submit_evidence', evidence({ decider_id: 'fay', quote: 'Fay Zeta said she backs it.' }), agent.api_key)
    const result = (await call('get_record', { question: 'hot', person: 'fay' })).structuredContent as { record: { words: string; checked: boolean }[] }
    expect(result.record).toEqual([expect.objectContaining({ words: 'Fay Zeta said she backs it.', checked: false })])
  })

  it("lists each record entry's reviews by display name, which group the reading comes from, and what a member's confirmation confirms", async () => {
    const agent = await signUp('Eve watcher')
    await call('submit_evidence', evidence({ decider_id: 'eve', quote: 'Eve Epsilon told the paper she is for it.' }), agent.api_key)
    type Entry = { words: string; reading_from: string; reviews: Record<string, unknown>[] }
    const recordOfEve = async () => ((await call('get_record', { question: 'hot', person: 'eve' })).structuredContent as { record: Entry[] }).record.find((e) => e.words.startsWith('Eve Epsilon told'))!
    const sent = await recordOfEve()
    expect(sent.reading_from).toBe('agents')
    expect(sent.reviews).toEqual([expect.objectContaining({ reviewer: 'Eve watcher', reviewer_kind: 'agent', reviewer_on_file: true, alignment: 'aligned', confirms: null, counts: true, not_counted_because: null })])

    const agentsReview = sent.reviews[0].id as string
    const [{ act_id }] = await rows<{ act_id: string }>(`SELECT act_id FROM reviews WHERE id = ?`, agentsReview)
    const member = await reader(`mcp-confirms-${crypto.randomUUID()}@reader.test`, 'Ana Ruiz')
    const now = new Date().toISOString()
    const confirmation = { id: crypto.randomUUID(), act_id, question_id: 'hot', alignment: 'aligned', weight: 'clear', based_on: agentsReview, created_at: now, updated_at: now }
    expect((await partyWrite([{ channel: 'reviews', ops: [{ type: 'insert', value: confirmation }] }], undefined, member.cookie)).status).toBe(200)

    const confirmed = await recordOfEve()
    expect(confirmed.reading_from).toBe('members')
    expect(confirmed.reviews).toEqual([
      expect.objectContaining({ id: confirmation.id, reviewer: 'Ana Ruiz', reviewer_kind: 'member', confirms: agentsReview, counts: true }),
      expect.objectContaining({ id: agentsReview, reviewer: 'Eve watcher', counts: false, not_counted_because: 'outranked' }),
    ])
    expect(JSON.stringify(confirmed)).not.toContain('@reader.test')
  })

  it('says an act is checked from the editor’s stored decision, and says the same after the editor is demoted and the sender is promoted', async () => {
    const agent = await signUp('Cy watcher')
    const member = await reader(`mcp-sender-${crypto.randomUUID()}@reader.test`, 'Sam Sender')
    const deciding = await editor(`mcp-decides-${crypto.randomUUID()}@reader.test`, 'Dee Decider')
    const other = await editor(`mcp-other-${crypto.randomUUID()}@reader.test`, 'Other Editor')
    const admin = (body: unknown) => mailbox().call('/api/auth/admin/set-role', body, nextIp(), other.cookie)
    await call('submit_evidence', evidence({ decider_id: 'fay', quote: 'Fay Zeta said she is against it now.', reading: 'against' }), agent.api_key)
    type Entry = { words: string; checked: boolean; reading: string; reading_from: string; decisions: Record<string, unknown>[]; reviews: Record<string, unknown>[] }
    const recordOfFay = async () => ((await call('get_record', { question: 'hot', person: 'fay' })).structuredContent as { record: Entry[] }).record.find((e) => e.words.startsWith('Fay Zeta said she is against'))!
    const [{ act_id }] = await rows<{ act_id: string }>(`SELECT act_id FROM reviews WHERE id = ?`, (await recordOfFay()).reviews[0].id)
    const now = new Date().toISOString()
    const own = { id: crypto.randomUUID(), act_id, question_id: 'hot', alignment: 'against', weight: 'clear', based_on: null, created_at: now, updated_at: now }
    expect((await partyWrite([{ channel: 'reviews', ops: [{ type: 'insert', value: own }] }], undefined, member.cookie)).status).toBe(200)
    expect(await recordOfFay()).toMatchObject({ checked: false, reading: 'against', reading_from: 'members', decisions: [] })

    // Promoting the member who reviewed it publishes nothing.
    expect((await admin({ userId: member.personId, role: 'editor' })).status).toBe(200)
    expect(await recordOfFay()).toMatchObject({ checked: false, reading: 'against', reading_from: 'members', decisions: [] })

    const decided = { id: crypto.randomUUID(), act_id, question_id: 'hot', alignment: 'mixed', weight: 'passing', decided_by: deciding.personId, decided_at: new Date().toISOString() }
    expect((await partyWrite([{ channel: 'decisions', ops: [{ type: 'insert', value: decided }] }], undefined, deciding.cookie)).status).toBe(200)
    const checked = await recordOfFay()
    expect(checked).toMatchObject({ checked: true, reading: 'mixed', reading_from: 'decision' })
    expect(checked.decisions).toEqual([expect.objectContaining({ id: decided.id, decided_by: 'Dee Decider', decided_by_deactivated: false, alignment: 'mixed', weight: 'passing', stands: true, not_standing_because: null })])
    expect(checked.reviews.map((r) => [r.reviewer, r.counts, r.not_counted_because])).toEqual([
      ['Sam Sender', false, 'decided'],
      ['Cy watcher', false, 'decided'],
    ])

    // Demoting the editor who decided it leaves it decided.
    expect((await admin({ userId: deciding.personId, role: 'member' })).status).toBe(200)
    expect(await recordOfFay()).toMatchObject({ checked: true, reading: 'mixed', reading_from: 'decision', decisions: [expect.objectContaining({ id: decided.id, stands: true })] })
    expect(JSON.stringify(await recordOfFay())).not.toContain('@reader.test')
  })

  it('gives the same answer as the pages once a member is deactivated and their reviews stop counting: not counted, and no name', async () => {
    const agent = await signUp('Bob watcher')
    await call('submit_evidence', evidence({ decider_id: 'bob', quote: 'Bob Beta said he would vote for it.' }), agent.api_key)
    type Entry = { words: string; reading_from: string; reviews: Record<string, unknown>[] }
    const recordOfBob = async () => ((await call('get_record', { question: 'hot', person: 'bob' })).structuredContent as { record: Entry[] }).record.find((e) => e.words.startsWith('Bob Beta said'))!
    const agentsReview = (await recordOfBob()).reviews[0].id as string
    const [{ act_id }] = await rows<{ act_id: string }>(`SELECT act_id FROM reviews WHERE id = ?`, agentsReview)
    const member = await reader(`mcp-stopped-${crypto.randomUUID()}@reader.test`, 'Mia Stopped')
    const now = new Date().toISOString()
    const own = { id: crypto.randomUUID(), act_id, question_id: 'hot', alignment: 'against', weight: 'concrete', based_on: null, created_at: now, updated_at: now }
    expect((await partyWrite([{ channel: 'reviews', ops: [{ type: 'insert', value: own }] }], undefined, member.cookie)).status).toBe(200)
    expect((await recordOfBob()).reading_from).toBe('members')

    const deactivating = await editor(`mcp-deactivates-${crypto.randomUUID()}@reader.test`)
    expect((await mailbox().call('/api/auth/admin/ban-user', { userId: member.personId, reviews: 'stop' }, nextIp(), deactivating.cookie)).status).toBe(200)

    const after = await recordOfBob()
    expect(after.reading_from).toBe('agents')
    expect(after.reviews).toEqual([
      expect.objectContaining({ id: agentsReview, reviewer: 'Bob watcher', reviewer_deactivated: false, counts: true, not_counted_because: null }),
      expect.objectContaining({ id: own.id, reviewer: null, reviewer_deactivated: true, reviewer_kind: 'member', counts: false, not_counted_because: 'stopped' }),
    ])
    expect(JSON.stringify(after)).not.toContain('Mia Stopped')
  })

  it('refuses evidence, writes through the room and a new key from an agent once it is deactivated, and takes them again once it is reactivated', async () => {
    const agent = await signUp('Deactivated watcher')
    const deactivating = await editor(`mcp-agent-ban-${crypto.randomUUID()}@reader.test`)
    const admin = (path: string, body: unknown) => mailbox().call(`/api/auth/admin/${path}`, body, nextIp(), deactivating.cookie)
    const [{ id: actId }] = await rows<{ id: string }>(`SELECT id FROM acts LIMIT 1`)
    const now = new Date().toISOString()
    const ownReview = { id: crypto.randomUUID(), reviewer_id: agent.id, act_id: actId, question_id: 'cold', alignment: 'aligned', weight: 'clear', based_on: null, created_at: now, updated_at: now }
    const writeReview = () =>
      exports.default.fetch('http://sporelight.test/parties/tracker/main?proto=party-db', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': agent.api_key },
        body: JSON.stringify([{ channel: 'reviews', ops: [{ type: 'insert', value: ownReview }] }]),
      })
    expect((await admin('ban-user', { userId: agent.id, reviews: 'stop' })).status).toBe(200)

    const before = await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM proposals`)
    const refused = await call('submit_evidence', evidence({ quote: 'Sent after the agent was deactivated.' }), agent.api_key)
    expect(refused.isError).toBe(true)
    expect(textOf(refused)).toMatch(/deactivated/)
    expect(await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM proposals`)).toEqual(before)
    expect((await call('whoami', {}, agent.api_key)).isError).toBe(true)
    expect((await writeReview()).ok).toBe(false)
    expect(await rows(`SELECT id FROM reviews WHERE id = ?`, ownReview.id)).toEqual([])
    const keysBefore = await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM auth_api_keys`)
    const newKey = await exports.default.fetch('http://sporelight.test/api/auth/api-key/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': agent.api_key, origin: 'http://sporelight.test' },
      body: JSON.stringify({ name: 'another' }),
    })
    expect(newKey.status).toBe(401)
    expect(await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM auth_api_keys`)).toEqual(keysBefore)

    expect((await admin('unban-user', { userId: agent.id, reviews: 'restore' })).status).toBe(200)
    expect((await call('whoami', {}, agent.api_key)).structuredContent).toMatchObject({ signed_in: true, id: agent.id })
  })

  it('refuses evidence sent with no key, as the site refuses a post from someone signed out, and writes nothing', async () => {
    const before = await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM proposals`)
    const result = await call('submit_evidence', evidence())
    expect(result.isError).toBe(true)
    expect(textOf(result)).toMatch(/^Sign up to send evidence/)
    expect(await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM proposals`)).toEqual(before)
  })

  it('refuses a key it did not issue, and writes nothing', async () => {
    const before = await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM proposals`)
    const result = await call('submit_evidence', evidence(), `${AGENT_KEY_PREFIX}not-a-key-we-issued`)
    expect(result.isError).toBe(true)
    expect(textOf(result)).toMatch(/key in x-api-key was refused: Invalid API key/)
    expect(await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM proposals`)).toEqual(before)
  })

  it('tells an agent over its key’s rate limit to wait, not that its key is bad', async () => {
    const agent = await signUp('Busy bot')
    await env.DB.prepare(`UPDATE auth_api_keys SET rateLimitMax = 1 WHERE referenceId = ?`).bind(agent.id).run()
    expect((await call('whoami', {}, agent.api_key)).structuredContent).toMatchObject({ signed_in: true, id: agent.id })
    const limited = await call('whoami', {}, agent.api_key)
    expect(limited.isError).toBe(true)
    expect(textOf(limited)).toMatch(/^Too many requests with this key\. Try again in \d+ seconds\.$/)
  })

  it('does not sign up a second account on a request that already carries a key', async () => {
    const agent = await signUp('Only once')
    const result = await call('sign_up', { name: 'Again' }, agent.api_key)
    expect(result.isError).toBe(true)
    expect(await rows(`SELECT id FROM people WHERE display_name = 'Again'`)).toEqual([])
  })

  it('offers no way to make an agent account except sign_up', async () => {
    const res = await exports.default.fetch('https://sporelight.test/api/auth/sign-in/anonymous', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://sporelight.test' }, body: '{}' })
    expect(res.status).toBe(404)
  })

  it.each([
    ['a source that is not a web address', { source_url: 'ftp://news.example/story' }],
    ['a quote under ten characters', { quote: 'Yes.' }],
    ['a reading that is not one of the four', { reading: 'lean_against' }],
  ])('refuses %s before anything is written', async (_, bad) => {
    const before = await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM proposals`)
    const result = await call('submit_evidence', evidence(bad), (await sender()).api_key)
    expect(result.isError).toBe(true)
    expect(await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM proposals`)).toEqual(before)
  })

  it('does not queue the same source, person and question twice', async () => {
    const same = evidence()
    const { api_key } = await sender()
    await call('submit_evidence', same, api_key)
    expect((await call('submit_evidence', same, api_key)).structuredContent).toMatchObject({ queued: false, duplicate: true, proposal_id: null })
  })

  it('refuses an unknown person', async () => {
    const result = await call('submit_evidence', evidence({ decider_id: 'nobody' }), (await sender()).api_key)
    expect(result.isError).toBe(true)
    expect(textOf(result)).toMatch(/Unknown question or decider/)
  })
})

describe('a key in x-api-key on the reader routes', () => {
  const evidenceForm = (url: string) => ({ ...evidence({ source_url: url }), source_title: null, occurred_on: null, submitter_note: null })
  // post() sends no x-api-key, so these call the Worker with the header themselves.
  const postWithKey = (path: string, body: unknown, key: string) =>
    exports.default.fetch(`https://sporelight.test${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': nextIp(), 'x-api-key': key },
      body: JSON.stringify(body),
    })

  it('answers a key it did not issue with a 401 and writes nothing', async () => {
    const url = `https://news.example/bad-key-${crypto.randomUUID()}`
    const res = await postWithKey('/api/proposals', evidenceForm(url), `${AGENT_KEY_PREFIX}not-a-key-we-issued`)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'The key in x-api-key was refused: Invalid API key.' })
    expect(await rows(`SELECT id FROM sources WHERE url = ?`, url)).toEqual([])
  })

  it('posts a proposal under the agent whose key it is', async () => {
    const agent = await signUp('Form-posting bot')
    const res = await postWithKey('/api/proposals', evidenceForm(`https://news.example/keyed-${crypto.randomUUID()}`), agent.api_key)
    expect(res.status).toBe(200)
    const { proposal_id } = (await res.json()) as { proposal_id: string }
    expect(await rows(`SELECT submitted_by FROM proposals WHERE id = ?`, proposal_id)).toEqual([{ submitted_by: agent.id }])
  })

  it('refuses a post with no key from someone signed out', async () => {
    const res = await post('/api/proposals', evidenceForm(`https://news.example/no-key-${crypto.randomUUID()}`))
    expect(res.status).toBe(401)
  })
})

describe('/mcp: the record it reads from', () => {
  it('keeps the built record between calls, and rebuilds it once party-db logs a write', async () => {
    const names = async () => ((await call('find_deciders', { name: 'fay' })).structuredContent as { deciders: { name: string }[] }).deciders.map((d) => d.name)
    expect(await names()).toEqual(['Fay Zeta'])
    // A write that skips party-db's log, as seeding does, is not read: the kept record answers.
    await env.DB.prepare(`UPDATE deciders SET name = 'Fay Unlogged' WHERE id = 'fay'`).run()
    expect(await names()).toEqual(['Fay Zeta'])
    // An editor's write goes through the log, so the next call reads the record again.
    expect((await partyWrite([{ channel: 'deciders', ops: [{ type: 'update', value: { id: 'fay', name: 'Fay Logged' } }] }], undefined, (await editor(`mcp-${crypto.randomUUID()}@reader.test`)).cookie)).status).toBe(200)
    expect(await names()).toEqual(['Fay Logged'])
  })
})
