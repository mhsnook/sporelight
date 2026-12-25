import { framedText, questionsAbove, type FramedQuestion } from '../../shared/framing.ts'
import { carriesUp, type Certainty, type Position } from '../../shared/schema.ts'
import { NEEDS_ATTENTION, averageScore, calculatePosition, footingOf, positionAt, sideOf, type Footing } from '../../shared/standing.ts'
import type { Dates } from '../../shared/dates.ts'
import { isHeld, type HeldSeat, type RecordEntry, type Tracker } from './build-tracker.ts'
import { SPECTRUM, plural, standingLabel, type Standing } from './position.ts'

// A main question and everything under it, read together: one place for each
// member of a body, the people who stand out, and what each question gave.

export type StepKind = 'main_question' | 'measure' | 'ask' | 'smaller_step' | 'related'
export const STEP_LABEL: Record<StepKind, string> = {
  main_question: 'Main question',
  measure: 'Measure',
  ask: 'Ask',
  smaller_step: 'Smaller step',
  related: 'Related question',
}

// Where the tally puts someone. These are not the words for a position on one question, since it is not one.
export const PLACE_LABEL: Record<Standing, string> = {
  aligned: 'For',
  lean_aligned: 'Leans for',
  mixed: 'Mixed',
  lean_against: 'Leans against',
  against: 'Against',
  unknown: 'No record',
}

export type Tally = { place: Standing; score: number; for: number; mixed: number; against: number; known: number }

// The rule for the picture: every question someone has a position on counts
// once and equally, and they are placed by the average, as `average` places
// several readings of one act. A question with no position is left out, so
// someone with none has no place.
export function tallyOf(standings: readonly Standing[]): Tally {
  const known = standings.filter((s): s is Position => s !== 'unknown')
  const onSide = (side: -1 | 0 | 1) => known.filter((s) => sideOf(s) === side).length
  const score = known.length ? averageScore(known) : 0
  return { place: known.length ? positionAt(score) : 'unknown', score, for: onSide(1), mixed: onSide(0), against: onSide(-1), known: known.length }
}

export const tallyText = (t: Tally) =>
  t.known === 0
    ? 'Nothing on file on any of these questions'
    : `A record on ${plural(t.known, 'question', 'questions')}: ${[t.for && `for on ${t.for}`, t.mixed && `mixed on ${t.mixed}`, t.against && `against on ${t.against}`].filter(Boolean).join(', ')}`

export type Change = { question: FramedQuestion; on: string } & ({ kind: 'position'; from: Position; to: Position } | { kind: 'withdrawn' })

export type Reason =
  | { kind: 'asked'; ask: FramedQuestion; roleLabel: string | null; certainty: Certainty }
  | { kind: 'moved'; change: Change }
  | { kind: 'split'; for: number; against: number }
  | { kind: 'most_acts'; acts: number; tied: boolean }
  | { kind: 'first'; on: string; question: FramedQuestion; tied: boolean }
  | { kind: 'consistent'; questions: number; side: -1 | 1; tied: boolean }

const REASON_LABEL: Record<Exclude<Reason['kind'], 'asked'>, string> = {
  moved: 'Has moved',
  split: 'On both sides',
  most_acts: 'Most acts',
  first: 'First to act',
  consistent: 'Most consistent',
}
export const reasonLabel = (reason: Reason) => (reason.kind !== 'asked' ? REASON_LABEL[reason.kind] : reason.roleLabel ? 'Holds an office' : 'Asked by name')

export function reasonText(reason: Reason, formatDate: Dates['formatDate']): string {
  switch (reason.kind) {
    case 'asked':
      return `${reason.roleLabel ?? 'Asked'}${reason.certainty === 'certain' ? '' : ` (${reason.certainty})`}: ${framedText(reason.ask)}.`
    case 'moved': {
      const { change } = reason
      return change.kind === 'withdrawn'
        ? `Took back a commitment on ${change.question.short_title} on ${formatDate(change.on)}.`
        : `${change.question.short_title}: ${standingLabel(change.from, change.question)} before ${formatDate(change.on)}, ${standingLabel(change.to, change.question)} from then.`
    }
    case 'split':
      return `For on ${plural(reason.for, 'question', 'questions')} and against on ${reason.against}.`
    case 'most_acts':
      return `${reason.acts} acts on file, ${reason.tied ? 'as many as anyone here' : 'more than anyone else here'}.`
    case 'first':
      return `${reason.tied ? 'Among the first' : 'The first'} here to act, on ${formatDate(reason.on)} (${reason.question.short_title}).`
    case 'consistent':
      return `${reason.side > 0 ? 'For' : 'Against'} on all ${reason.questions} questions they have a record on, ${reason.tied ? 'as many as anyone here' : 'more than anyone else here'}.`
  }
}

// One member with what is counted about them, before anyone is picked out.
type Counted = { id: string; tally: Tally; own: { question: FramedQuestion; on: string }[]; change: Change | undefined }

export type LandscapeMember = {
  row: HeldSeat
  tally: Tally
  // How well backed all their acts on these questions are together. `isThin` draws them soft-edged.
  footing: Footing
  isThin: boolean
  // Dated acts of their own on any of these questions.
  acts: number
  reasons: Reason[]
}

export type FedBy = {
  question: FramedQuestion
  kind: StepKind
  // False for a related question: see `landscapeQuestions`.
  isCounted: boolean
  // Members whose position here counts in the picture.
  members: number
  // Members with a position on this question only through a step, where they are counted instead.
  carried: number
}

export type Landscape = { members: LandscapeMember[]; fedBy: FedBy[]; moreMoved: number; unfilled: number }

// The main question, the measures and asks under it, and its smaller steps with
// what is under them. Being aligned with any of these is being for what the
// main question is about: `against_parent` turns a sub-question round, and a
// smaller step is a narrower version of the same thing. A related question has
// no direction on file, so being for it may be being against this one. It is
// listed and not counted.
export function landscapeQuestions(tracker: Tracker, main: FramedQuestion, bodyId: string): { question: FramedQuestion; kind: StepKind }[] {
  const found = new Map<string, { question: FramedQuestion; kind: StepKind }>([[main.id, { question: main, kind: 'main_question' }]])
  const add = (question: FramedQuestion, kind: StepKind) => {
    if (found.has(question.id) || !tracker.appliesIn(question, bodyId)) return false
    found.set(question.id, { question, kind })
    return true
  }
  const addUnder = (question: FramedQuestion) => {
    for (const sub of tracker.subQuestionsOf(question.id)) if (sub.archived_at === null && add(sub, tracker.isAsk(sub) ? 'ask' : 'measure')) addUnder(sub)
  }
  addUnder(main)
  const linked = tracker.relatedTo(main).filter((r) => tracker.isListed(r.question))
  for (const { question, kind } of linked) if (kind === 'smaller_step' && add(question, kind)) addUnder(question)
  for (const { question, kind } of linked) if (kind === 'related') add(question, kind)
  return [...found.values()]
}

// The last time someone's record on a question changed side, or they took back a
// commitment there. It goes by what decides their place there: the acts that
// bind them on a formal act, and otherwise their own clear words and acts, since
// a passing remark is too little to call a change. A position set by hand is
// not worked out from dates, so it has none.
function changeOn(question: FramedQuestion, entries: RecordEntry[], isSetByHand: boolean): Change | undefined {
  const withdrawn = entries.flatMap((e) => (e.lapse === 'withdrawn' && !e.via ? [e.act.withdrawn_on!] : [])).sort().at(-1)
  const tookBack: Change | undefined = withdrawn === undefined ? undefined : { kind: 'withdrawn', question, on: withdrawn }
  if (isSetByHand) return tookBack
  const isFormal = question.kind === 'formal_act'
  const reads = entries.flatMap((e) =>
    e.act.occurred_on !== null && (isFormal ? e.onRecord : e.lapse !== 'withdrawn' && carriesUp(e.reading.weight))
      ? [{ alignment: e.reading.alignment, weight: e.reading.weight, occurred_on: e.act.occurred_on, inForce: true }]
      : [],
  )
  // As `listingFor` reads each kind.
  const positionFrom = (upTo: typeof reads) => (!isFormal ? calculatePosition(upTo) : new Set(upTo.map((r) => r.alignment)).size === 1 ? upTo[0].alignment : 'mixed')
  let last: Position | null = null
  let turned: Change | undefined
  for (const day of [...new Set(reads.map((r) => r.occurred_on))].sort()) {
    const position = positionFrom(reads.filter((r) => r.occurred_on <= day))
    if (last && position && sideOf(position) !== sideOf(last)) turned = { kind: 'position', question, on: day, from: last, to: position }
    last = position
  }
  return tookBack && turned ? (tookBack.on >= turned.on ? tookBack : turned) : (tookBack ?? turned)
}

// A record that several people share picks nobody out, so past this many a "most" or a "first" is not given.
export const MOST_TIED = 3
// How many people who have moved are picked out, the latest first. The page says how many more there are.
export const MOST_MOVED = 6

function leaders<T>(people: readonly T[], amount: (person: T) => number, atLeast: number): T[] {
  const top = Math.max(...people.map(amount), 0)
  const tied = top >= atLeast ? people.filter((p) => amount(p) === top) : []
  return tied.length <= MOST_TIED ? tied : []
}

// Who each open ask is put to on the day viewed.
function askedOf(tracker: Tracker, questions: FramedQuestion[], bodyId: string): (Extract<Reason, { kind: 'asked' }> & { id: string })[] {
  return questions
    .filter((q) => tracker.isAsk(q) && tracker.isOpen(q) && tracker.isListed(q))
    .flatMap((ask) => {
      const asked = tracker.peopleOf(ask, bodyId).filter((k) => k.certainty !== 'possible')
      // Someone can be asked through an office and by name. The office is listed first, so it is the one kept.
      return asked
        .filter((k, i) => asked.findIndex((other) => other.contender.decider.id === k.contender.decider.id) === i)
        .map((k) => ({ id: k.contender.decider.id, kind: 'asked' as const, ask, roleLabel: k.roleLabel, certainty: k.certainty }))
    })
}

// Those whose record changed, the latest first, then those for some of the questions and against others.
const isSplit = (tally: Tally) => tally.for > 0 && tally.against > 0
const whoMoved = (people: Counted[]) =>
  people.filter((p) => p.change || isSplit(p.tally)).sort((a, b) => (b.change?.on ?? '').localeCompare(a.change?.on ?? '') || b.tally.known - a.tally.known)

// Why each person stands out, by person. Everything but an ask is counted from the record.
function reasonsFor(people: Counted[], moved: Counted[], asked: ReturnType<typeof askedOf>): Map<string, Reason[]> {
  const reasons = new Map<string, Reason[]>(people.map((p) => [p.id, []]))
  const give = (id: string, reason: Reason) => reasons.get(id)?.push(reason)

  for (const { id, ...reason } of asked) give(id, reason)

  for (const { id, change, tally } of moved.slice(0, MOST_MOVED)) {
    if (change) give(id, { kind: 'moved', change })
    if (isSplit(tally)) give(id, { kind: 'split', for: tally.for, against: tally.against })
  }

  const mostActs = leaders(people, (p) => p.own.length, 2)
  for (const p of mostActs) give(p.id, { kind: 'most_acts', acts: p.own.length, tied: mostActs.length > 1 })

  const firstDays = people.flatMap((p) => p.own.slice(0, 1).map((a) => a.on)).sort()
  const first = people.filter((p) => p.own[0]?.on === firstDays[0])
  // With one person on file there is no one they were first of.
  if (firstDays.length > 1 && first.length <= MOST_TIED) for (const p of first) give(p.id, { kind: 'first', on: p.own[0].on, question: p.own[0].question, tied: first.length > 1 })

  const oneSided = (t: Tally) => (t.known > 0 && (t.for === t.known || t.against === t.known) ? t.known : 0)
  const steadiest = leaders(people, (p) => oneSided(p.tally), 2)
  for (const p of steadiest) give(p.id, { kind: 'consistent', questions: p.tally.known, side: p.tally.for ? 1 : -1, tied: steadiest.length > 1 })
  return reasons
}

export function landscapeOf(tracker: Tracker, main: FramedQuestion, bodyId: string): Landscape {
  const questions = landscapeQuestions(tracker, main, bodyId)
  const counted = questions.filter((q) => q.kind !== 'related').map((q) => q.question)
  const board = tracker.board(main, bodyId)
  // Someone with two seats here is one member.
  const rows = [...new Map(board.filter(isHeld).map((r) => [r.incumbent.decider.id, r])).values()]

  // Backing a measure also puts someone down as backing the question over it, so an act that carries up is left out
  // there and counted on the measure. It stays where the measure gives them no position to count, as a statement does
  // on a question about signing. The deepest are placed first, so
  // a measure's own place is known by then.
  const depth = (question: FramedQuestion) => questionsAbove(question, tracker.questionById).length
  const deepestFirst = [...counted].sort((a, b) => depth(b) - depth(a))
  const placesOf = (deciderId: string) => {
    const placed = new Map<string, { question: FramedQuestion; standing: Standing; isCarried: boolean; isSetByHand: boolean; entries: RecordEntry[] }>()
    for (const question of deepestFirst) {
      const isElsewhere = (e: RecordEntry) => e.via !== undefined && (placed.get(e.via.id)?.standing ?? 'unknown') !== 'unknown'
      const record = tracker.recordFor(question, deciderId)
      const { standing, set } = tracker.listingFor(question, deciderId, [], record.filter(isElsewhere).map((e) => e.act.id))
      placed.set(question.id, {
        question,
        standing,
        isCarried: standing === 'unknown' && tracker.standingFor(question, deciderId) !== 'unknown',
        isSetByHand: set !== undefined,
        entries: record.filter((e) => !isElsewhere(e)),
      })
    }
    return counted.map((q) => placed.get(q.id)!)
  }

  const people = rows.map((row) => {
    const id = row.incumbent.decider.id
    const places = placesOf(id)
    const tally = tallyOf(places.map((p) => p.standing))
    // Each act once, as the first question it was read on directly has it.
    const acts = new Map<string, { question: FramedQuestion; on: string; entries: RecordEntry[] }>()
    for (const { question, entries } of places)
      for (const entry of entries) {
        if (entry.act.occurred_on === null) continue
        const seen = acts.get(entry.act.id)
        if (!seen) acts.set(entry.act.id, { question: entry.via ?? question, on: entry.act.occurred_on, entries: [entry] })
        else seen.entries.push(entry)
      }
    const footing = footingOf(
      [...acts.values()].map((a) => ({ occurred_on: a.on, onRecord: a.entries.some((e) => e.onRecord) })),
      new Date(tracker.asOf),
    )
    // Someone else's account of them is not something they did.
    const own = [...acts.values()].filter((a) => a.entries.some((e) => e.reading.weight !== 'presumed')).sort((a, b) => a.on.localeCompare(b.on))
    const change = places.flatMap((p) => changeOn(p.question, p.entries, p.isSetByHand) ?? []).sort((a, b) => b.on.localeCompare(a.on))[0] as Change | undefined
    return { id, row, places, tally, footing, own, change }
  })

  const moved = whoMoved(people)
  const reasons = reasonsFor(people, moved, askedOf(tracker, counted, bodyId))
  const members = people
    .map((p): LandscapeMember => ({ row: p.row, tally: p.tally, footing: p.footing, isThin: p.tally.known > 0 && NEEDS_ATTENTION.has(p.footing), acts: p.own.length, reasons: reasons.get(p.id)! }))
    .sort(acrossTheChart)

  return {
    members,
    fedBy: questions.map(({ question, kind }) => {
      const at = counted.indexOf(question)
      return at === -1
        ? { question, kind, isCounted: false, members: rows.filter((r) => tracker.standingFor(question, r.incumbent.decider.id) !== 'unknown').length, carried: 0 }
        : { question, kind, isCounted: true, members: people.filter((p) => p.places[at].standing !== 'unknown').length, carried: people.filter((p) => p.places[at].isCarried).length }
    }),
    moreMoved: Math.max(0, moved.length - MOST_MOVED),
    unfilled: board.length - board.filter(isHeld).length,
  }
}

// Left to right: by place, then by the average behind it, with thin records toward the middle.
function acrossTheChart(a: LandscapeMember, b: LandscapeMember): number {
  const inward = Math.sign(a.tally.score) || 1
  return (
    SPECTRUM.indexOf(a.tally.place) - SPECTRUM.indexOf(b.tally.place) ||
    b.tally.score - a.tally.score ||
    inward * (Number(a.isThin) - Number(b.isThin)) ||
    a.row.seat.label.localeCompare(b.row.seat.label, undefined, { numeric: true })
  )
}

const REASON_ORDER: Reason['kind'][] = ['asked', 'moved', 'split', 'most_acts', 'first', 'consistent']
export const keyPeopleOf = (landscape: Landscape) =>
  landscape.members.filter((m) => m.reasons.length > 0).sort((a, b) => REASON_ORDER.indexOf(a.reasons[0].kind) - REASON_ORDER.indexOf(b.reasons[0].kind) || b.reasons.length - a.reasons.length)
