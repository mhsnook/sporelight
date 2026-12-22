// Adds the people in a roster file, and their roles on seats the seed made, to a
// running local instance. It writes through the sync room as a signed-in
// editor, the way the editor screens do, so the rows get random ids and reach
// open browsers. The roster file is kept outside the repo.
//
//   node scripts/load-roster.ts <roster.json> <editor-state.json> [http://localhost:5173]
//
// <editor-state.json> is a Playwright storage state for a signed-in editor.
// The roster is { "body": "<body id>", "members": [{ "seat": "<seat id after the body's>", "name", "party", "sort_name"? }] }.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import type { Decider, Role } from '../shared/schema.ts'
import { newPerson, personProblems } from '../src/lib/person-form.ts'

type Member = { seat: string; name: string; party: string | null; sort_name?: string }
const [rosterPath, statePath, base = 'http://localhost:5173'] = process.argv.slice(2)
if (!rosterPath || !statePath) throw new Error('usage: node scripts/load-roster.ts <roster.json> <editor-state.json> [base url]')
const roster = JSON.parse(readFileSync(rosterPath, 'utf8')) as { body: string; members: Member[] }
const state = JSON.parse(readFileSync(statePath, 'utf8')) as { cookies: { name: string; value: string }[] }

// Reads the local D1 the dev server serves, so this only loads a local instance.
function query<T>(sql: string): T[] {
  const out = execFileSync('pnpm', ['exec', 'wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  return (JSON.parse(out) as { results: T[] }[])[0].results
}
const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`

const seatIds = new Set(query<{ id: string }>(`SELECT id FROM seats WHERE body_id = ${quoted(roster.body)}`).map((s) => s.id))
if (seatIds.size === 0) throw new Error(`${roster.body} has no seats here. Seed it first.`)
const held = query<{ n: number }>(`SELECT COUNT(*) AS n FROM roles r JOIN seats s ON s.id = r.seat_id WHERE s.body_id = ${quoted(roster.body)}`)[0].n
if (held > 0) throw new Error(`${roster.body} already has ${held} roles. This loads a body whose seats are all empty.`)

const deciders = query<Decider>('SELECT id, slug, name, sort_name, external_id, url FROM deciders')
const people: Decider[] = []
const roles: Role[] = []
for (const member of roster.members) {
  const seat_id = `${roster.body}:${member.seat}`
  if (!seatIds.has(seat_id)) throw new Error(`${member.name}: no seat ${seat_id}`)
  const input = { name: member.name.trim(), sort_name: member.sort_name ?? null, url: null }
  const problems = personProblems(input)
  if (problems.length) throw new Error(`${member.name}: ${problems.join(' ')}`)
  const decider = newPerson(input, [...deciders, ...people])
  people.push(decider)
  roles.push({ id: crypto.randomUUID(), seat_id, decider_id: decider.id, contest: null, affiliation: member.party, starts_on: null, ends_on: null, certainty: 'certain' })
}

const insertAll = (channel: string, rows: unknown[]) => ({ channel, ops: rows.map((value) => ({ type: 'insert', value })) })
// D1 binds at most 100 values in a statement, and the room writes a batch's rows in one.
const MEMBERS_PER_WRITE = 10
for (let from = 0; from < people.length; from += MEMBERS_PER_WRITE) {
  const upTo = from + MEMBERS_PER_WRITE
  const res = await fetch(`${base}/parties/tracker/main?proto=party-db`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: state.cookies.map((c) => `${c.name}=${c.value}`).join('; ') },
    body: JSON.stringify([insertAll('deciders', people.slice(from, upTo)), insertAll('roles', roles.slice(from, upTo))]),
  })
  if (!res.ok) throw new Error(`the write was refused after ${from} people: ${res.status} ${(await res.text()).slice(0, 300)}`)
}
console.log(`${people.length} people and ${roles.length} roles added to ${roster.body}`)
