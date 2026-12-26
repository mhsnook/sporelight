import { env, exports } from 'cloudflare:workers'
import { getServerByName } from 'partyserver'
import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_DATE_STYLE, EDITORS_ID, type ProposalDraft } from '../../shared/schema.ts'
import { inSmallBatches } from '../../src/lib/small-batches.ts'
import { MAX_REVIEWS_AN_HOUR } from '../../worker/signed-writes.ts'
import type { Tracker } from '../../worker/tracker.ts'
import { PARTY, editor, type Frame, mailbox, mcpClient, nextIp, partySocket, partyWrite, proposal, reader, rows, seed, setZone, until, noOutsidePages } from './helpers.ts'

const body = { id: 'new-body', slug: 'new-body', name: 'New Body', jurisdiction: null, description: null, is_demo: false, sort: 9, next_term_on: null, next_term_label: null }
const rowsOn = (frames: Frame[], channel: string) => frames.filter((f) => f.channel === channel).flatMap((f) => f.ops.map((op) => op.value))
const insertBody = [{ channel: 'bodies', ops: [{ type: 'insert', value: body }] }]

const tracker = () => getServerByName<Env, Tracker>(env.Tracker, 'main')

// What reading an article queues: an item with its passage, which is public,
// and the text around it and the people only named, which are not.
const readDraft = (name: string): ProposalDraft => ({
  source: { url: `https://news.example/read-${name}`, title: null },
  note: null,
  items: [
    {
      question_id: 'hot',
      decider_id: 'bob',
      kind: 'says',
      occurred_on: null,
      quote: `I will vote against it, ${name}.`,
      reading: 'against',
      passage: `Bob Beta said: I will vote against it, ${name}.`,
      context: { before: `Text before the passage, ${name}.`, after: `Text after the passage, ${name}.` },
    },
  ],
  mentions: [{ decider_id: 'eve', words: `Eve Epsilon was absent, ${name}` }],
})

// The tables only a signed-in person's connection is sent.
const SIGNED_IN_ONLY = ['proposal_notes', 'proposal_contexts', 'proposal_mentions']

// Every table a write through the room changes, and who may insert into it.
const EDITOR_WRITES = [
  'bodies', 'deciders', 'seats', 'roles', 'questions', 'question_deciders', 'question_bodies', 'offices', 'office_holders', 'question_offices',
  'question_relations', 'set_positions', 'sources', 'acts', 'reports', 'decisions', 'same_acts', 'proposals', 'proposal_items', ...SIGNED_IN_ONLY,
]

let send: Awaited<ReturnType<typeof reader>>['send']
let member: Awaited<ReturnType<typeof reader>>
let editorOne: Awaited<ReturnType<typeof editor>>

beforeAll(async () => {
  noOutsidePages()
  await seed()
  send = (await reader('proposer@reader.test')).send
  member = await reader('member@reader.test', 'A Member')
  editorOne = await editor('editor@reader.test', 'An Editor')
  // One proposal with a submitter note and one read from an article, so each
  // editor-only table has a row to withhold.
  const res = await send('/api/proposals', proposal({ submitter_note: 'Only signed-in people should read this.' }))
  expect(await res.json()).toMatchObject({ ok: true, duplicate: false })
  expect(await (await tracker()).propose(readDraft('on-file'), 'model')).toMatchObject({ ok: true, queued: 1 })
})

describe('writes through the party endpoint', () => {
  const forged = { id: 'forged', proposal_id: 'forged', proposal_item_id: 'forged', question_id: 'hot', decider_id: 'ann', kind: 'review', body: 'x', before: 'x', after: 'x', words: 'x', created_at: '2026-11-19T00:00:00Z' }

  it.each(EDITOR_WRITES)('refuses an insert to %s from a signed-out reader and from a member', async (channel) => {
    const batches = [{ channel, ops: [{ type: 'insert', value: { ...forged, act_id: 'forged' } }] }]
    expect((await partyWrite(batches)).status).toBe(401)
    expect((await partyWrite(batches, undefined, member.cookie)).status).toBe(403)
  })

  it('refuses a member who sends their session token as a bearer instead of the cookie', async () => {
    const [{ token }] = await rows<{ token: string }>(`SELECT token FROM auth_sessions WHERE "userId" = ?`, member.personId)
    expect((await partyWrite(insertBody, token)).status).toBe(401)
    expect(await rows(`SELECT id FROM bodies WHERE id = 'new-body'`)).toEqual([])
  })

  it('takes an editor write and stores it', async () => {
    const res = await partyWrite(insertBody, undefined, editorOne.cookie)
    expect(res.status).toBe(200)
    expect(await rows(`SELECT id, name FROM bodies WHERE id = 'new-body'`)).toEqual([{ id: 'new-body', name: 'New Body' }])
  })

  it('refuses to delete a body a seat is in, or a seat a role is on, and deletes each once nothing points at it', async () => {
    const write = (channel: string, type: string, value: Record<string, unknown>) => partyWrite([{ channel, ops: [{ type, value }] }], undefined, editorOne.cookie)
    expect((await write('bodies', 'insert', { ...body, id: 'held-body', slug: 'held-body' })).status).toBe(200)
    expect((await write('seats', 'insert', { id: 'held-seat', body_id: 'held-body', chamber: null, region: null, label: 'Ward 1', is_voting: true, next_election_on: null })).status).toBe(200)
    expect((await write('roles', 'insert', { id: 'held-role', seat_id: 'held-seat', decider_id: 'ann', contest: null, affiliation: null, starts_on: null, ends_on: null, certainty: 'certain' })).status).toBe(200)

    expect((await write('bodies', 'delete', { id: 'held-body' })).status).not.toBe(200)
    expect((await write('seats', 'delete', { id: 'held-seat' })).status).not.toBe(200)
    expect(await rows(`SELECT id FROM seats WHERE id = 'held-seat'`)).toEqual([{ id: 'held-seat' }])

    expect((await write('roles', 'delete', { id: 'held-role' })).status).toBe(200)
    expect((await write('seats', 'delete', { id: 'held-seat' })).status).toBe(200)
    expect((await write('bodies', 'delete', { id: 'held-body' })).status).toBe(200)
    expect(await rows(`SELECT id FROM bodies WHERE id = 'held-body'`)).toEqual([])
  })

  const setPosition = { id: 'cold:ann', question_id: 'cold', decider_id: 'ann', alignment: 'lean_aligned', reason: 'Told the caucus she will vote yes.', set_at: '2026-11-19T00:00:00.000Z' }

  it('takes a set position from an editor, lets the editor change it and take it back, and refuses a member each time', async () => {
    const write = (op: string, value: Record<string, unknown>, cookie: string) => partyWrite([{ channel: 'set_positions', ops: [{ type: op, value }] }], undefined, cookie)
    expect((await write('insert', setPosition, editorOne.cookie)).status).toBe(200)
    expect((await write('update', { id: 'cold:ann', alignment: 'against' }, member.cookie)).status).toBe(403)
    expect((await write('update', { id: 'cold:ann', alignment: 'aligned' }, editorOne.cookie)).status).toBe(200)
    expect(await rows(`SELECT alignment, reason FROM set_positions WHERE id = 'cold:ann'`)).toEqual([{ alignment: 'aligned', reason: 'Told the caucus she will vote yes.' }])
    expect((await write('delete', { id: 'cold:ann' }, member.cookie)).status).toBe(403)
    expect((await write('delete', { id: 'cold:ann' }, editorOne.cookie)).status).toBe(200)
    expect(await rows(`SELECT id FROM set_positions WHERE id = 'cold:ann'`)).toEqual([])
  })

  it('takes a link between two questions from an editor', async () => {
    const value = { id: 'cold>hot', question_id: 'cold', related_id: 'hot', kind: 'related', sort: 0 }
    expect((await partyWrite([{ channel: 'question_relations', ops: [{ type: 'insert', value }] }], undefined, editorOne.cookie)).status).toBe(200)
    expect(await rows(`SELECT question_id, related_id, kind FROM question_relations WHERE id = 'cold>hot'`)).toEqual([{ question_id: 'cold', related_id: 'hot', kind: 'related' }])
  })

  it('refuses a comment written through the room by anyone, an editor included, since comments are posted through the Worker', async () => {
    const comment = { id: 'c1', thread_id: 'hot:ann', person_id: member.personId, body: 'y', created_at: '2026-11-19T00:00:00Z' }
    const batches = [{ channel: 'comments', ops: [{ type: 'insert', value: comment }] }]
    expect((await partyWrite(batches)).status).toBe(401)
    for (const cookie of [member.cookie, editorOne.cookie]) expect((await partyWrite(batches, undefined, cookie)).status).toBe(403)
    expect(await rows(`SELECT id FROM comments WHERE id = 'c1'`)).toEqual([])
  })

  it('lets an editor delete a comment, and refuses a member deleting even their own', async () => {
    await member.send('/api/comments', { question_id: 'hot', decider_id: 'ann', body: 'A comment to delete.' })
    const [{ id }] = await rows<{ id: string }>(`SELECT id FROM comments WHERE body = 'A comment to delete.'`)
    const remove = [{ channel: 'comments', ops: [{ type: 'delete', value: { id } }] }]
    expect((await partyWrite(remove)).status).toBe(401)
    expect((await partyWrite(remove, undefined, member.cookie)).status).toBe(403)
    expect(await rows(`SELECT id FROM comments WHERE id = ?`, id)).toHaveLength(1)
    expect((await partyWrite(remove, undefined, editorOne.cookie)).status).toBe(200)
    expect(await rows(`SELECT id FROM comments WHERE id = ?`, id)).toEqual([])
  })

  it('lets no one, an editor included, add or change a person through the room, so nobody makes themselves an editor', async () => {
    const added = [{ channel: 'people', ops: [{ type: 'insert', value: { id: 'made-up', kind: 'person', display_name: 'Nobody', role: 'editor', deactivated_at: null, reviews_stopped_at: null, created_at: '2026-11-20T12:00:00.000Z' } }] }]
    const promoted = [{ channel: 'people', ops: [{ type: 'update', value: { id: member.personId, role: 'editor' } }] }]
    for (const batches of [added, promoted]) {
      expect((await partyWrite(batches)).status).toBe(401)
      expect((await partyWrite(batches, undefined, member.cookie)).status).toBe(403)
      expect((await partyWrite(batches, undefined, editorOne.cookie)).status).toBe(403)
    }
    expect(await rows(`SELECT id FROM people WHERE id = 'made-up'`)).toEqual([])
    expect(await rows(`SELECT role FROM people WHERE id = ?`, member.personId)).toEqual([{ role: 'member' }])
  })
})

describe('a change with more rows than one log statement can bind', () => {
  const people = Array.from({ length: 120 }, (_, i) => ({ id: `crowd-${i}`, slug: `crowd-${i}`, name: `Crowd ${i}`, sort_name: `Crowd ${i}`, other_names: [], external_id: null, url: null }))
  const insertAll = (values: typeof people) => inSmallBatches([{ channel: 'deciders', ops: values.map((value) => ({ type: 'insert', value })) }])
  const crowd = () => rows(`SELECT count(*) AS n FROM deciders WHERE id LIKE 'crowd-%'`)

  it('is refused whole when one row is, and saved whole when none are', async () => {
    const refused = await partyWrite(insertAll([...people, people[0]]), undefined, editorOne.cookie)
    expect(refused.ok).toBe(false)
    expect(await crowd()).toEqual([{ n: 0 }])
    const saved = await partyWrite(insertAll(people), undefined, editorOne.cookie)
    expect(saved.status).toBe(200)
    expect(await crowd()).toEqual([{ n: 120 }])
  })
})

describe('blocs and who speaks for a group in the sync room', () => {
  const insert = (channel: string, value: Record<string, unknown>) => ({ channel, ops: [{ type: 'insert', value }] })
  const bloc = insert('blocs', { id: 'farm', body_id: 'congress', name: 'Farm bloc' })
  const members = { channel: 'bloc_members', ops: ['ann', 'bob'].map((id) => ({ type: 'insert', value: { id: `farm:${id}`, bloc_id: 'farm', decider_id: id } })) }
  const listed = insert('bloc_questions', { id: 'farm:hot', bloc_id: 'farm', question_id: 'hot' })
  const speaker = insert('group_speakers', { id: 'farm:ann', decider_id: 'ann', bloc_id: 'farm', body_id: null, affiliation: null })
  const partySpeaker = insert('group_speakers', { id: 'unity:ann', decider_id: 'ann', bloc_id: null, body_id: 'congress', affiliation: 'Unity' })

  it('takes a bloc, its members, its questions and its speaker from an editor, and refuses them from anyone else', async () => {
    for (const batch of [bloc, members, listed, speaker, partySpeaker]) {
      expect((await partyWrite([batch])).status).toBe(401)
      expect((await partyWrite([batch], undefined, member.cookie)).status).toBe(403)
    }
    expect((await partyWrite([bloc, members, listed, speaker, partySpeaker], undefined, editorOne.cookie)).status).toBe(200)
    expect(await rows(`SELECT decider_id FROM bloc_members WHERE bloc_id = 'farm' ORDER BY decider_id`)).toEqual([{ decider_id: 'ann' }, { decider_id: 'bob' }])
    expect(await rows(`SELECT question_id FROM bloc_questions WHERE bloc_id = 'farm'`)).toEqual([{ question_id: 'hot' }])
    expect(await rows(`SELECT bloc_id, affiliation FROM group_speakers ORDER BY id`)).toEqual([
      { bloc_id: 'farm', affiliation: null },
      { bloc_id: null, affiliation: 'Unity' },
    ])
  })

  it('refuses a speaker for neither a bloc nor a party, or for both', async () => {
    for (const group of [
      { bloc_id: null, body_id: null, affiliation: null },
      { bloc_id: null, body_id: 'congress', affiliation: null },
      { bloc_id: 'farm', body_id: 'congress', affiliation: 'Unity' },
    ]) {
      expect((await partyWrite([insert('group_speakers', { id: 'odd', decider_id: 'bob', ...group })], undefined, editorOne.cookie)).ok).toBe(false)
    }
    expect(await rows(`SELECT id FROM group_speakers WHERE id = 'odd'`)).toEqual([])
  })
})

describe('the colour of a party in the sync room', () => {
  const write = (type: string, value: Record<string, unknown>) => [{ channel: 'party_colors', ops: [{ type, value }] }]
  const unity = { id: 'congress:Unity', body_id: 'congress', affiliation: 'Unity', color: '#123456' }
  const stored = () => rows(`SELECT color FROM party_colors WHERE body_id = 'congress'`)

  it('is written by an editor and nobody else', async () => {
    expect((await partyWrite(write('insert', unity))).status).toBe(401)
    expect((await partyWrite(write('insert', unity), undefined, member.cookie)).status).toBe(403)
    expect(await stored()).toEqual([])
    expect((await partyWrite(write('insert', unity), undefined, editorOne.cookie)).status).toBe(200)
    expect((await partyWrite(write('update', { id: unity.id, color: '#abcdef' }), undefined, member.cookie)).status).toBe(403)
    expect((await partyWrite(write('delete', { id: unity.id }), undefined, member.cookie)).status).toBe(403)
    expect(await stored()).toEqual([{ color: '#123456' }])
  })

  it('refuses text that is not a colour, from an editor too', async () => {
    expect((await partyWrite(write('insert', { ...unity, id: 'odd', affiliation: 'Odd', color: 'url(https://example.org)' }), undefined, editorOne.cookie)).ok).toBe(false)
    expect(await rows(`SELECT id FROM party_colors WHERE id = 'odd'`)).toEqual([])
  })
})

describe('the site’s time zone in the sync room', () => {
  const zoneNow = async () => (await rows<{ time_zone: string }>(`SELECT time_zone FROM site`)).map((r) => r.time_zone)

  it('starts on UTC, and sends the row to a signed-out reader', async () => {
    expect(await zoneNow()).toEqual(['UTC'])
    const reader = await partySocket()
    await until(() => reader.channels().has('site'))
    expect(rowsOn(reader.frames, 'site')).toEqual([{ id: 'site', time_zone: 'UTC', date_style: DEFAULT_DATE_STYLE }])
    reader.close()
  })

  it('refuses a change from a signed-out reader and from a member, and takes an editor’s', async () => {
    expect((await partyWrite(setZone('America/New_York'))).status).toBe(401)
    expect((await partyWrite(setZone('America/New_York'), undefined, member.cookie)).status).toBe(403)
    expect(await zoneNow()).toEqual(['UTC'])
    expect((await partyWrite(setZone('America/New_York'), undefined, editorOne.cookie)).status).toBe(200)
    expect(await zoneNow()).toEqual(['America/New_York'])
    expect((await partyWrite(setZone('UTC'), undefined, editorOne.cookie)).status).toBe(200)
  })

  it('lets no one, an editor included, add a second row or delete the one there is', async () => {
    const added = [{ channel: 'site', ops: [{ type: 'insert', value: { id: 'other', time_zone: 'UTC' } }] }]
    const removed = [{ channel: 'site', ops: [{ type: 'delete', value: { id: 'site' } }] }]
    for (const batches of [added, removed]) {
      expect((await partyWrite(batches, undefined, member.cookie)).status).toBe(403)
      expect((await partyWrite(batches, undefined, editorOne.cookie)).status).toBe(403)
    }
    expect(await rows(`SELECT id FROM site`)).toEqual([{ id: 'site' }])
  })
})

describe('the site’s date style in the sync room', () => {
  const setStyle = (date_style: string) => [{ channel: 'site', ops: [{ type: 'update', value: { id: 'site', date_style } }] }]
  const siteNow = () => rows(`SELECT time_zone, date_style FROM site`)

  it('is changed by an editor alone, and a write that names only the time zone leaves it', async () => {
    expect((await partyWrite(setStyle('day_first'))).status).toBe(401)
    expect((await partyWrite(setStyle('day_first'), undefined, member.cookie)).status).toBe(403)
    expect(await siteNow()).toEqual([{ time_zone: 'UTC', date_style: DEFAULT_DATE_STYLE }])
    expect((await partyWrite(setStyle('month_first'), undefined, editorOne.cookie)).status).toBe(200)
    expect((await partyWrite(setZone('Asia/Kolkata'), undefined, editorOne.cookie)).status).toBe(200)
    expect(await siteNow()).toEqual([{ time_zone: 'Asia/Kolkata', date_style: 'month_first' }])
    for (const batches of [setStyle(DEFAULT_DATE_STYLE), setZone('UTC')]) expect((await partyWrite(batches, undefined, editorOne.cookie)).status).toBe(200)
  })
})

describe('what a socket is sent', () => {
  // Subscribes to each signed-in-only table and waits for every answer. A
  // refused subscribe is answered with an empty reset, so the client's load
  // settles; what matters is that it carries no rows.
  async function askForSignedInOnly(socket: Awaited<ReturnType<typeof partySocket>>) {
    const before = socket.frames.length
    for (const channel of SIGNED_IN_ONLY) socket.send({ subscribe: channel })
    await until(() => SIGNED_IN_ONLY.every((channel) => socket.frames.slice(before).some((f) => f.channel === channel)))
  }
  const PRIVATE = ['Only signed-in people should read this.', 'Text before the passage', 'Text after the passage', 'Eve Epsilon was absent']

  it('sends a signed-out reader the public tables and nothing from the tables only signed-in people read', async () => {
    const reader = await partySocket()
    await until(() => reader.channels().has('bodies') && reader.channels().has('questions'))
    await askForSignedInOnly(reader)
    for (const channel of SIGNED_IN_ONLY) expect(rowsOn(reader.frames, channel)).toEqual([])
    reader.close()
  })

  it('sends a signed-out reader the passage of what came in, on its report, and none of the text around it', async () => {
    const reader = await partySocket()
    await until(() => reader.channels().has('bodies'))
    reader.send({ subscribe: 'proposals' })
    reader.send({ subscribe: 'proposal_items' })
    await until(() => rowsOn(reader.frames, 'proposal_items').length > 0 && rowsOn(reader.frames, 'proposals').length > 0)
    await askForSignedInOnly(reader)
    expect(rowsOn(reader.frames, 'reports').map((r) => r.passage)).toContain('Bob Beta said: I will vote against it, on-file.')
    const sent = JSON.stringify(reader.frames)
    for (const text of PRIVATE) expect(sent).not.toContain(text)
    reader.close()
  })

  it('treats a socket with a session token in the query, or a forged cookie, as signed out', async () => {
    const [{ token }] = await rows<{ token: string }>(`SELECT token FROM auth_sessions WHERE "userId" = ?`, member.personId)
    for (const socket of [await partySocket(token), await partySocket(undefined, 'better-auth.session_token=not-a-real-session')]) {
      await until(() => socket.channels().has('bodies'))
      await askForSignedInOnly(socket)
      for (const channel of SIGNED_IN_ONLY) expect(rowsOn(socket.frames, channel)).toEqual([])
      socket.close()
    }
  })

  it.each([
    ['a member', () => member.cookie],
    ['an editor', () => editorOne.cookie],
  ])('sends %s the proposal notes, contexts and mentions on connect', async (_, cookie) => {
    const socket = await partySocket(undefined, cookie())
    await until(() => SIGNED_IN_ONLY.every((channel) => socket.channels().has(channel)))
    expect(rowsOn(socket.frames, 'proposal_notes').map((n) => n.body)).toContain('Only signed-in people should read this.')
    expect(rowsOn(socket.frames, 'proposal_contexts').map((c) => [c.before, c.after])).toContainEqual(['Text before the passage, on-file.', 'Text after the passage, on-file.'])
    expect(rowsOn(socket.frames, 'proposal_mentions').map((m) => [m.decider_id, m.words])).toContainEqual(['eve', 'Eve Epsilon was absent, on-file'])
    socket.close()
  })

  it('sends everyone the positions editors set and the links between questions', async () => {
    const setPosition = { id: 'hot:eve', question_id: 'hot', decider_id: 'eve', alignment: 'against', reason: 'Said so at the town hall.', set_at: '2026-11-19T00:00:00.000Z' }
    const relation = { id: 'hot>closing', question_id: 'hot', related_id: 'closing', kind: 'related', sort: 0 }
    const before = await partySocket()
    await until(() => before.channels().has('bodies'))
    const seen = before.frames.length
    expect((await partyWrite([{ channel: 'set_positions', ops: [{ type: 'insert', value: setPosition }] }, { channel: 'question_relations', ops: [{ type: 'insert', value: relation }] }], undefined, editorOne.cookie)).status).toBe(200)

    // A reader already connected is told of both as they are written.
    await until(() => rowsOn(before.frames.slice(seen), 'set_positions').length > 0 && rowsOn(before.frames.slice(seen), 'question_relations').length > 0)
    expect(rowsOn(before.frames.slice(seen), 'set_positions')).toEqual([expect.objectContaining(setPosition)])
    expect(rowsOn(before.frames.slice(seen), 'question_relations')).toEqual([relation])
    before.close()

    // One who connects afterwards is sent both without asking.
    const after = await partySocket()
    await until(() => after.channels().has('set_positions') && after.channels().has('question_relations'))
    expect(rowsOn(after.frames, 'set_positions')).toContainEqual(expect.objectContaining(setPosition))
    expect(rowsOn(after.frames, 'question_relations')).toContainEqual(relation)
    after.close()
  })

  it('broadcasts a new proposal note to a member and an editor and not to a signed-out reader', async () => {
    const reader = await partySocket()
    const sockets = [await partySocket(undefined, member.cookie), await partySocket(undefined, editorOne.cookie)]
    await until(() => reader.channels().has('bodies') && sockets.every((s) => s.channels().has('proposal_notes')))
    const seen = { reader: reader.frames.length, others: sockets.map((s) => s.frames.length) }

    const res = await send('/api/proposals', proposal({ source_url: 'https://news.example/live', submitter_note: 'A second private note.' }))
    expect(await res.json()).toMatchObject({ ok: true, duplicate: false })

    // A later write is sent after everything the proposal committed, so once the
    // reader has it, any note that was going to reach the reader already has.
    const marker = { ...body, id: 'after-live', slug: 'after-live' }
    expect((await partyWrite([{ channel: 'bodies', ops: [{ type: 'insert', value: marker }] }], undefined, editorOne.cookie)).status).toBe(200)
    await until(() => rowsOn(reader.frames.slice(seen.reader), 'bodies').some((b) => b.id === 'after-live'))

    expect(rowsOn(reader.frames.slice(seen.reader), 'sources').map((src) => src.url)).toContain('https://news.example/live')
    expect(rowsOn(reader.frames, 'proposal_notes')).toEqual([])
    for (const [i, socket] of sockets.entries()) {
      await until(() => socket.frames.slice(seen.others[i]).some((f) => f.channel === 'proposal_notes'))
      expect(rowsOn(socket.frames.slice(seen.others[i]), 'proposal_notes').map((n) => n.body)).toEqual(['A second private note.'])
      socket.close()
    }
    reader.close()
  })

  it('broadcasts the text around a new passage and the people only named to a member and not to a signed-out reader', async () => {
    const reader = await partySocket()
    const signedIn = await partySocket(undefined, member.cookie)
    await until(() => reader.channels().has('bodies') && SIGNED_IN_ONLY.every((channel) => signedIn.channels().has(channel)))
    // The reader has the proposal tables open, as the feed's waiting mode does.
    reader.send({ subscribe: 'proposals' })
    reader.send({ subscribe: 'proposal_items' })
    await until(() => reader.channels().has('proposals') && reader.channels().has('proposal_items'))
    const seen = { reader: reader.frames.length, signedIn: signedIn.frames.length }

    expect(await (await tracker()).propose(readDraft('live'), 'model')).toMatchObject({ ok: true, queued: 1 })

    const marker = { ...body, id: 'after-read', slug: 'after-read' }
    expect((await partyWrite([{ channel: 'bodies', ops: [{ type: 'insert', value: marker }] }], undefined, editorOne.cookie)).status).toBe(200)
    await until(() => rowsOn(reader.frames.slice(seen.reader), 'bodies').some((b) => b.id === 'after-read'))

    // The reader is sent the item, and the report with its passage, and nothing else of what was read.
    expect(rowsOn(reader.frames.slice(seen.reader), 'proposal_items')).toHaveLength(1)
    expect(rowsOn(reader.frames.slice(seen.reader), 'reports').map((r) => r.passage)).toEqual(['Bob Beta said: I will vote against it, live.'])
    const sent = JSON.stringify(reader.frames)
    for (const text of PRIVATE) expect(sent).not.toContain(text)
    for (const channel of SIGNED_IN_ONLY) expect(rowsOn(reader.frames, channel)).toEqual([])

    await until(() => ['proposal_contexts', 'proposal_mentions'].every((channel) => signedIn.frames.slice(seen.signedIn).some((f) => f.channel === channel)))
    expect(rowsOn(signedIn.frames.slice(seen.signedIn), 'proposal_contexts').map((c) => [c.before, c.after])).toEqual([['Text before the passage, live.', 'Text after the passage, live.']])
    expect(rowsOn(signedIn.frames.slice(seen.signedIn), 'proposal_mentions').map((m) => [m.decider_id, m.words])).toEqual([['eve', 'Eve Epsilon was absent, live']])
    reader.close()
    signedIn.close()
  })
})

describe('reviews in the sync room', () => {
  const review = (id: string, reviewer_id: string, alignment = 'aligned') => ({
    id,
    reviewer_id,
    act_id: 'act-reviewed',
    question_id: 'hot',
    alignment,
    weight: 'clear',
    based_on: null,
    created_at: '2026-11-24T00:00:00.000Z',
    updated_at: '2026-11-24T00:00:00.000Z',
  })
  const write = (type: string, value: Record<string, unknown>, cookie?: string) => partyWrite([{ channel: 'reviews', ops: [{ type, value }] }], undefined, cookie)

  beforeAll(async () => {
    await env.DB.prepare(`INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('act-reviewed', 'ann', 'says', '2026-11-20', 'I am for it.', '2026-11-20T00:00:00Z')`).run()
  })

  it('refuses a review from a signed-out reader', async () => {
    expect((await write('insert', review('signed-out', EDITORS_ID))).status).toBe(401)
    expect(await rows(`SELECT id FROM reviews WHERE act_id = 'act-reviewed'`)).toEqual([])
  })

  it('takes a member review under their own id, and fills their id in when it is left out', async () => {
    expect((await write('insert', review('by-member', member.personId), member.cookie)).status).toBe(200)
    const { reviewer_id: _, ...unsigned } = review('by-editor', '')
    expect((await write('insert', unsigned, editorOne.cookie)).status).toBe(200)
    expect(await rows(`SELECT id, reviewer_id FROM reviews WHERE act_id = 'act-reviewed' ORDER BY id`)).toEqual([
      { id: 'by-editor', reviewer_id: editorOne.personId },
      { id: 'by-member', reviewer_id: member.personId },
    ])
  })

  it('refuses a review written under someone else, a member or an editor writing it', async () => {
    expect((await write('insert', { ...review('as-editor', editorOne.personId), question_id: 'cold' }, member.cookie)).status).toBe(403)
    expect((await write('insert', { ...review('as-member', member.personId), question_id: 'cold' }, editorOne.cookie)).status).toBe(403)
    expect((await write('insert', { ...review('as-editors', EDITORS_ID), question_id: 'cold' }, editorOne.cookie)).status).toBe(403)
    expect(await rows(`SELECT id FROM reviews WHERE question_id = 'cold'`)).toEqual([])
  })

  it("lets its author change a review, and refuses anyone else, an editor included, changing or deleting it", async () => {
    const change = { id: 'by-member', alignment: 'mixed', updated_at: '2026-11-24T01:00:00.000Z' }
    expect((await write('update', change, member.cookie)).status).toBe(200)
    expect((await write('update', { ...change, alignment: 'against' }, editorOne.cookie)).status).toBe(403)
    expect((await write('update', { ...change, reviewer_id: editorOne.personId }, editorOne.cookie)).status).toBe(403)
    expect((await write('delete', { id: 'by-member' }, editorOne.cookie)).status).toBe(403)
    expect(await rows(`SELECT reviewer_id, alignment FROM reviews WHERE id = 'by-member'`)).toEqual([{ reviewer_id: member.personId, alignment: 'mixed' }])
  })

  it('dates a review by the Worker’s clock when it is first stored, and keeps that time, its act and its question whatever a later write sends', async () => {
    const createdAt = async () => (await rows<{ created_at: string }>(`SELECT created_at FROM reviews WHERE id = 'dated'`))[0].created_at
    const before = Date.now()
    expect((await write('insert', { ...review('dated', member.personId), question_id: 'closing' }, member.cookie)).status).toBe(200)
    const stored = await createdAt()
    expect(Date.parse(stored)).toBeGreaterThanOrEqual(before)
    expect((await write('update', { id: 'dated', alignment: 'mixed', created_at: '2026-11-24T00:00:00.000Z' }, member.cookie)).status).toBe(200)
    expect(await createdAt()).toBe(stored)
    expect((await write('update', { id: 'dated', alignment: 'against', act_id: 'act-elsewhere', question_id: 'cold' }, member.cookie)).status).toBe(200)
    expect(await rows(`SELECT act_id, question_id, alignment, created_at FROM reviews WHERE id = 'dated'`)).toEqual([{ act_id: 'act-reviewed', question_id: 'closing', alignment: 'against', created_at: stored }])
    expect((await write('delete', { id: 'dated' }, member.cookie)).status).toBe(200)
  })

  it('refuses a second review by one reviewer of one act on one question', async () => {
    expect((await write('insert', review('by-member-again', member.personId, 'against'), member.cookie)).ok).toBe(false)
    expect(await rows(`SELECT id FROM reviews WHERE reviewer_id = ? AND act_id = 'act-reviewed'`, member.personId)).toEqual([{ id: 'by-member' }])
  })

  it('lets its author delete a review', async () => {
    expect((await write('insert', { ...review('to-delete', member.personId), question_id: 'closing' }, member.cookie)).status).toBe(200)
    expect((await write('delete', { id: 'to-delete' }, member.cookie)).status).toBe(200)
    expect(await rows(`SELECT id FROM reviews WHERE id = 'to-delete'`)).toEqual([])
  })

  it("takes a member's review confirming someone else's, and lets the first one's author delete theirs, leaving the copy", async () => {
    await env.DB.prepare(`INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('act-confirmed', 'ann', 'says', '2026-11-21', 'I back it.', '2026-11-21T00:00:00Z')`).run()
    const on = { act_id: 'act-confirmed' }
    expect((await write('insert', { ...review('first-word', editorOne.personId), ...on }, editorOne.cookie)).status).toBe(200)
    expect((await write('insert', { ...review('confirmed', member.personId), ...on, based_on: 'first-word' }, member.cookie)).status).toBe(200)
    expect((await write('delete', { id: 'first-word' }, editorOne.cookie)).status).toBe(200)
    expect(await rows(`SELECT id, reviewer_id, alignment, based_on FROM reviews WHERE act_id = 'act-confirmed'`)).toEqual([{ id: 'confirmed', reviewer_id: member.personId, alignment: 'aligned', based_on: null }])
  })

  it('refuses a first review where a report would be refused, whoever writes it, and takes a change to one on file', async () => {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO questions (id, slug, body_id, kind, title, short_title, is_hot, status) VALUES ('shelved', 'shelved', 'congress', 'position', 'the shelved plan', 'Shelved Topic', 0, 'open')`),
      env.DB.prepare(`INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('act-unseated', 'dan', 'says', '2026-11-20', 'I am for it.', '2026-11-20T00:00:00Z')`),
    ])
    expect((await write('insert', { ...review('before-shelving', member.personId), question_id: 'shelved' }, member.cookie)).status).toBe(200)
    expect((await partyWrite([{ channel: 'questions', ops: [{ type: 'update', value: { id: 'shelved', archived_at: '2026-11-24T00:00:00.000Z' } }] }], undefined, editorOne.cookie)).status).toBe(200)

    for (const { personId, cookie } of [member, editorOne]) {
      const onArchived = await write('insert', { ...review(`shelved-${personId}`, personId), act_id: 'act-confirmed', question_id: 'shelved' }, cookie)
      expect([onArchived.status, ((await onArchived.json()) as { error: string }).error]).toEqual([400, '"Shelved Topic" is archived, so nothing more is added to its record.'])
      const onUnseated = await write('insert', { ...review(`unseated-${personId}`, personId), act_id: 'act-unseated' }, cookie)
      expect([onUnseated.status, ((await onUnseated.json()) as { error: string }).error]).toEqual([400, '"Hot Topic" is not put to Dan Delta.'])
      expect((await write('insert', { ...review(`no-act-${personId}`, personId), act_id: 'no-such-act' }, cookie)).status).toBe(400)
    }
    expect(await rows(`SELECT id FROM reviews WHERE act_id = 'act-unseated' OR (question_id = 'shelved' AND id <> 'before-shelving')`)).toEqual([])

    expect((await write('update', { id: 'before-shelving', alignment: 'against' }, member.cookie)).status).toBe(200)
    expect((await write('delete', { id: 'before-shelving' }, member.cookie)).status).toBe(200)
  })

  it('refuses the whole write when one review in it is refused', async () => {
    const values = [{ ...review('would-do', member.personId), act_id: 'act-reviewed', question_id: 'cold' }, { ...review('would-not', member.personId), act_id: 'act-unseated' }]
    expect((await partyWrite([{ channel: 'reviews', ops: values.map((value) => ({ type: 'insert', value })) }], undefined, member.cookie)).status).toBe(400)
    expect(await rows(`SELECT id FROM reviews WHERE id IN ('would-do', 'would-not')`)).toEqual([])
  })

  it('takes no more than so many new reviews an hour from one person, and goes on taking changes and other people’s', async () => {
    const quick = await reader('quick@reader.test', 'Quick Reader')
    const acts = Array.from({ length: MAX_REVIEWS_AN_HOUR + 1 }, (_, i) => `quick-${i}`)
    const now = new Date().toISOString()
    for (let i = 0; i < acts.length; i += 50) {
      const some = acts.slice(i, i + 50)
      await env.DB.batch([
        ...some.map((id) => env.DB.prepare(`INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES (?, 'ann', 'says', '2026-11-20', 'Words.', '2026-11-20T00:00:00Z')`).bind(id)),
        ...some.filter((id) => id !== acts.at(-1)).map((id) => env.DB.prepare(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, alignment, weight, created_at, updated_at) VALUES (?1, ?2, ?1, 'hot', 'aligned', 'clear', ?3, ?3)`).bind(id, quick.personId, now)),
      ])
    }
    const last = { ...review('one-too-many', quick.personId), act_id: acts.at(-1) }
    const refused = await write('insert', last, quick.cookie)
    expect([refused.status, ((await refused.json()) as { error: string }).error]).toEqual([429, `One person can add ${MAX_REVIEWS_AN_HOUR} reviews in an hour. Try again later.`])
    expect((await write('update', { id: 'quick-0', alignment: 'mixed' }, quick.cookie)).status).toBe(200)
    expect((await write('insert', { ...last, id: 'someone-else', reviewer_id: member.personId }, member.cookie)).status).toBe(200)

    await env.DB.prepare(`UPDATE reviews SET created_at = ? WHERE id = 'quick-1'`).bind(new Date(Date.now() - 61 * 60 * 1000).toISOString()).run()
    expect((await write('insert', last, quick.cookie)).status).toBe(200)
  })

  it('sends every review to a signed-out reader', async () => {
    const socket = await partySocket()
    await until(() => rowsOn(socket.frames, 'reviews').some((r) => r.id === 'by-member'))
    expect(rowsOn(socket.frames, 'reviews').find((r) => r.id === 'by-member')).toMatchObject({ reviewer_id: member.personId, alignment: 'mixed' })
    socket.close()
  })
})

describe('decisions in the sync room', () => {
  const decision = (id: string, decided_by: string, over: Record<string, unknown> = {}) => ({ id, act_id: 'act-decided', question_id: 'hot', alignment: 'aligned', weight: 'clear', decided_by, decided_at: '2026-11-24T00:00:00.000Z', ...over })
  const batch = (type: string, value: Record<string, unknown>) => [{ channel: 'decisions', ops: [{ type, value }] }]
  const write = (type: string, value: Record<string, unknown>, cookie?: string) => partyWrite(batch(type, value), undefined, cookie)
  const onFile = () => rows(`SELECT id, alignment, decided_by FROM decisions WHERE act_id = 'act-decided' ORDER BY decided_at, id`)
  const admin = (path: string, body: unknown) => mailbox().call(`/api/auth/admin/${path}`, body, nextIp(), editorOne.cookie)

  beforeAll(async () => {
    await env.DB.prepare(`INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('act-decided', 'ann', 'says', '2026-11-20', 'I am for it.', '2026-11-20T00:00:00Z')`).run()
  })

  it('refuses a decision from a signed-out reader, from a member, and from an agent with its key', async () => {
    expect((await write('insert', decision('signed-out', EDITORS_ID))).status).toBe(401)
    expect((await write('insert', decision('by-member', member.personId), member.cookie)).status).toBe(403)
    const agent = (await (await mcpClient()).callTool({ name: 'sign_up', arguments: { name: 'Deciding agent' } })).structuredContent as { id: string; api_key: string }
    const asAgent = await exports.default.fetch(PARTY, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': agent.api_key }, body: JSON.stringify(batch('insert', decision('by-agent', agent.id))) })
    expect(asAgent.status).toBe(401)
    expect(await onFile()).toEqual([])
  })

  it('refuses a member who names an editor as the one deciding', async () => {
    expect((await write('insert', decision('as-editor', editorOne.personId), member.cookie)).status).toBe(403)
    expect(await onFile()).toEqual([])
  })

  it('takes a decision from an editor, and a later one on the same act and question beside it', async () => {
    expect((await write('insert', decision('first', editorOne.personId), editorOne.cookie)).status).toBe(200)
    expect((await write('insert', decision('second', editorOne.personId, { alignment: null, weight: null, decided_at: '2026-11-25T00:00:00.000Z' }), editorOne.cookie)).status).toBe(200)
    expect(await onFile()).toEqual([
      { id: 'first', alignment: 'aligned', decided_by: editorOne.personId },
      { id: 'second', alignment: null, decided_by: editorOne.personId },
    ])
  })

  it('refuses anyone changing or removing a decision, the editor who made it included', async () => {
    for (const cookie of [undefined, member.cookie, editorOne.cookie]) {
      expect((await write('update', { id: 'first', alignment: 'against' }, cookie)).ok).toBe(false)
      expect((await write('delete', { id: 'first' }, cookie)).ok).toBe(false)
    }
    expect((await write('update', { id: 'first', alignment: 'against' }, editorOne.cookie)).status).toBe(403)
    expect((await write('delete', { id: 'first' }, editorOne.cookie)).status).toBe(403)
    expect(await rows(`SELECT alignment FROM decisions WHERE id = 'first'`)).toEqual([{ alignment: 'aligned' }])
  })

  it('refuses a decision with a direction and no weight, and one on an act that is not on file', async () => {
    expect((await write('insert', decision('half', editorOne.personId, { weight: null }), editorOne.cookie)).ok).toBe(false)
    expect((await write('insert', decision('no-act', editorOne.personId, { act_id: 'not-on-file' }), editorOne.cookie)).ok).toBe(false)
    expect(await rows(`SELECT id FROM decisions WHERE id IN ('half', 'no-act')`)).toEqual([])
  })

  it('records the editor whose session it is as the one deciding, whoever the write names, or nobody', async () => {
    expect((await write('insert', decision('named-another', member.personId, { question_id: 'cold' }), editorOne.cookie)).status).toBe(200)
    expect((await write('insert', decision('named-nobody', '', { question_id: 'cold', decided_by: undefined }), editorOne.cookie)).status).toBe(200)
    expect(await rows(`SELECT id, decided_by FROM decisions WHERE question_id = 'cold' ORDER BY decided_at`)).toEqual([
      { id: 'named-another', decided_by: editorOne.personId },
      { id: 'named-nobody', decided_by: editorOne.personId },
    ])
  })

  it.each([
    ['far ahead', '9999-12-31T23:59:59.999Z'],
    ['long ago', '2001-01-01T00:00:00.000Z'],
    ['not a time', 'zzz'],
    ['missing', undefined],
  ])('dates a decision by the Worker’s clock when the time sent is %s, and tells the browser that time', async (name, decided_at) => {
    const before = Date.now()
    const res = await write('insert', decision(`dated ${name}`, editorOne.personId, { decided_at }), editorOne.cookie)
    expect(res.status).toBe(200)
    const [{ decided_at: stored }] = await rows<{ decided_at: string }>(`SELECT decided_at FROM decisions WHERE id = ?`, `dated ${name}`)
    expect(new Date(stored).toISOString()).toBe(stored)
    expect(Date.parse(stored)).toBeGreaterThanOrEqual(before)
    // Each decision on the pair is a millisecond after the last at the earliest, so it can run a few ahead.
    expect(Date.parse(stored)).toBeLessThan(Date.now() + 1000)
    const { changed } = await res.json<{ changed: Frame[] }>()
    expect(rowsOn(changed, 'decisions')).toMatchObject([{ decided_by: editorOne.personId, decided_at: stored }])
  })

  it('dates a decision one millisecond after the latest on its act and question when that is ahead, and each of several in one write after the one before', async () => {
    await env.DB.prepare(`INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('act-ahead', 'ann', 'says', '2026-11-20', 'Ahead.', '2026-11-20T00:00:00Z')`).run()
    await env.DB.prepare(`INSERT INTO decisions (id, act_id, question_id, alignment, weight, decided_by, decided_at) VALUES ('ahead', 'act-ahead', 'hot', 'mixed', 'clear', ?, '2090-01-01T00:00:00.000Z')`).bind(editorOne.personId).run()
    const on = (id: string, question_id: string) => ({ type: 'insert', value: decision(id, editorOne.personId, { act_id: 'act-ahead', question_id }) })
    const batches = [
      { channel: 'decisions', ops: [on('z-next', 'hot'), on('elsewhere', 'cold')] },
      { channel: 'decisions', ops: [on('a-after', 'hot')] },
    ]
    expect((await partyWrite(batches, undefined, editorOne.cookie)).status).toBe(200)
    expect(await rows(`SELECT id, decided_at FROM decisions WHERE act_id = 'act-ahead' AND question_id = 'hot' ORDER BY decided_at`)).toEqual([
      { id: 'ahead', decided_at: '2090-01-01T00:00:00.000Z' },
      { id: 'z-next', decided_at: '2090-01-01T00:00:00.001Z' },
      { id: 'a-after', decided_at: '2090-01-01T00:00:00.002Z' },
    ])
    const [{ decided_at }] = await rows<{ decided_at: string }>(`SELECT decided_at FROM decisions WHERE id = 'elsewhere'`)
    expect(Date.parse(decided_at)).toBeLessThan(Date.now() + 1000)
  })

  it('refuses a decision from someone who was an editor and is a member again, and keeps the ones they made', async () => {
    const former = await editor('former-editor@reader.test', 'Former Editor')
    expect((await write('insert', decision('while-editor', former.personId, { question_id: 'closing' }), former.cookie)).status).toBe(200)
    expect((await admin('set-role', { userId: former.personId, role: 'member' })).status).toBe(200)
    expect((await write('insert', decision('after-demotion', former.personId, { question_id: 'closing', decided_at: '2026-11-26T00:00:00.000Z' }), former.cookie)).status).toBe(403)
    expect(await rows(`SELECT id FROM decisions WHERE decided_by = ?`, former.personId)).toEqual([{ id: 'while-editor' }])
  })

  it('refuses a decision from a member whose public copy of their role was changed to editor', async () => {
    await env.DB.prepare(`UPDATE people SET role = 'editor' WHERE id = ?`).bind(member.personId).run()
    expect((await write('insert', decision('by-copied-role', member.personId, { question_id: 'closing' }), member.cookie)).status).toBe(403)
    await env.DB.prepare(`UPDATE people SET role = 'member' WHERE id = ?`).bind(member.personId).run()
    expect(await rows(`SELECT id FROM decisions WHERE id = 'by-copied-role'`)).toEqual([])
  })

  it('sends every decision to a signed-out reader', async () => {
    const socket = await partySocket()
    await until(() => rowsOn(socket.frames, 'decisions').some((d) => d.id === 'second'))
    expect(rowsOn(socket.frames, 'decisions').find((d) => d.id === 'first')).toMatchObject({ decided_by: editorOne.personId, alignment: 'aligned' })
    socket.close()
  })
})

describe('acts marked as the same in the sync room', () => {
  const mark = () => ({ act_id: 'act-again', same_as_id: 'act-first', marked_by: editorOne.personId, marked_at: '2026-11-25T00:00:00.000Z' })
  const insert = () => [{ channel: 'same_acts', ops: [{ type: 'insert', value: mark() }] }]

  beforeAll(async () => {
    await env.DB.batch(
      [
        `INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('act-first', 'ann', 'says', '2026-11-20', 'First.', '2026-11-20T00:00:00Z')`,
        `INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('act-again', 'ann', 'says', '2026-11-20', 'Again.', '2026-11-21T00:00:00Z')`,
      ].map((sql) => env.DB.prepare(sql)),
    )
  })

  it('refuses a mark from a signed-out reader and from a member', async () => {
    expect((await partyWrite(insert())).status).toBe(401)
    expect((await partyWrite(insert(), undefined, member.cookie)).status).toBe(403)
    expect(await rows(`SELECT act_id FROM same_acts`)).toEqual([])
  })

  it('records the editor whose session it is as the one marking, and the time of the write, on a new mark and on a changed one', async () => {
    const editorTwo = await editor('second-marker@reader.test', 'Second Marker')
    const before = new Date().toISOString()
    const markedBy = () => rows(`SELECT marked_by FROM same_acts WHERE act_id = 'act-again'`)
    const write = (type: string, value: Record<string, unknown>) => partyWrite([{ channel: 'same_acts', ops: [{ type, value }] }], undefined, editorTwo.cookie)
    expect((await write('insert', mark())).status).toBe(200)
    expect(await markedBy()).toEqual([{ marked_by: editorTwo.personId }])
    const markedAt = async () => (await rows<{ marked_at: string }>(`SELECT marked_at FROM same_acts WHERE act_id = 'act-again'`))[0].marked_at
    const first = await markedAt()
    expect(first >= before && first <= new Date().toISOString()).toBe(true)
    expect((await partyWrite([{ channel: 'same_acts', ops: [{ type: 'update', value: { act_id: 'act-again', same_as_id: 'act-first' } }] }], undefined, editorOne.cookie)).status).toBe(200)
    expect(await markedBy()).toEqual([{ marked_by: editorOne.personId }])
    expect((await markedAt()) > first).toBe(true)
    expect((await write('delete', { act_id: 'act-again' })).status).toBe(200)
  })

  it('takes a mark from an editor, sends it to a signed-out reader, and lets the editor take it away', async () => {
    expect((await partyWrite(insert(), undefined, editorOne.cookie)).status).toBe(200)
    const socket = await partySocket()
    await until(() => rowsOn(socket.frames, 'same_acts').some((r) => r.act_id === 'act-again'))
    socket.close()
    expect((await partyWrite([{ channel: 'same_acts', ops: [{ type: 'delete', value: { act_id: 'act-again' } }] }], undefined, editorOne.cookie)).status).toBe(200)
    expect(await rows(`SELECT act_id FROM same_acts`)).toEqual([])
    expect(await rows(`SELECT id FROM acts WHERE id IN ('act-first', 'act-again') ORDER BY id`)).toEqual([{ id: 'act-again' }, { id: 'act-first' }])
  })
})

describe('who reviewed a proposal, in the sync room', () => {
  it('records the editor whose session it is once a proposal is reviewed, and takes no other write’s word for it', async () => {
    const [{ id }] = await rows<{ id: string }>(`SELECT id FROM proposals WHERE status = 'pending' LIMIT 1`)
    const reviewer = () => rows(`SELECT status, reviewed_by FROM proposals WHERE id = ?`, id)
    const update = (value: Record<string, unknown>) => partyWrite([{ channel: 'proposals', ops: [{ type: 'update', value: { id, ...value } }] }], undefined, editorOne.cookie)
    expect((await update({ unread: null, reviewed_by: member.personId })).status).toBe(200)
    expect(await reviewer()).toEqual([{ status: 'pending', reviewed_by: null }])
    expect((await update({ status: 'reviewed', reviewed_by: member.personId })).status).toBe(200)
    expect(await reviewer()).toEqual([{ status: 'reviewed', reviewed_by: editorOne.personId }])
    for (const reviewed_by of [null, member.personId]) expect((await update({ reviewed_by })).status).toBe(200)
    expect(await reviewer()).toEqual([{ status: 'reviewed', reviewed_by: editorOne.personId }])
  })
})

describe('what a member can write from a review card', () => {
  it('takes their review and refuses every write that settles or edits the card, which stays waiting', async () => {
    await send('/api/proposals', proposal({ quote: 'I will be voting for it.', source_url: 'https://news.example/for-members' }))
    const [sent] = await rows<{ proposal_id: string; item_id: string; act_id: string; report_id: string; source_id: string }>(
      `SELECT i.proposal_id, i.id AS item_id, i.act_id, r.id AS report_id, r.source_id FROM proposal_items i JOIN acts a ON a.id = i.act_id JOIN reports r ON r.act_id = a.id WHERE a.body = 'I will be voting for it.'`,
    )
    const at = '2026-11-24T00:00:00.000Z'
    const write = (channel: string, type: string, value: Record<string, unknown>) => partyWrite([{ channel, ops: [{ type, value }] }], undefined, member.cookie)
    const settling: [string, string, Record<string, unknown>][] = [
      ['decisions', 'insert', { id: 'members-decision', act_id: sent.act_id, question_id: 'hot', alignment: 'aligned', weight: 'clear', decided_by: member.personId, decided_at: at }],
      ['proposals', 'update', { id: sent.proposal_id, status: 'reviewed', reviewed_at: at, reviewed_by: member.personId }],
      ['same_acts', 'insert', { act_id: sent.act_id, same_as_id: 'act-reviewed', marked_by: member.personId, marked_at: at }],
      ['acts', 'update', { id: sent.act_id, body: 'Other words.' }],
      ['reports', 'update', { id: sent.report_id, passage: 'Another passage.' }],
      ['sources', 'update', { id: sent.source_id, published_on: '2026-11-01', published_on_from: 'editor' }],
      ['proposal_items', 'insert', { id: 'members-item', proposal_id: sent.proposal_id, sort: 9, decider_id: 'ann', question_id: 'cold', act_id: null, excerpt: null }],
      ['proposal_notes', 'insert', { id: 'members-note', proposal_id: sent.proposal_id, proposal_item_id: null, kind: 'review', body: 'A note.', created_at: at }],
      ['set_positions', 'insert', { id: 'hot:ann', question_id: 'hot', decider_id: 'ann', alignment: 'aligned', reason: 'Because.', set_at: at }],
    ]
    for (const [channel, type, value] of settling) expect([channel, (await write(channel, type, value)).status]).toEqual([channel, 403])

    const given = { id: 'members-reading', reviewer_id: member.personId, act_id: sent.act_id, question_id: 'hot', alignment: 'mixed', weight: 'clear', based_on: null, created_at: at, updated_at: at }
    // With their review in the same write as something refused, neither is kept.
    expect((await partyWrite([{ channel: 'reviews', ops: [{ type: 'insert', value: given }] }, { channel: 'proposals', ops: [{ type: 'update', value: settling[1][2] }] }], undefined, member.cookie)).status).toBe(403)
    expect(await rows(`SELECT id FROM reviews WHERE id = 'members-reading'`)).toEqual([])
    expect((await write('reviews', 'insert', given)).status).toBe(200)
    expect(await rows(`SELECT status, reviewed_by FROM proposals WHERE id = ?`, sent.proposal_id)).toEqual([{ status: 'pending', reviewed_by: null }])
    expect(await rows(`SELECT id FROM decisions WHERE act_id = ?`, sent.act_id)).toEqual([])
  })
})
