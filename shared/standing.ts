import { PERSON_KINDS, POSITIONS, WEIGHTS, type Direction, type Position, type Weight } from './schema.ts'
const DAY = 86_400_000
export const FRESH_DAYS = 180
export const STALE_DAYS = 730

export type Footing = 'unknown' | 'on_record' | 'fresh' | 'established' | 'sparse' | 'stale'

export const FOOTING_LABEL: Record<Footing, string> = {
  unknown: 'No evidence',
  on_record: 'On the record',
  fresh: 'Fresh',
  established: 'Established',
  sparse: 'Sparse',
  stale: 'Stale',
}

export const FOOTING_HINT: Record<Footing, string> = {
  unknown: 'Nothing on file yet.',
  on_record: 'Backed by a vote, or by a commitment such as a cosponsorship that still stands.',
  fresh: `The most recent item is under ${FRESH_DAYS} days old.`,
  established: 'Several items, none of them recent.',
  sparse: 'Rests on a single item.',
  stale: `Nothing newer than ${Math.round(STALE_DAYS / 365)} years.`,
}

// One entry on someone's record, as footing sees it. `onRecord` is true for an
// act that binds them on this very question and still holds: a use of office,
// or a commitment in force, read directly. One of those is enough and never
// goes stale. Everything else is a dated signal.
export type Signal = { occurred_on: string; onRecord: boolean }

export function footingOf(signals: Signal[], now: Date = new Date()): Footing {
  if (!signals.length) return 'unknown'
  if (signals.some((s) => s.onRecord)) return 'on_record'
  const newest = Math.max(...signals.map((s) => Date.parse(s.occurred_on)))
  const ageDays = (now.getTime() - newest) / DAY
  if (ageDays > STALE_DAYS) return 'stale'
  if (signals.length === 1) return 'sparse'
  if (ageDays <= FRESH_DAYS) return 'fresh'
  return 'established'
}

// Footings that tell a reader "this could use another look".
export const NEEDS_ATTENTION: ReadonlySet<Footing> = new Set(['unknown', 'sparse', 'stale'])

// One reading on someone's record, as the calculation sees it. `inForce` is
// false only for a commitment that has been taken back.
export type Read = { alignment: Position; weight: Weight; occurred_on: string; inForce: boolean }

const SIDE: Record<Position, -1 | 0 | 1> = { aligned: 1, lean_aligned: 1, mixed: 0, lean_against: -1, against: -1 }
export const sideOf = (alignment: Position) => SIDE[alignment]

const TOWARD_MIDDLE: Record<Position, Position> = { aligned: 'lean_aligned', lean_aligned: 'mixed', mixed: 'mixed', lean_against: 'mixed', against: 'lean_against' }

// What several readings of one weight come to: the position they share, a lean
// if they share only a side, and mixed if they do not.
export function together(positions: Position[]): Position {
  const distinct = new Set(positions)
  if (distinct.size === 1) return positions[0]
  const sides = new Set(positions.map(sideOf))
  return sides.size > 1 ? 'mixed' : sides.has(1) ? 'lean_aligned' : sides.has(-1) ? 'lean_against' : 'mixed'
}

const newestOf = (reads: Read[]) => {
  const day = reads.reduce((max, r) => (r.occurred_on > max ? r.occurred_on : max), '')
  return reads.filter((r) => r.occurred_on === day)
}

// Where a record leaves someone on a position question, or null with nothing
// that counts. The rules, in order:
//   1. A commitment taken back does not count.
//   2. The most recent concrete act decides: a later vote supersedes an
//      earlier one, and an earlier commitment.
//   3. A clear statement made after that act, on another side, moves the
//      result one step toward the middle.
//   4. With no concrete act, the most recent clear statement is where they stand.
//   5. Passing remarks count only when there is nothing else, and then only as a lean.
//   6. What someone else says of them counts only when there is nothing of their own, also as a lean.
export function calculatePosition(reads: Read[]): Position | null {
  const counted = reads.filter((r) => r.inForce)
  const concrete = counted.filter((r) => r.weight === 'concrete')
  const clear = counted.filter((r) => r.weight === 'clear')
  if (concrete.length) {
    const latest = newestOf(concrete)
    const base = together(latest.map((r) => r.alignment))
    const lastConcrete = latest[0].occurred_on
    const since = newestOf(clear.filter((r) => r.occurred_on > lastConcrete))
    return since.length && since.some((r) => sideOf(r.alignment) !== sideOf(base)) ? TOWARD_MIDDLE[base] : base
  }
  if (clear.length) return together(newestOf(clear).map((r) => r.alignment))
  const passing = counted.filter((r) => r.weight === 'passing')
  const least = newestOf(passing.length ? passing : counted)
  if (!least.length) return null
  const side = together(least.map((r) => r.alignment))
  return side === 'aligned' ? 'lean_aligned' : side === 'against' ? 'lean_against' : side
}

// Whether a reading sits across from a position: one side against the other.
export const isAcross = (alignment: Position, reading: Position) => sideOf(alignment) * sideOf(reading) === -1

// Whose reviews count where no editor has decided, in the order the summary turns to them.
export const REVIEWER_TIERS = PERSON_KINDS
export type ReviewerTier = (typeof REVIEWER_TIERS)[number]

// One review of an act on a question, as the summary sees it. No position
// means the reviewer says the act says nothing on the question.
export type ReviewOf = { tier: ReviewerTier; alignment: Direction | null; weight: Weight | null }

// Alignments averaged on a scale from against (-2) to aligned (+2).
export const averageScore = (alignments: readonly Position[]) => alignments.reduce((sum, a) => sum + 2 - POSITIONS.indexOf(a), 0) / alignments.length
// The position a score falls on, with halves going toward mixed.
export const positionAt = (score: number): Position => POSITIONS[2 - Math.sign(score) * Math.ceil(Math.abs(score) - 0.5)]

// What several answers come to: the alignments averaged, with halves going
// toward mixed, and the weights averaged and rounded down. A mixed and an
// against average to lean_against, which no single answer can say.
export function average(given: readonly { alignment: Direction; weight: Weight }[]): { alignment: Position; weight: Weight } {
  const rank = given.reduce((sum, r) => sum + WEIGHTS.indexOf(r.weight), 0) / given.length
  return { alignment: positionAt(averageScore(given.map((r) => r.alignment))), weight: WEIGHTS[Math.floor(rank)] }
}

// What the reviews of the first tier that has any come to: people's, then
// agents'. If every review in that tier says the act says nothing on the
// question, it says nothing, whatever a lower tier says. Otherwise the answers
// given are averaged. An editor's decision is not a review and is applied
// before this; see `readingGroups`.
export function summarize(reviews: ReviewOf[]): { alignment: Position; weight: Weight; tier: ReviewerTier } | null {
  for (const tier of REVIEWER_TIERS) {
    const own = reviews.filter((r) => r.tier === tier)
    if (!own.length) continue
    const given = own.flatMap((r) => (r.alignment && r.weight ? [{ alignment: r.alignment, weight: r.weight }] : []))
    return given.length ? { ...average(given), tier } : null
  }
  return null
}
