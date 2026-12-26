import type { Act, Bloc, BlocMember, BlocQuestion, Body, Decider, Decision, Direction, GroupSpeaker, Office, OfficeHolder, PartyColor, Person, Position, Question, QuestionBody, QuestionDecider, QuestionOffice, QuestionRelation, Reading, Report, Review, Role, SameAct, Seat, SetPosition, Source, Weight } from '../../shared/schema.ts'
import { EDITORS_ID, WEIGHTS, carriesUp, holdsOn, inEffect, isOpenOn, isParty, pairId, stillAhead, takesEvidenceOn, type Certainty } from '../../shared/schema.ts'
import { REVIEWER_TIERS, average, calculatePosition, footingOf, isAcross, sideOf, summarize, together, type Footing, type ReviewerTier } from '../../shared/standing.ts'
import { frameQuestions, questionsAbove, type FramedQuestion } from '../../shared/framing.ts'
import type { Standing } from './position.ts'

export function groupBy<T, K>(items: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>()
  for (const item of items) {
    const k = key(item)
    const list = out.get(k)
    if (list) list.push(item)
    else out.set(k, [item])
  }
  return out
}

export const indexBy = <T, K>(items: readonly T[], key: (item: T) => K) => new Map(items.map((i) => [key(i), i] as const))

// One act as it bears on one question: what it signals there, and every source
// that reports it.
export type RecordEntry = {
  act: Act
  reading: Reading
  // The sub-question this reading was carried up from.
  via: FramedQuestion | undefined
  reports: { report: Report; source: Source }[]
  // Why a commitment no longer holds on the day viewed, if it does not: it was
  // taken back, or the measure it was made on has closed.
  lapse: 'withdrawn' | 'closed' | null
  // An editor has decided what the act shows, on this question or on the sub-question it was read through. See `editorsVerdict`.
  checked: boolean
  // The act binds them on this very question and still holds. See `Signal`.
  onRecord: boolean
}

// Where someone is listed on a question. `calculated` is what their record
// works out to; `set` is the position editors set by hand, which is shown
// instead for as long as it exists.
export type Listing = { standing: Standing; calculated: Standing; set: SetPosition | undefined }

// Another question an act on this one may also be read on.
export type RelatedQuestion = { question: FramedQuestion; kind: 'smaller_step' | 'fuller_proposal' | 'related' }

// A question near another one: in its family, or linked to it.
export type NearbyQuestion = RelatedQuestion | { question: FramedQuestion; kind: 'main_question' | 'measure' | 'ask' }

export type NearbyStanding = { question: FramedQuestion; standing: Standing }

// People someone speaks for: a party in a body, or a bloc.
export type SpokenFor = { key: string; kind: 'party' | 'bloc'; name: string }

// A speaker's own position on a question, as it bears on someone in a group they speak for.
export type PresumedFrom = {
  speaker: Decider
  group: SpokenFor
  alignment: Position
  // The speaker's act it rests on most. Undefined when editors set the speaker's position and no act of theirs is on that side.
  entry: RecordEntry | undefined
}

// Where someone with no record on a question is presumed to stand, worked out
// from who speaks for them and never stored. `alignment` is null when their
// speakers are on different sides, which presumes nothing either way.
export type Presumption = { alignment: Position | null; from: PresumedFrom[] }

export type Contender = Listing & {
  decider: Decider
  role: Role
  record: RecordEntry[]
  footing: Footing
  // Set only for someone with no record and no set position here, whose `standing` stays unknown.
  presumed: Presumption | undefined
}

export type SeatRow = {
  seat: Seat
  // Whoever certainly or likely holds the seat on the day viewed.
  incumbent: Contender | undefined
  // Others who may hold it on the day viewed: the other side of a recount, or
  // the candidates in a runoff. Never drawn as the holder.
  alternates: Contender[]
  // Those with a claim that starts after the day viewed, soonest and surest
  // first: a member-elect, the leader in a recount, someone running for it.
  upcoming: Contender[]
}

export type HeldSeat = SeatRow & { incumbent: Contender }
export const isHeld = (row: SeatRow): row is HeldSeat => row.incumbent !== undefined

// An ask and one of the people it is put to, with the title they are asked under.
export type KeyPerson = { ask: FramedQuestion; key: string; roleLabel: string | null; certainty: Certainty; contender: Contender; seat: Seat }

// A stretch of time someone holds an office.
export type Tenure = { office: Office; holder: OfficeHolder }

// One question as it is put to one person: through a seat in a body it is put
// to, or for an ask, through an office they hold or by name.
export type PutTo = {
  question: FramedQuestion
  body: Body
  contender: Contender
  // The title an ask is put to them under. Null for a question put to their seat.
  roleLabel: string | null
  // The seat or office that puts it to them. An ask by name has no dates.
  claim: { starts_on: string | null; ends_on: string | null; certainty: Certainty }
}

// What the tracker needs of a reviewer's row: the tier their reviews count in, and whether an editor stopped them counting.
// Their role is left out on purpose: nothing on the record changes when it does.
export type Reviewer = Pick<Person, 'id' | 'kind' | 'deactivated_at' | 'reviews_stopped_at'>

// `P` is the shape of `people`. A browser passes only what decides how reviews count, so a new display name does not rebuild the tracker.
export type TrackerData<P extends Reviewer = Reviewer> = {
  bodies: Body[]
  deciders: Decider[]
  seats: Seat[]
  roles: Role[]
  questions: Question[]
  questionBodies: QuestionBody[]
  questionDeciders: QuestionDecider[]
  offices: Office[]
  officeHolders: OfficeHolder[]
  questionOffices: QuestionOffice[]
  questionRelations: QuestionRelation[]
  setPositions: SetPosition[]
  sources: Source[]
  acts: Act[]
  reports: Report[]
  reviews: Review[]
  decisions: Decision[]
  sameActs: SameAct[]
  blocs: Bloc[]
  blocMembers: BlocMember[]
  blocQuestions: BlocQuestion[]
  groupSpeakers: GroupSpeaker[]
  partyColors: PartyColor[]
  // Who wrote each review, for the tier it counts in.
  people: P[]
}

// The report whose source heads an act's card: the first with a headline. A statement is shown as a quotation, so its
// source has to have printed those words: an `excerpt` holds what a source printed where that is not the act's words.
export const leadReport = <R extends { report: Pick<Report, 'excerpt'>; source: Pick<Source, 'title'> }>(kind: Act['kind'], reports: R[], words: string): R | undefined =>
  reports.find(({ report, source }) => source.title && (kind !== 'says' || report.excerpt === null || report.excerpt === words))

export type Sender = { id: string; tier: ReviewerTier }

// The record as readers see it: an act an editor found to be the same as
// another is shown as that one. Its reports go there, keeping the words their
// source printed, and its reviews count there, each reviewer once. A loop of
// acts each marked as the next leaves every act as itself.
export function asShown(c: Pick<TrackerData, 'acts' | 'reports' | 'reviews' | 'sameActs'>) {
  const sameAs = new Map(c.sameActs.map((s) => [s.act_id, s.same_as_id]))
  const shownAs = (actId: string): string => {
    const seen = new Set<string>()
    let at = actId
    while (sameAs.has(at) && !seen.has(at)) {
      seen.add(at)
      at = sameAs.get(at)!
    }
    return seen.has(at) ? actId : at
  }
  const rawById = indexBy(c.acts, (a) => a.id)
  const alsoRecordedAs = groupBy(
    c.acts.filter((a) => shownAs(a.id) !== a.id),
    (a) => shownAs(a.id),
  )
  const acts = c.acts
    .filter((a) => shownAs(a.id) === a.id)
    .map((a) => (a.primary_source_id ? a : { ...a, primary_source_id: alsoRecordedAs.get(a.id)?.find((d) => d.primary_source_id)?.primary_source_id ?? null }))

  const reports = new Map<string, Report>()
  // The shown act's own report from a source comes first, so it is the one kept.
  for (const report of [...c.reports].sort((a, b) => Number(shownAs(a.act_id) !== a.act_id) - Number(shownAs(b.act_id) !== b.act_id))) {
    const actId = shownAs(report.act_id)
    const key = `${report.source_id} ${actId}`
    if (reports.has(key)) continue
    const own = rawById.get(report.act_id)
    const words = actId === report.act_id || report.excerpt !== null || own?.body === rawById.get(actId)?.body ? report.excerpt : (own?.body ?? null)
    reports.set(key, { ...report, act_id: actId, excerpt: words })
  }

  // A reviewer's review of the shown act itself stands over their review of an act shown as it; otherwise the latest stands.
  const reviews = new Map<string, Review>()
  const isOwn = new Map<string, boolean>()
  for (const review of c.reviews) {
    const actId = shownAs(review.act_id)
    const own = actId === review.act_id
    const key = `${review.reviewer_id} ${actId} ${review.question_id}`
    const kept = reviews.get(key)
    if (!kept || (own && !isOwn.get(key)) || (own === isOwn.get(key) && review.updated_at > kept.updated_at)) {
      reviews.set(key, own ? review : { ...review, act_id: actId })
      isOwn.set(key, own)
    }
  }
  return { acts, reports: [...reports.values()], reviews: [...reviews.values()], shownAs, alsoRecordedAs }
}

export type TieredReview = { review: Review; tier: ReviewerTier; stopped: boolean }

// The tier a reviewer's reviews count in: whether they are a person or an
// agent. A reviewer with no row counts in the lowest tier.
export function reviewerTiers(people: readonly Reviewer[]): (reviewerId: string) => ReviewerTier {
  const tiers = new Map(people.map((p): [string, ReviewerTier] => [p.id, p.kind]))
  return (reviewerId) => tiers.get(reviewerId) ?? REVIEWER_TIERS[REVIEWER_TIERS.length - 1]
}

// Whether something a person wrote at a time has stopped counting because an
// editor deactivated them and chose so. What they wrote by then stays stopped
// after they are reactivated, unless the editor restored it; what they write
// after counts. While they are still deactivated, everything of theirs is
// stopped, whatever time it carries: that time is set by its author's browser.
export function stoppedWork(people: readonly Reviewer[]): (authorId: string, writtenAt: string) => boolean {
  const stops = new Map(
    people.flatMap((p) => (p.reviews_stopped_at ? [[p.id, { at: p.reviews_stopped_at, all: p.deactivated_at != null && p.deactivated_at <= p.reviews_stopped_at }] as const] : [])),
  )
  return (authorId, writtenAt) => {
    const stop = stops.get(authorId)
    return stop !== undefined && (stop.all || writtenAt <= stop.at)
  }
}

// Of two decisions on one pair, the one that stands over the other: the later, and by id when they carry the same time.
export const laterDecision = (a: Decision, b: Decision) => b.decided_at.localeCompare(a.decided_at) || b.id.localeCompare(a.id)

// Of the decisions made on one act and question, the one that stands: the latest whose author's work was not stopped.
export const standingAmong = (made: Decision[], isStopped: (authorId: string, writtenAt: string) => boolean): Decision | undefined =>
  [...made].sort(laterDecision).find((d) => !isStopped(d.decided_by, d.decided_at))

// One review as it counts toward the reading of an act on a question: given
// there, or given on a question under it and carried up.
type Counted = { review: Review; act_id: string; question_id: string; via: FramedQuestion | null; tier: ReviewerTier; alignment: Direction | null; weight: Weight | null; stopped: boolean }

// One editor's decision as it bears on an act and a question: made there, or
// made on a question under it and carried up. `standing` is true for the one
// the reading goes by, or each of several carried up from sub-questions.
type Decided = { decision: Decision; act_id: string; question_id: string; via: FramedQuestion | null; alignment: Direction | null; weight: Weight | null; stopped: boolean; standing: boolean }

type Summary = { alignment: Position; weight: Weight; from: 'decision' | ReviewerTier }
type ReadingGroup = { decided: Decided[]; counted: Counted[]; summary: Summary | null }

// A decision with the act it is shown on. `own` is false when it was made on an act shown as that one.
type ShownDecision = { decision: Decision; act_id: string; own: boolean }

const pairOfAct = (actId: string, questionId: string) => `${actId} ${questionId}`

// What decides each act's reading on each question, and what it comes to.
//
// An editor's decision made on the pair stands over everything else there: the
// one made on the act as shown, or else the latest. A decision that an act is
// aligned with a sub-question also stands on its parent, and so on up, until a
// question that has a decision of its own; several carried up to one question
// are averaged. The framing has already turned the sub-question to face the
// way its parent does. A decision that an act is against a sub-question says
// nothing above it, and neither does one too loose to carry. A stopped
// decision is as if it had not been made.
//
// Where no decision stands, the reviews count, by tier. A review that an act is
// aligned with a sub-question also counts above it, by the same reviewer, until
// a question they reviewed the act on directly or one an editor has decided.
// Too loose a review does not carry upward, and neither does one that does not
// count on the sub-question.
//
// Stopped rows, replaced decisions and outranked reviews stay in their group,
// so the list of who reviewed an act can show them.
function readingGroups(
  reviews: Review[],
  decisions: ShownDecision[],
  questionById: ReadonlyMap<string, FramedQuestion>,
  tierOf: (reviewerId: string) => ReviewerTier,
  isStopped: (authorId: string, writtenAt: string) => boolean,
): Map<string, ReadingGroup> {
  const madeOn = groupBy(decisions, (d) => pairOfAct(d.act_id, d.decision.question_id))
  const direct = new Map<string, Decision>()
  for (const [pair, made] of madeOn) {
    const among = (own: boolean) => standingAmong(made.filter((d) => d.own === own).map((d) => d.decision), isStopped)
    const stands = among(true) ?? among(false)
    if (stands) direct.set(pair, stands)
  }
  const decided: Decided[] = decisions.flatMap(({ decision: d, act_id }): Decided[] => {
    const own: Decided = { decision: d, act_id, question_id: d.question_id, via: null, alignment: d.alignment, weight: d.weight, stopped: isStopped(d.decided_by, d.decided_at), standing: direct.get(pairOfAct(act_id, d.question_id)) === d }
    const q = questionById.get(d.question_id)
    if (!q || !own.standing || d.alignment !== 'aligned' || !d.weight || !carriesUp(d.weight)) return [own]
    const above = questionsAbove(q, questionById)
    const decidedAt = above.findIndex((parent) => direct.has(pairOfAct(act_id, parent.id)))
    // The first question above with a decision of its own lists this one as not standing, and nothing carries past it.
    return [own, ...(decidedAt === -1 ? above : above.slice(0, decidedAt + 1)).map((parent, i) => ({ ...own, question_id: parent.id, via: q, standing: i !== decidedAt }))]
  })
  const decidedOn = groupBy(decided, (d) => pairOfAct(d.act_id, d.question_id))
  const isDecided = (pair: string) => decidedOn.get(pair)?.some((d) => d.standing) === true

  const readDirectly = new Set(reviews.map((r) => `${r.reviewer_id} ${pairOfAct(r.act_id, r.question_id)}`))
  const rank = (reviewerId: string) => REVIEWER_TIERS.indexOf(tierOf(reviewerId))
  const topRank = new Map<string, number>()
  for (const r of reviews) {
    const pair = pairOfAct(r.act_id, r.question_id)
    if (!isStopped(r.reviewer_id, r.updated_at)) topRank.set(pair, Math.min(topRank.get(pair) ?? Infinity, rank(r.reviewer_id)))
  }
  const counted = reviews.flatMap((r): Counted[] => {
    const pair = pairOfAct(r.act_id, r.question_id)
    const own: Counted = { review: r, act_id: r.act_id, question_id: r.question_id, via: null, tier: tierOf(r.reviewer_id), alignment: r.alignment, weight: r.weight, stopped: isStopped(r.reviewer_id, r.updated_at) }
    const q = questionById.get(r.question_id)
    if (!q || r.alignment !== 'aligned' || !r.weight || !carriesUp(r.weight) || isDecided(pair) || rank(r.reviewer_id) > (topRank.get(pair) ?? Infinity)) return [own]
    const above = questionsAbove(q, questionById)
    const reviewedAt = above.findIndex((parent) => readDirectly.has(`${r.reviewer_id} ${pairOfAct(r.act_id, parent.id)}`))
    const decidedAt = above.findIndex((parent) => isDecided(pairOfAct(r.act_id, parent.id)))
    // The first decided question above lists the review as not counting, and nothing carries past it.
    const reach = Math.min(reviewedAt === -1 ? above.length : reviewedAt, decidedAt === -1 ? above.length : decidedAt + 1)
    return [own, ...above.slice(0, reach).map((parent) => ({ ...own, question_id: parent.id, via: q }))]
  })
  const countedOn = groupBy(counted, (c) => pairOfAct(c.act_id, c.question_id))

  return new Map(
    [...new Set([...decidedOn.keys(), ...countedOn.keys()])].map((pair) => {
      const group = { decided: decidedOn.get(pair) ?? [], counted: countedOn.get(pair) ?? [] }
      return [pair, { ...group, summary: summaryOf(group) }]
    }),
  )
}

function summaryOf({ decided, counted }: Pick<ReadingGroup, 'decided' | 'counted'>): Summary | null {
  const standing = decided.filter((d) => d.standing)
  if (standing.length) {
    const given = standing.flatMap((d) => (d.alignment && d.weight ? [{ alignment: d.alignment, weight: d.weight }] : []))
    return given.length ? { ...average(given), from: 'decision' } : null
  }
  const summary = summarize(counted.filter((c) => !c.stopped))
  return summary && { alignment: summary.alignment, weight: summary.weight, from: summary.tier }
}

// The decisions or reviews a group's reading goes by.
const usedBy = ({ decided, counted, summary }: ReadingGroup): (Decided | Counted)[] =>
  summary?.from === 'decision' ? decided.filter((d) => d.standing) : counted.filter((c) => !c.stopped && c.tier === summary?.from && c.alignment !== null)

// What the decisions and reviews come to for each act on each question. See `readingGroups`.
export function readingsFrom(
  reviews: Review[],
  decisions: Decision[],
  questionById: ReadonlyMap<string, FramedQuestion>,
  tierOf: (reviewerId: string) => ReviewerTier,
  isStopped: (authorId: string, writtenAt: string) => boolean,
): Reading[] {
  return readingsOf(readingGroups(reviews, decisions.map((decision) => ({ decision, act_id: decision.act_id, own: true })), questionById, tierOf, isStopped))
}

function readingsOf(groups: Map<string, ReadingGroup>): Reading[] {
  return [...groups].flatMap(([id, group]): Reading[] => {
    const { summary } = group
    if (!summary) return []
    // Carried up when everything the summary went by was; named by the first such sub-question in question order.
    const used = usedBy(group)
    const via = used.every((c) => c.via) ? used.map((c) => c.via!).sort((x, y) => x.sort - y.sort || x.id.localeCompare(y.id))[0].id : null
    return [{ id, act_id: used[0].act_id, question_id: used[0].question_id, alignment: summary.alignment, weight: summary.weight, via_question_id: via }]
  })
}

// Why a review behind a reading does not count toward it: an editor stopped its
// author's reviews counting when deactivating them, an editor's decision
// stands, a higher tier has reviewed the act, or it says the act says nothing
// while others in its tier gave a reading, which leaves it out of their average.
export type NotCounted = { why: 'stopped' } | { why: 'decided' } | { why: 'outranked' } | { why: 'said_nothing' }

// One review behind a reading, as the list of who reviewed an act shows it.
export type ReviewerRow = {
  review: Review
  tier: ReviewerTier
  // The sub-question the review was given on, when it counts on this question through it.
  via: FramedQuestion | undefined
  // What it says on this question: its own answer, or what the sub-question carries up.
  alignment: Direction | null
  weight: Weight | null
  // The review this one was made by confirming. `review` is undefined once that review is removed.
  confirms: { id: string; review: Review | undefined } | null
  notCounted: NotCounted | null
}

// Why a decision on file is not the one a reading goes by: its author's work was
// stopped, a later decision replaced it, or it was made on a sub-question and
// the question has a decision of its own.
export type NotStanding = 'stopped' | 'replaced' | 'decided_here'
const notStanding = (d: Decided): NotStanding | null => (d.stopped ? 'stopped' : d.standing ? null : d.via ? 'decided_here' : 'replaced')

// One editor's decision behind a reading, as the list of who reviewed an act shows it.
export type DecisionRow = {
  decision: Decision
  // The sub-question the decision was made on, when it bears on this question through it.
  via: FramedQuestion | undefined
  alignment: Direction | null
  weight: Weight | null
  notStanding: NotStanding | null
}

// Whose word a shown reading comes from: an editor's decision or the tier of
// reviewers it was worked out in, with every decision and review of the act on
// the question, those that count first.
export type Reviewers = { from: 'decision' | ReviewerTier; decisions: DecisionRow[]; rows: ReviewerRow[] }

// A question a group is listed as speaking on covers the ones under it.
export const isUnderListed = (question: Pick<Question, 'parent_id'>, isListed: (questionId: string) => boolean) => question.parent_id !== null && isListed(question.parent_id)

// `asOf` is the day the bodies are viewed on. Seats and offices are filled by
// whoever holds them that day, so a day after a body's next term starts shows
// its incoming members and the asks put to its incoming office holders.
export function buildTracker<P extends Reviewer = Reviewer>(c: TrackerData<P>, asOf: string) {
  const deciderById = indexBy(c.deciders, (d) => d.id)
  const deciderBySlug = indexBy(c.deciders, (d) => d.slug)
  const questions = frameQuestions(c.questions)
  const questionById = indexBy(questions, (q) => q.id)
  const questionBySlug = indexBy(questions, (q) => q.slug)
  const seatById = indexBy(c.seats, (s) => s.id)
  const setPositionById = indexBy(c.setPositions, (s) => s.id)
  const sourceById = indexBy(c.sources, (s) => s.id)
  // A review the migration to decisions copied into one is left out while it is as it was copied: its row stays
  // for code deployed before then. Once its author changes it, it is their review again.
  const decidedAtById = new Map(c.decisions.map((d) => [d.id, d.decided_at]))
  const reviews = c.reviews.filter((r) => decidedAtById.get(r.id) !== r.updated_at)
  const shown = asShown({ ...c, reviews })
  // Every act on file, so a proposal or a plan can find one shown as another; a shown act as it is shown.
  const actById = indexBy([...c.acts, ...shown.acts], (a) => a.id)
  const tierOf = reviewerTiers(c.people)
  const isStoppedAt = stoppedWork(c.people)
  const isStopped = (review: Review) => isStoppedAt(review.reviewer_id, review.updated_at)
  const shownDecisions = c.decisions.map((decision): ShownDecision => {
    const act_id = shown.shownAs(decision.act_id)
    return { decision, act_id, own: act_id === decision.act_id }
  })
  const groups = readingGroups(shown.reviews, shownDecisions, questionById, tierOf, isStoppedAt)
  const readings = readingsOf(groups)
  // The decision that stands on an act as shown and a question, made there and not on a sub-question.
  const standingDecision = (actId: string, questionId: string): Decision | undefined =>
    groups.get(pairOfAct(shown.shownAs(actId), questionId))?.decided.find((d) => d.standing && !d.via)?.decision
  // What the editors' decisions come to on an act as shown and a question, made there or implied from a
  // sub-question: the one the reading shown agrees with when several are averaged. Undefined where none stands.
  const decidedAs = (actId: string, questionId: string): Pick<Decided, 'alignment' | 'weight'> | undefined => {
    const group = groups.get(pairOfAct(shown.shownAs(actId), questionId))
    const standing = group?.decided.filter((d) => d.standing) ?? []
    return standing.find((d) => d.alignment === group?.summary?.alignment) ?? standing[0]
  }
  // Why a decision is not the one its own act and question go by, or null when it is.
  const notStandingOf = (decision: Decision): NotStanding | null => {
    const made = groups.get(pairOfAct(shown.shownAs(decision.act_id), decision.question_id))?.decided.find((d) => d.decision.id === decision.id && !d.via)
    return made ? notStanding(made) : 'replaced'
  }
  // What an editor has decided of an act on a question, following same-act marks: nothing yet, a
  // reading (published), or that it says nothing there (turned down). Every "has an editor
  // checked this" question asks this.
  const editorsVerdict = (actId: string, questionId: string): 'waiting' | 'published' | 'turned_down' => {
    const stands = standingDecision(actId, questionId)
    return !stands ? 'waiting' : stands.alignment ? 'published' : 'turned_down'
  }
  // Every review of an act as shown on a question, each in its reviewer's tier, stopped or not.
  const readOn = new Set(readings.map((r) => pairOfAct(r.act_id, r.question_id)))
  const reviewsByPair = groupBy(shown.reviews, (r) => pairOfAct(r.act_id, r.question_id))
  const reviewsOn = (actId: string, questionId: string): TieredReview[] =>
    (reviewsByPair.get(pairOfAct(actId, questionId)) ?? []).map((review) => ({ review, tier: tierOf(review.reviewer_id), stopped: isStopped(review) }))
  const reviewById = indexBy(c.reviews, (r) => r.id)
  // Whose word the reading of an act on a question comes from, following same-act marks, or undefined when it has no reading.
  const reviewersOf = (actId: string, questionId: string): Reviewers | undefined => {
    const group = groups.get(pairOfAct(shown.shownAs(actId), questionId))
    if (!group?.summary) return undefined
    const from = group.summary.from
    const rows = group.counted.map(({ review, tier, via, alignment, weight, stopped }): ReviewerRow => ({
      review,
      tier,
      via: via ?? undefined,
      alignment,
      weight,
      confirms: review.based_on ? { id: review.based_on, review: reviewById.get(review.based_on) } : null,
      notCounted: stopped ? { why: 'stopped' } : from === 'decision' ? { why: 'decided' } : tier !== from ? { why: 'outranked' } : alignment === null ? { why: 'said_nothing' } : null,
    }))
    const rank = (r: ReviewerRow) => REVIEWER_TIERS.indexOf(r.tier)
    rows.sort((a, b) => Number(a.notCounted !== null) - Number(b.notCounted !== null) || rank(a) - rank(b) || a.review.created_at.localeCompare(b.review.created_at) || a.review.id.localeCompare(b.review.id))
    const decisions = group.decided
      .map((d): DecisionRow => ({ decision: d.decision, via: d.via ?? undefined, alignment: d.alignment, weight: d.weight, notStanding: notStanding(d) }))
      .sort((a, b) => Number(a.notStanding !== null) - Number(b.notStanding !== null) || laterDecision(a.decision, b.decision))
    return { from, decisions, rows }
  }
  const seatsByBody = groupBy(c.seats, (s) => s.body_id)
  const SURENESS: Record<Certainty, number> = { certain: 0, likely: 1, possible: 2 }
  // Surest first, so anything that takes the first holder takes the surest.
  const rolesInEffect = c.roles.filter((r) => inEffect(r, asOf)).sort((a, b) => SURENESS[a.certainty] - SURENESS[b.certainty])
  const rolesBySeat = groupBy(rolesInEffect, (r) => r.seat_id)
  const upcomingBySeat = groupBy(
    c.roles.filter((r) => stillAhead(r, asOf)).sort((a, b) => a.starts_on!.localeCompare(b.starts_on!) || SURENESS[a.certainty] - SURENESS[b.certainty]),
    (r) => r.seat_id,
  )
  const rolesByDecider = groupBy(rolesInEffect, (r) => r.decider_id)
  const everyRoleByDecider = groupBy(c.roles, (r) => r.decider_id)
  const officeById = indexBy(c.offices, (o) => o.id)
  const tenures: Tenure[] = c.officeHolders.flatMap((holder) => {
    const office = officeById.get(holder.office_id)
    return office ? [{ office, holder }] : []
  })
  const sittingByOffice = groupBy(
    tenures.filter((t) => inEffect(t.holder, asOf)).sort((a, b) => SURENESS[a.holder.certainty] - SURENESS[b.holder.certainty]),
    (t) => t.office.id,
  )
  const officesOf = groupBy(c.questionOffices, (l) => l.question_id)
  // Newest first, and an act with no date yet after every dated one.
  const newestFirst = (a: Act, b: Act) => (b.occurred_on ?? '').localeCompare(a.occurred_on ?? '') || a.id.localeCompare(b.id)
  const actsByDecider = groupBy([...shown.acts].sort(newestFirst), (a) => a.decider_id)
  const reportsByAct = groupBy(shown.reports, (r) => r.act_id)
  const sameActsOf = groupBy(c.sameActs, (s) => s.same_as_id)
  // The rows as stored, for what a proposal put forward.
  const storedReport = new Map(c.reports.map((r) => [`${r.source_id} ${r.act_id}`, r]))
  const storedReview = new Map(c.reviews.map((r) => [`${r.reviewer_id} ${r.act_id} ${r.question_id}`, r]))
  const reportIn = (sourceId: string, actId: string) => storedReport.get(`${sourceId} ${actId}`)
  // Reviews by the shared editors' account are readings from before reviews had authors, so they name no sender.
  const writtenWith = new Map(reviews.filter((r) => r.reviewer_id !== EDITORS_ID).map((r) => [`${r.act_id} ${r.created_at}`, r.reviewer_id]))
  const storedReportById = indexBy(c.reports, (r) => r.id)
  // Who sent a report in, where the record tells: an act that comes in is written at one time with its report and the sender's review.
  const senderOf = (reportId: string): Sender | undefined => {
    const report = storedReportById.get(reportId)
    const id = report && writtenWith.get(`${report.act_id} ${report.created_at}`)
    return id ? { id, tier: tierOf(id) } : undefined
  }
  const reviewBy = (reviewerId: string, actId: string, questionId: string) => storedReview.get(`${reviewerId} ${actId} ${questionId}`)
  const namedIn = groupBy(c.questionDeciders, (l) => l.question_id)

  const bodyById = indexBy(c.bodies, (b) => b.id)
  const bodyBySlug = indexBy(c.bodies, (b) => b.slug)
  const bodiesInOrder = [...c.bodies].sort((a, b) => Number(a.is_demo) - Number(b.is_demo) || a.sort - b.sort)
  const alsoPutTo = groupBy(c.questionBodies, (l) => l.question_id)
  // Every body a question is put to, the one it is listed under first.
  const bodyIdsOf = (question: Question): string[] => [question.body_id, ...(alsoPutTo.get(question.id) ?? []).map((l) => l.body_id).filter((id) => id !== question.body_id)]
  const bodiesOf = (question: Question): Body[] => bodyIdsOf(question).flatMap((id) => bodyById.get(id) ?? [])
  const appliesIn = (question: Question, bodyId: string) => bodyIdsOf(question).includes(bodyId)
  // The questions listed under a body. An archived one is left out, and is still found by its address.
  const questionsIn = (bodyId: string): FramedQuestion[] => questions.filter((q) => !q.parent_id && q.archived_at === null && appliesIn(q, bodyId)).sort((a, b) => a.sort - b.sort)

  const isAsk = (question: Question) => namedIn.has(question.id) || officesOf.has(question.id)
  const isOpen = (question: Question) => isOpenOn(question, asOf)
  const byOpenThenSort = (a: Question, b: Question) => Number(!isOpen(a)) - Number(!isOpen(b)) || a.sort - b.sort
  const children = questions.filter((q) => q.parent_id)
  // Sub-questions put to the whole body or chamber, and those put to named people.
  const measuresOf = groupBy(
    children.filter((q) => !isAsk(q)).sort((a, b) => a.sort - b.sort),
    (q) => q.parent_id!,
  )
  const asksOf = groupBy(
    children.filter(isAsk).sort(byOpenThenSort),
    (q) => q.parent_id!,
  )

  // Every source that reports an act, the record of the act itself first.
  const reportsOf = (act: Act): { report: Report; source: Source }[] =>
    (reportsByAct.get(act.id) ?? [])
      .map((report) => ({ report, source: sourceById.get(report.source_id) }))
      .filter((r): r is { report: Report; source: Source } => r.source !== undefined)
      .sort((a, b) => Number(b.source.id === act.primary_source_id) - Number(a.source.id === act.primary_source_id) || a.report.created_at.localeCompare(b.report.created_at))

  // Measures and asks alike: every question directly under this one.
  const subQuestionsOf = (questionId: string): FramedQuestion[] => [...(measuresOf.get(questionId) ?? []), ...(asksOf.get(questionId) ?? [])]

  // One act as it bears on one question, by the rules for what lapses and what binds.
  const entryOf = (act: Act, reading: Reading): RecordEntry => {
    const question = questionById.get(reading.question_id)
    const via = reading.via_question_id ? questionById.get(reading.via_question_id) : undefined
    // A closed question is read as it stood when it closed, so its page keeps
    // showing who had signed on. An open one is read on the day viewed.
    const day = question && !isOpen(question) && question.closed_on ? question.closed_on : asOf
    const lapse =
      act.kind !== 'commits' ? null : act.withdrawn_on && act.withdrawn_on <= day ? ('withdrawn' as const) : via && !isOpenOn(via, day) ? ('closed' as const) : null
    // An act with no date yet binds them on nothing until it is dated.
    const onRecord = act.occurred_on !== null && reading.weight === 'concrete' && (act.kind === 'does' || (act.kind === 'commits' && lapse === null))
    const checked = editorsVerdict(act.id, via?.id ?? reading.question_id) === 'published'
    return { act, reading, via, reports: reportsOf(act), lapse, checked, onRecord }
  }

  const entriesByPair = new Map<string, RecordEntry[]>()
  for (const reading of readings) {
    const act = actById.get(reading.act_id)
    if (!act) continue
    const entry = entryOf(act, reading)
    const key = pairId(reading.question_id, act.decider_id)
    const list = entriesByPair.get(key)
    if (list) list.push(entry)
    else entriesByPair.set(key, [entry])
  }
  for (const list of entriesByPair.values()) list.sort((a, b) => newestFirst(a.act, b.act))

  // A decider's record on a question is the readings on that question alone. A
  // reading on a sub-question appears here only if it was also written here.
  const recordFor = (question: Question, deciderId: string): RecordEntry[] => entriesByPair.get(pairId(question.id, deciderId)) ?? []
  // Someone's acts that were reviewed on a question, or on a step under it, and
  // left off their record there because the reviews that count say they say
  // nothing. Where an editor decided so, it is settled and not listed.
  const saidNothingOn = (question: FramedQuestion, deciderId: string): { act: Act; question: FramedQuestion }[] => {
    const onRecord = new Set(recordFor(question, deciderId).map((e) => e.act.id))
    return (actsByDecider.get(deciderId) ?? []).flatMap((act) => {
      if (onRecord.has(act.id)) return []
      const on = [question, ...subQuestionsOf(question.id)].find((q) => {
        const counting = reviewsOn(act.id, q.id).filter((r) => !r.stopped)
        return counting.length > 0 && !readOn.has(pairOfAct(act.id, q.id)) && editorsVerdict(act.id, q.id) === 'waiting'
      })
      return on ? [{ act, question: on }] : []
    })
  }

  const agreed = (entries: RecordEntry[]): Standing => {
    const alignments = new Set(entries.map((e) => e.reading.alignment))
    return alignments.size === 0 ? 'unknown' : alignments.size === 1 ? [...alignments][0] : 'mixed'
  }

  // An act with no date yet is shown on the record and counts toward nothing until it is dated.
  const dated = (record: RecordEntry[]) => record.filter((e): e is RecordEntry & { act: Act & { occurred_on: string } } => e.act.occurred_on !== null)

  // What a record works out to on a position question. A commitment on a measure that has closed still counts:
  // it is dated history of where they stood. Only a withdrawn one does not.
  const calculate = (record: RecordEntry[]): Standing =>
    calculatePosition(dated(record).map((e) => ({ alignment: e.reading.alignment, weight: e.reading.weight, occurred_on: e.act.occurred_on, inForce: e.lapse !== 'withdrawn' }))) ?? 'unknown'

  // Where someone is listed. On a formal-act question that is read off the
  // acts that bind them there and still hold, so a withdrawn cosponsorship is
  // "has not" from the day it is withdrawn, and nobody sets it by hand.
  // Anywhere else it is what their record works out to, unless editors have
  // set a position, which is shown instead. `extra` is a record entry not on
  // file yet, to see where publishing it would leave them.
  function listingFor(question: Question, deciderId: string, extra: RecordEntry[] = [], without: readonly string[] = []): Listing {
    // An extra entry for an act already on the record takes its place there. Acts in `without` are left out.
    const replaced = new Set([...extra.map((e) => e.act.id), ...without])
    const record = [...recordFor(question, deciderId).filter((e) => !replaced.has(e.act.id)), ...extra]
    if (question.kind === 'formal_act') {
      const standing = agreed(record.filter((e) => e.onRecord))
      return { standing, calculated: standing, set: undefined }
    }
    const calculated = calculate(record)
    const set = setPositionById.get(pairId(question.id, deciderId))
    return { standing: set?.alignment ?? calculated, calculated, set }
  }
  const standingFor = (question: Question, deciderId: string): Standing => listingFor(question, deciderId).standing

  // The position editors set for someone, when a reading sits across from it.
  const acrossFor = (question: Question, deciderId: string, reading: Position): SetPosition | undefined => {
    const set = listingFor(question, deciderId).set
    return set && isAcross(set.alignment, reading) ? set : undefined
  }

  // The question a sub-question sits under, or the question itself.
  const rootOf = (question: FramedQuestion): FramedQuestion => (question.parent_id && questionById.get(question.parent_id)) || question
  // Whether lists of questions show it, and whether it takes evidence. A closed question does both. An archived one does
  // neither, and nor does one under a question that is closed or archived.
  const isListed = (question: FramedQuestion) => takesEvidenceOn(question, rootOf(question), asOf)

  // Whether a seat is one a question is put to: in one of its bodies, and in its chamber if it names one.
  const seatsPutTo = (question: Question) => {
    const bodies = new Set(bodyIdsOf(question))
    return (seat: Seat) => bodies.has(seat.body_id) && (!question.chamber || seat.chamber === question.chamber)
  }

  // Everyone with a claim, past or to come, on a seat the question is put to.
  function rosterOf(question: Question): Decider[] {
    const seated = new Map<string, Decider>()
    const putTo = seatsPutTo(question)
    for (const role of c.roles) {
      const seat = seatById.get(role.seat_id)
      const decider = deciderById.get(role.decider_id)
      if (decider && seat && putTo(seat)) seated.set(decider.id, decider)
    }
    return [...seated.values()].sort((a, b) => a.sort_name.localeCompare(b.sort_name))
  }

  // Claims on a seat or an office in the order they count: held on the day
  // viewed, surest first; then to come, soonest first; then ended, latest first.
  type Dated = { starts_on: string | null; ends_on: string | null; certainty: Certainty }
  const stage = (r: Dated) => (inEffect(r, asOf) ? 0 : stillAhead(r, asOf) ? 1 : 2)
  const byClaim = (a: Dated, b: Dated) =>
    stage(a) - stage(b) ||
    (stage(a) === 0
      ? SURENESS[a.certainty] - SURENESS[b.certainty]
      : stage(a) === 1
        ? a.starts_on!.localeCompare(b.starts_on!) || SURENESS[a.certainty] - SURENESS[b.certainty]
        : (b.ends_on ?? '').localeCompare(a.ends_on ?? ''))

  // Someone's claims on the seats a question is put to, the one that counts
  // first. Among equals, the body the question is listed under first.
  function claimsOn(question: Question, deciderId: string): Role[] {
    const order = bodyIdsOf(question)
    const bodyRank = (r: Role) => order.indexOf(seatById.get(r.seat_id)!.body_id)
    const putTo = seatsPutTo(question)
    return (everyRoleByDecider.get(deciderId) ?? [])
      .filter((r) => {
        const seat = seatById.get(r.seat_id)
        return seat !== undefined && putTo(seat)
      })
      .sort((a, b) => byClaim(a, b) || bodyRank(a) - bodyRank(b))
  }

  const partyKey = (bodyId: string | null, affiliation: string | null) => `party ${bodyId} ${affiliation}`
  const blocById = indexBy(c.blocs, (b) => b.id)
  const blocsByMember = groupBy(c.blocMembers, (m) => m.decider_id)
  const speakersByGroup = groupBy(c.groupSpeakers, (s) => (s.bloc_id !== null ? `bloc ${s.bloc_id}` : partyKey(s.body_id, s.affiliation)))
  const questionsByGroup = groupBy(c.blocQuestions, (l) => `bloc ${l.bloc_id}`)
  // A group with no questions listed, as a party never has, speaks on every one.
  const speaksOn = (group: SpokenFor, question: Question) => {
    const listed = questionsByGroup.get(group.key)
    if (!listed) return true
    const isListed = (id: string) => listed.some((l) => l.question_id === id)
    return isListed(question.id) || isUnderListed(question, isListed)
  }

  // The parties and blocs someone is in through the seats they hold that a question is put to.
  function groupsOf(question: Question, deciderId: string): SpokenFor[] {
    const held = claimsOn(question, deciderId).filter((r) => holdsOn(r, asOf))
    const groups = new Map<string, SpokenFor>()
    const heldIn = new Set<string>()
    for (const { seat_id, affiliation } of held) {
      const bodyId = seatById.get(seat_id)!.body_id
      heldIn.add(bodyId)
      const key = partyKey(bodyId, affiliation)
      if (isParty(affiliation)) groups.set(key, { key, kind: 'party', name: affiliation })
    }
    for (const { bloc_id } of blocsByMember.get(deciderId) ?? []) {
      const bloc = blocById.get(bloc_id)
      if (bloc && heldIn.has(bloc.body_id)) groups.set(`bloc ${bloc.id}`, { key: `bloc ${bloc.id}`, kind: 'bloc', name: bloc.name })
    }
    return [...groups.values()]
  }

  // A speaker's own position on a question and the act it rests on most: the
  // weightiest, then the newest. Only acts the editors have published count,
  // since one claim about a speaker reaches everyone they speak for. Someone
  // else's account of a speaker is not the speaker speaking.
  const speakerPositions = new Map<string, Pick<PresumedFrom, 'alignment' | 'entry'> | null>()
  function speakerPosition(question: Question, deciderId: string) {
    const key = pairId(question.id, deciderId)
    const known = speakerPositions.get(key)
    if (known !== undefined) return known
    const own = recordFor(question, deciderId).filter((e) => e.checked && e.reading.weight !== 'presumed')
    const set = setPositionById.get(key)
    const alignment = set?.alignment ?? calculate(own)
    const basis = dated(own).filter((e) => e.lapse !== 'withdrawn' && (!set || sideOf(e.reading.alignment) === sideOf(set.alignment)))
    const entry = basis.reduce<RecordEntry | undefined>((best, e) => (best && WEIGHTS.indexOf(best.reading.weight) >= WEIGHTS.indexOf(e.reading.weight) ? best : e), undefined)
    const found = alignment === 'unknown' ? null : { alignment, entry }
    speakerPositions.set(key, found)
    return found
  }

  // Whether anyone can be presumed to stand somewhere on a question. Not on one
  // about a thing each person has or has not done, nor on an ask, which is put
  // to one person about what they will do.
  const takesPresumption = (question: Question) => question.kind === 'position' && !isAsk(question)

  // Where someone is presumed to stand on a question. Anything of their own on
  // it, dated or not, rules a presumption out. As with any reading, a speaker's
  // position on a question says nothing about the questions under it.
  function presumedFor(question: Question, deciderId: string): Presumption | undefined {
    if (c.groupSpeakers.length === 0 || !takesPresumption(question) || recordFor(question, deciderId).length > 0 || setPositionById.has(pairId(question.id, deciderId))) return undefined
    const from = groupsOf(question, deciderId).filter((group) => speaksOn(group, question)).flatMap((group) =>
      (speakersByGroup.get(group.key) ?? []).flatMap((s): PresumedFrom[] => {
        const speaker = deciderById.get(s.decider_id)
        const found = speaker && speakerPosition(question, speaker.id)
        return found ? [{ speaker, group, ...found }] : []
      }),
    )
    if (from.length === 0) return undefined
    const alignments = from.map((f) => f.alignment)
    return { alignment: new Set(alignments.map(sideOf)).size > 1 ? null : together(alignments), from }
  }

  // Every seat and office someone has a claim on, past, present or to come, by
  // body. A role held at large belongs to no body and is listed apart.
  function seatsAndOfficesOf(deciderId: string) {
    const seats = (everyRoleByDecider.get(deciderId) ?? []).flatMap((role) => {
      const seat = seatById.get(role.seat_id)
      return seat ? [{ role, seat }] : []
    })
    const offices = tenures.filter((t) => t.holder.decider_id === deciderId).sort((a, b) => byClaim(a.holder, b.holder) || a.office.sort - b.office.sort)
    return {
      bodies: bodiesInOrder.flatMap((body) => {
        const here = seats.filter((s) => s.seat.body_id === body.id).sort((a, b) => byClaim(a.role, b.role))
        const held = offices.filter((t) => t.office.body_id === body.id)
        return here.length + held.length > 0 ? [{ body, seats: here, offices: held }] : []
      }),
      atLarge: offices.filter((t) => t.office.body_id === null),
    }
  }

  // The questions an act on this one may also be read on: its smaller steps,
  // the fuller proposal it is a step of, and its neighbours.
  const relationsFrom = groupBy(c.questionRelations, (r) => r.question_id)
  const relationsTo = groupBy(c.questionRelations, (r) => r.related_id)
  function relatedTo(question: Question): RelatedQuestion[] {
    const out: (RelatedQuestion & { sort: number })[] = []
    for (const r of relationsFrom.get(question.id) ?? []) {
      const other = questionById.get(r.related_id)
      if (other) out.push({ question: other, kind: r.kind, sort: r.sort })
    }
    for (const r of relationsTo.get(question.id) ?? []) {
      const other = questionById.get(r.question_id)
      if (other) out.push({ question: other, kind: r.kind === 'smaller_step' ? 'fuller_proposal' : 'related', sort: r.sort })
    }
    const ORDER = { smaller_step: 0, fuller_proposal: 1, related: 2 }
    return out.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.sort - b.sort).map(({ sort: _, ...r }) => r)
  }

  function contender(question: Question, role: Role): Contender | undefined {
    const decider = deciderById.get(role.decider_id)
    if (!decider) return undefined
    const record = recordFor(question, decider.id)
    const footing = footingOf(
      dated(record).map((e) => ({ occurred_on: e.act.occurred_on, onRecord: e.onRecord })),
      new Date(asOf),
    )
    return { decider, role, ...listingFor(question, decider.id), record, footing, presumed: presumedFor(question, decider.id) }
  }

  // The offices an ask is put to, each with whoever sits in it on the day viewed.
  const sittingFor = (ask: Question): Tenure[] =>
    (officesOf.get(ask.id) ?? [])
      .flatMap((l) => sittingByOffice.get(l.office_id) ?? [])
      .sort((a, b) => a.office.sort - b.office.sort || SURENESS[a.holder.certainty] - SURENESS[b.holder.certainty])

  const appliesTo = (question: Question, deciderId: string) =>
    !isAsk(question) || (namedIn.get(question.id) ?? []).some((l) => l.decider_id === deciderId) || sittingFor(question).some((t) => t.holder.decider_id === deciderId)

  // Every stretch, past or to come, in which this person holds an office the
  // ask is put to. Their record on the ask stays theirs outside those dates.
  const tenuresOn = (ask: Question, deciderId: string): Tenure[] => {
    const asked = new Set((officesOf.get(ask.id) ?? []).map((l) => l.office_id))
    return tenures.filter((t) => t.holder.decider_id === deciderId && asked.has(t.office.id))
  }

  // Whether an act by this person can bear on the question: they have a claim,
  // past or to come, on a seat it is put to, and an ask is theirs by name or
  // through an office they have held or will hold.
  const isPutTo = (question: Question, deciderId: string) => claimsOn(question, deciderId).length > 0 && (appliesTo(question, deciderId) || tenuresOn(question, deciderId).length > 0)

  // The roles someone holds on the day viewed that count in this body: its own
  // offices, and any role they hold at large.
  const tenuresHeldBy = (deciderId: string, bodyId: string): Tenure[] =>
    tenures.filter((t) => t.holder.decider_id === deciderId && inEffect(t.holder, asOf) && (t.office.body_id === null || t.office.body_id === bodyId))

  const measuresIn = (question: Question, bodyId: string): FramedQuestion[] => (measuresOf.get(question.id) ?? []).filter((m) => appliesIn(m, bodyId))

  // A question put to several bodies has one board per body. Left out, the
  // body is the one the question is listed under.
  function board(question: Question, bodyId: string = question.body_id): SeatRow[] {
    const seats = (seatsByBody.get(bodyId) ?? []).filter((s) => !question.chamber || s.chamber === question.chamber)
    return seats
      .map((seat) => {
        const present = (roles: Role[] | undefined) =>
          (roles ?? [])
            .filter((r) => appliesTo(question, r.decider_id))
            .map((r) => contender(question, r))
            .filter((x) => x !== undefined)
        const holders = present(rolesBySeat.get(seat.id))
        const incumbent = holders.find((x) => x.role.certainty !== 'possible')
        return { seat, incumbent, alternates: holders.filter((x) => x !== incumbent), upcoming: present(upcomingBySeat.get(seat.id)) }
      })
      .filter((row) => !isAsk(question) || row.incumbent || row.alternates.length > 0 || row.upcoming.length > 0)
  }

  // The seat someone holds, on the day viewed, in a body the question is put
  // to: the body named if they sit there, else another. Someone who has left,
  // or has not arrived, still resolves to their seat so their page and record
  // stay reachable.
  function roleIn(question: Question, deciderId: string, bodyId?: string): Role | undefined {
    const order = bodyIdsOf(question)
    if (bodyId) order.sort((a, b) => Number(b === bodyId) - Number(a === bodyId))
    const pick = (roles: Role[]) => order.map((id) => roles.find((r) => seatById.get(r.seat_id)?.body_id === id)).find((r) => r !== undefined)
    return pick(rolesByDecider.get(deciderId) ?? []) ?? pick(everyRoleByDecider.get(deciderId) ?? [])
  }

  // Someone an ask is put to appears in a body only if they have a seat in it.
  function keyPerson(ask: FramedQuestion, bodyId: string, deciderId: string, key: string, roleLabel: string | null, certainty: Certainty = 'certain'): KeyPerson[] {
    const role = roleIn(ask, deciderId, bodyId)
    const seat = role && seatById.get(role.seat_id)
    const person = role && contender(ask, role)
    return person && seat?.body_id === bodyId ? [{ ask, key, roleLabel, certainty, contender: person, seat }] : []
  }

  // The people an ask is put to on the day viewed: office holders, then anyone named.
  function peopleOf(ask: FramedQuestion, bodyId: string = ask.body_id): KeyPerson[] {
    return [
      ...sittingFor(ask).flatMap((t) => keyPerson(ask, bodyId, t.holder.decider_id, `${ask.id}:${t.holder.id}`, t.office.label, t.holder.certainty)),
      ...(namedIn.get(ask.id) ?? []).flatMap((l) => keyPerson(ask, bodyId, l.decider_id, l.id, l.role_label)),
    ]
  }

  // Everyone with an ask under this question, open asks first.
  const keyPeople = (question: Question, bodyId: string = question.body_id): KeyPerson[] =>
    (asksOf.get(question.id) ?? []).filter((a) => appliesIn(a, bodyId)).flatMap((a) => peopleOf(a, bodyId))

  // One entry per ask, the first way it reaches them: someone can be asked it through an office and by name.
  const asksFor = (question: Question, deciderId: string, bodyId: string = question.body_id): KeyPerson[] => {
    const theirs = keyPeople(question, bodyId).filter((k) => k.contender.decider.id === deciderId)
    return theirs.filter((k, i) => theirs.findIndex((other) => other.ask.id === k.ask.id) === i)
  }

  // The questions near this one that are put to this person, open or closed:
  // the rest of its family, then the questions linked to it.
  function nearbyFor(question: FramedQuestion, deciderId: string, bodyId?: string): NearbyQuestion[] {
    const root = rootOf(question)
    const role = roleIn(root, deciderId, bodyId)
    const chamber = role && seatById.get(role.seat_id)?.chamber
    const family: NearbyQuestion[] = [
      { question: root, kind: 'main_question' },
      ...(measuresOf.get(root.id) ?? []).filter((m) => !m.chamber || m.chamber === chamber).map((m) => ({ question: m, kind: 'measure' as const })),
      ...asksFor(root, deciderId, bodyId).map((k) => ({ question: k.ask, kind: 'ask' as const })),
    ]
    const seen = new Set([question.id])
    return [...family, ...relatedTo(root), ...relatedTo(question)].filter((c) => {
      if (seen.has(c.question.id) || !appliesTo(c.question, deciderId)) return false
      seen.add(c.question.id)
      return true
    })
  }

  const nearbyStandings = (question: FramedQuestion, deciderId: string, bodyId?: string): NearbyStanding[] =>
    nearbyFor(question, deciderId, bodyId)
      .filter((c) => isListed(c.question))
      .map((c) => ({ question: c.question, standing: standingFor(c.question, deciderId) }))
      .filter((n) => n.standing !== 'unknown')

  // Every question put to one person, across bodies. Each is listed once,
  // under the body of the seat that puts it to them, as `claimsOn` picks it.
  // Archived questions are left out, as they are from the lists of questions.
  function questionsOf(deciderId: string) {
    const current = new Map<string, (PutTo & { under: PutTo[] })[]>()
    const former: (PutTo & { parent?: FramedQuestion })[] = []
    const topLevel = questions.filter((q) => !q.parent_id && q.archived_at === null).sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id))
    for (const question of topLevel) {
      const [role] = claimsOn(question, deciderId)
      const seat = role && seatById.get(role.seat_id)
      const body = seat && bodyById.get(seat.body_id)
      if (!role || !seat || !body) continue
      const closedBeforeThem = (q: Question) => role.starts_on !== null && !isOpenOn(q, role.starts_on)
      const person = !closedBeforeThem(question) && contender(question, role)
      if (!person) continue
      const putTo: PutTo = { question, body, contender: person, roleLabel: null, claim: role }
      const asked = asksFor(question, deciderId, body.id)
      const askedOf = (k: KeyPerson): PutTo => ({ ...putTo, question: k.ask, contender: k.contender, roleLabel: k.roleLabel, claim: { starts_on: null, ends_on: null, certainty: k.certainty } })
      if (!(inEffect(role, asOf) || stillAhead(role, asOf)) || !isOpen(question)) {
        former.push(putTo)
        // An open ask still put to them, by name or through an office they still hold, stays listed with its question.
        if (isOpen(question)) for (const k of asked) if (isListed(k.ask)) former.push({ ...askedOf(k), parent: question })
        continue
      }

      const under: PutTo[] = []
      const place = (sub: PutTo) => {
        if (!isListed(sub.question)) return
        if (isOpen(sub.question)) under.push(sub)
        else if (!closedBeforeThem(sub.question)) former.push({ ...sub, parent: question })
      }
      for (const measure of measuresIn(question, body.id)) if (seatsPutTo(measure)(seat)) place({ ...putTo, question: measure, contender: contender(measure, role)! })
      for (const k of asked) place(askedOf(k))
      // An ask of an office they will hold later, or held before.
      const askedNow = new Set(asked.map((k) => k.ask.id))
      for (const ask of asksOf.get(question.id) ?? []) {
        if (askedNow.has(ask.id) || !appliesIn(ask, body.id) || !isListed(ask)) continue
        const held = tenuresOn(ask, deciderId).sort((a, b) => byClaim(a.holder, b.holder))
        const ahead = held.find((t) => stillAhead(t.holder, asOf))
        const last = held.find((t) => t.holder.ends_on !== null && t.holder.ends_on <= asOf)
        const through = (t: Tenure): PutTo => ({ ...putTo, question: ask, contender: contender(ask, role)!, roleLabel: t.office.label, claim: t.holder })
        if (ahead && isOpen(ask)) under.push(through(ahead))
        else if (last) former.push({ ...through(last), parent: question })
      }

      const list = current.get(body.id)
      if (list) list.push({ ...putTo, under })
      else current.set(body.id, [{ ...putTo, under }])
    }
    const bodyRank = (b: Body) => bodiesInOrder.indexOf(b)
    return {
      current: bodiesInOrder.flatMap((body) => {
        const questions = current.get(body.id)
        return questions ? [{ body, questions }] : []
      }),
      former: former.sort((a, b) => bodyRank(a.body) - bodyRank(b.body)),
    }
  }

  // Someone's acts, newest first, each with its readings on every question,
  // the question it is read on directly before any it counts on through a sub-question.
  function latestActsOf(deciderId: string) {
    const entries = questions.flatMap((question) => recordFor(question, deciderId).map((entry) => ({ ...entry, question })))
    return [...groupBy(entries, (e) => e.act.id).values()]
      .map((readings) => ({
        act: readings[0].act,
        entries: readings.sort((a, b) => Number(a.via !== undefined) - Number(b.via !== undefined) || a.question.sort - b.question.sort || a.question.id.localeCompare(b.question.id)),
      }))
      .sort((a, b) => newestFirst(a.act, b.act))
  }

  return {
    ...c,
    questions,
    reviews,
    readings,
    shownReports: shown.reports,
    shownAs: shown.shownAs,
    sameActsOf,
    reportIn,
    reviewBy,
    senderOf,
    reviewsOn,
    reviewersOf,
    isStopped,
    saidNothingOn,
    editorsVerdict,
    decidedAs,
    notStandingOf,
    deciderById,
    deciderBySlug,
    questionById,
    questionBySlug,
    seatById,
    seatsByBody,
    setPositionById,
    sourceById,
    actById,
    actsByDecider,
    rolesBySeat,
    rolesByDecider,
    measuresOf,
    asksOf,
    isAsk,
    takesPresumption,
    appliesTo,
    isPutTo,
    tenuresOn,
    tenuresHeldBy,
    bodyById,
    bodyBySlug,
    bodiesInOrder,
    bodiesOf,
    subQuestionsOf,
    appliesIn,
    questionsIn,
    measuresIn,
    asOf,
    upcomingBySeat,
    sittingByOffice,
    everyRoleByDecider,
    recordFor,
    standingFor,
    listingFor,
    acrossFor,
    presumedFor,
    entryOf,
    rootOf,
    isListed,
    rosterOf,
    relatedTo,
    nearbyFor,
    nearbyStandings,
    isOpen,
    contender,
    board,
    roleIn,
    peopleOf,
    keyPeople,
    asksFor,
    seatsAndOfficesOf,
    questionsOf,
    latestActsOf,
  }
}

export type Tracker<P extends Reviewer = Reviewer> = ReturnType<typeof buildTracker<P>>
