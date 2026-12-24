import { DEFAULT_TIME_ZONE, SITE_ID, dayIn, isTimeZone, peopleCollection, publicCollections, type Person } from '../shared/schema.ts'
import { buildTracker, type Tracker, type TrackerData } from '../src/lib/build-tracker.ts'
import { PublicRows } from './public-rows.ts'

const ALL_TABLES = new Set(publicCollections.map((c) => c.name))

// The published tables, read the way a browser receives them, for buildTracker.
// A table left out of `tables` comes back empty. People are always read, since
// without them every review would count in the lowest tier.
export async function loadRecord(db: D1Database, tables: ReadonlySet<string> = ALL_TABLES): Promise<TrackerData<Person>> {
  const adapter = new PublicRows(db, [...publicCollections.filter((c) => tables.has(c.name)), peopleCollection])
  await adapter.init()
  const rows = new Map((await adapter.snapshot()).map((batch) => [batch.channel, batch.ops.map((op) => op.value)]))
  const of = <T,>(channel: string) => (rows.get(channel) ?? []) as T[]
  return {
    bodies: of('bodies'),
    deciders: of('deciders'),
    seats: of('seats'),
    roles: of('roles'),
    questions: of('questions'),
    questionBodies: of('question_bodies'),
    questionDeciders: of('question_deciders'),
    offices: of('offices'),
    officeHolders: of('office_holders'),
    questionOffices: of('question_offices'),
    questionRelations: of('question_relations'),
    setPositions: of('set_positions'),
    sources: of('sources'),
    acts: of('acts'),
    reports: of('reports'),
    reviews: of('reviews'),
    decisions: of('decisions'),
    sameActs: of('same_acts'),
    blocs: of('blocs'),
    blocMembers: of('bloc_members'),
    blocQuestions: of('bloc_questions'),
    groupSpeakers: of('group_speakers'),
    people: of<Person>('people'),
  }
}

// The room does not check what an editor writes, so a zone this runtime does not know reads as UTC.
export async function siteTimeZone(db: D1Database): Promise<string> {
  const row = await db.prepare(`SELECT time_zone FROM site WHERE id = ?`).bind(SITE_ID).first<{ time_zone: string }>()
  return row && isTimeZone(row.time_zone) ? row.time_zone : DEFAULT_TIME_ZONE
}

// Today on the site's calendar.
export const siteDay = async (db: D1Database, at: Date = new Date()) => dayIn(await siteTimeZone(db), at)

export type RecordTracker = Tracker<Person>

type Built = { seq: number; timeZone: string; day: string; tracker: RecordTracker }
const built = new WeakMap<D1Database, Built>()

// The record built as the pages build it, on the site's day. It is kept in this
// isolate between requests and rebuilt only when party-db's log has moved on, or
// the day has. Writes that skip the log, such as `pnpm db:seed`, are not seen
// until the next logged write. `reread` builds it again whatever the log says,
// for a caller that found a row missing.
export async function currentTracker(db: D1Database, reread = false): Promise<RecordTracker> {
  // party-db makes _oplog on its first start; until then nothing is kept.
  const seq = await db
    .prepare(`SELECT COALESCE(MAX(seq), 0) AS seq FROM _oplog`)
    .first<{ seq: number }>()
    .then((row) => row?.seq ?? null)
    .catch(() => null)
  const kept = built.get(db)
  const upToDate = !reread && seq !== null && kept?.seq === seq ? kept : undefined
  const timeZone = upToDate?.timeZone ?? (await siteTimeZone(db))
  const day = dayIn(timeZone)
  if (upToDate?.day === day) return upToDate.tracker
  const tracker = buildTracker(await loadRecord(db), day)
  if (seq !== null) built.set(db, { seq, timeZone, day, tracker })
  return tracker
}
