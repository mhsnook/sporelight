import type { Act, Bloc, BlocMember, BlocQuestion, Body, Decider, Direction, GroupSpeaker, Office, OfficeHolder, Person, Position, Question, QuestionBody, QuestionDecider, QuestionOffice, QuestionRelation, Reading, Report, Review, Role, SameAct, Seat, SetPosition, Source, Weight } from '../../shared/schema.ts'
import { WEIGHTS, carriesUp, holdsOn, inEffect, isOpenOn, isParty, pairId, stillAhead, type Certainty } from '../../shared/schema.ts'
import { REVIEWER_TIERS, calculatePosition, footingOf, isAcross, sideOf, summarize, together, type Footing, type ReviewerTier } from '../../shared/standing.ts'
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
  // The editors have reviewed the act, on this question or on the sub-question it was read through, and it is published. See `editorsVerdict`.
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
export type Reviewer = Pick<Person, 'id' | 'role' | 'kind' | 'deactivated_at' | 'reviews_stopped_at'>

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
  sameActs: SameAct[]
  blocs: Bloc[]
  blocMembers: BlocMember[]
  blocQuestions: BlocQuestion[]
  groupSpeakers: GroupSpeaker[]
  // Who wrote each review, for the tier it counts in.
  people: P[]
}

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

// The tier a reviewer's reviews count in, from their row: an editor's role, then
// whether they are an agent. A reviewer with no row counts in the lowest tier.
export function reviewerTiers(people: readonly Reviewer[]): (reviewerId: string) => ReviewerTier {
  const tiers = new Map(people.map((p): [string, ReviewerTier] => [p.id, p.role === 'editor' ? 'editor' : p.kind]))
  return (reviewerId) => tiers.get(reviewerId) ?? REVIEWER_TIERS[REVIEWER_TIERS.length - 1]
}

// Whether a review has stopped counting because an editor deactivated its
// author and chose so. Reviews written by then stay stopped after the author is
// reactivated, unless the editor restored them; ones written after count. While
// the author is still deactivated, every review of theirs is stopped, whatever
// time it carries: a review's time is set by its author's browser.
export function stoppedReviews(people: readonly Reviewer[]): (review: Review) => boolean {
  const stops = new Map(
    people.flatMap((p) => (p.reviews_stopped_at ? [[p.id, { at: p.reviews_stopped_at, all: p.deactivated_at != null && p.deactivated_at <= p.reviews_stopped_at }] as const] : [])),
  )
  return (review) => {
    const stop = stops.get(review.reviewer_id)
    return stop !== undefined && (stop.all || review.updated_at <= stop.at)
  }
}

// One review as it counts toward the reading of an act on a question: given
// there, or given on a question under it and carried up.
type Counted = { review: Review; act_id: string; question_id: string; via: FramedQuestion | null; tier: ReviewerTier; alignment: Direction | null; weight: Weight | null; stopped: boolean }
type ReadingGroup = { counted: Counted[]; summary: ReturnType<typeof summarize> }

// The reviews that count toward each act's reading on each question, and what
// they come to. A review that an act is aligned with a sub-question also counts
// as aligned with its parent, and so on up, by the same reviewer, until a
// question they reviewed the act on directly. The framing has already turned
// the sub-question to face the way its parent does. Being against a
// sub-question says nothing above it. Too loose a review does not carry upward,
// and neither does one outranked on the sub-question, where it does not count either.
// A stopped review stays in its group, so the list of reviews shows it, and is
// left out of what the group comes to.
function readingGroups(reviews: Review[], questionById: ReadonlyMap<string, FramedQuestion>, tierOf: (reviewerId: string) => ReviewerTier, isStopped: (review: Review) => boolean): Map<string, ReadingGroup> {
  const readDirectly = new Set(reviews.map((r) => `${r.reviewer_id} ${r.act_id} ${r.question_id}`))
  const rank = (reviewerId: string) => REVIEWER_TIERS.indexOf(tierOf(reviewerId))
  const topRank = new Map<string, number>()
  for (const r of reviews) if (!isStopped(r)) topRank.set(`${r.act_id} ${r.question_id}`, Math.min(topRank.get(`${r.act_id} ${r.question_id}`) ?? Infinity, rank(r.reviewer_id)))
  const counted = reviews.flatMap((r): Counted[] => {
    const tier = tierOf(r.reviewer_id)
    const own: Counted = { review: r, act_id: r.act_id, question_id: r.question_id, via: null, tier, alignment: r.alignment, weight: r.weight, stopped: isStopped(r) }
    const q = questionById.get(r.question_id)
    if (!q || r.alignment !== 'aligned' || !r.weight || !carriesUp(r.weight) || rank(r.reviewer_id) > (topRank.get(`${r.act_id} ${r.question_id}`) ?? Infinity)) return [own]
    const above = questionsAbove(q, questionById)
    const direct = above.findIndex((parent) => readDirectly.has(`${r.reviewer_id} ${r.act_id} ${parent.id}`))
    return [own, ...(direct === -1 ? above : above.slice(0, direct)).map((parent) => ({ ...own, question_id: parent.id, via: q }))]
  })
  return new Map([...groupBy(counted, (c) => `${c.act_id} ${c.question_id}`)].map(([id, group]) => [id, { counted: group, summary: summarize(group.filter((c) => !c.stopped)) }]))
}

// What the reviews come to for each act on each question. See `readingGroups`.
export function readingsFrom(reviews: Review[], questionById: ReadonlyMap<string, FramedQuestion>, tierOf: (reviewerId: string) => ReviewerTier, isStopped: (review: Review) => boolean): Reading[] {
  return readingsOf(readingGroups(reviews, questionById, tierOf, isStopped))
}

function readingsOf(groups: Map<string, ReadingGroup>): Reading[] {
  return [...groups].flatMap(([id, { counted: group, summary }]): Reading[] => {
    if (!summary) return []
    // Carried up when everything the summary went by was; named by the first such sub-question in question order.
    const used = group.filter((c) => !c.stopped && c.tier === summary.tier && c.alignment !== null)
    const via = used.every((c) => c.via) ? used.map((c) => c.via!).sort((x, y) => x.sort - y.sort || x.id.localeCompare(y.id))[0].id : null
    return [{ id, act_id: group[0].act_id, question_id: group[0].question_id, alignment: summary.alignment, weight: summary.weight, via_question_id: via }]
  })
}

// Why a review behind a reading does not count toward it: an editor stopped its
// author's reviews counting when deactivating them, a higher tier has reviewed
// the act, or it says the act says nothing while others in its tier gave a
// reading, which leaves it out of their average.
export type NotCounted = { why: 'stopped' } | { why: 'outranked'; by: ReviewerTier } | { why: 'said_nothing' }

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

// Whose reviews a shown reading comes from: the tier it was worked out in, and
// every review of the act on the question, those that count first.
export type Reviewers = { from: ReviewerTier; rows: ReviewerRow[] }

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
  const shown = asShown(c)
  // Every act on file, so a proposal or a plan can find one shown as another; a shown act as it is shown.
  const actById = indexBy([...c.acts, ...shown.acts], (a) => a.id)
  const tierOf = reviewerTiers(c.people)
  const isStopped = stoppedReviews(c.people)
  const groups = readingGroups(shown.reviews, questionById, tierOf, isStopped)
  const readings = readingsOf(groups)
  const editorsReviews = groupBy(
    shown.reviews.filter((r) => tierOf(r.reviewer_id) === 'editor' && !isStopped(r)),
    (r) => `${r.act_id} ${r.question_id}`,
  )
  // What the editors have said of an act on a question, following same-act marks: nothing yet, a
  // reading (published), or that it says nothing there (turned down). Every "have the editors
  // checked this" question asks this.
  const editorsVerdict = (actId: string, questionId: string): 'waiting' | 'published' | 'turned_down' => {
    const theirs = editorsReviews.get(`${shown.shownAs(actId)} ${questionId}`)
    return !theirs ? 'waiting' : theirs.some((r) => r.alignment) ? 'published' : 'turned_down'
  }
  // Every review of an act as shown on a question, each in its reviewer's tier, stopped or not.
  const readOn = new Set(readings.map((r) => `${r.act_id} ${r.question_id}`))
  const reviewsByPair = groupBy(shown.reviews, (r) => `${r.act_id} ${r.question_id}`)
  const reviewsOn = (actId: string, questionId: string): TieredReview[] =>
    (reviewsByPair.get(`${actId} ${questionId}`) ?? []).map((review) => ({ review, tier: tierOf(review.reviewer_id), stopped: isStopped(review) }))
  const reviewById = indexBy(c.reviews, (r) => r.id)
  // Whose reviews the reading of an act on a question comes from, following same-act marks, or undefined when it has no reading.
  const reviewersOf = (actId: string, questionId: string): Reviewers | undefined => {
    const group = groups.get(`${shown.shownAs(actId)} ${questionId}`)
    if (!group?.summary) return undefined
    const from = group.summary.tier
    const rows = group.counted.map(({ review, tier, via, alignment, weight, stopped }): ReviewerRow => ({
      review,
      tier,
      via: via ?? undefined,
      alignment,
      weight,
      confirms: review.based_on ? { id: review.based_on, review: reviewById.get(review.based_on) } : null,
      notCounted: stopped ? { why: 'stopped' } : tier !== from ? { why: 'outranked', by: from } : alignment === null ? { why: 'said_nothing' } : null,
    }))
    const rank = (r: ReviewerRow) => REVIEWER_TIERS.indexOf(r.tier)
    rows.sort((a, b) => Number(a.notCounted !== null) - Number(b.notCounted !== null) || rank(a) - rank(b) || a.review.created_at.localeCompare(b.review.created_at) || a.review.id.localeCompare(b.review.id))
    return { from, rows }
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
    tenures.filter((t) => inEffect(t.holder, asOf)),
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
  // nothing. Where the editors said so, it is settled and not listed.
  const saidNothingOn = (question: FramedQuestion, deciderId: string): { act: Act; question: FramedQuestion }[] => {
    const onRecord = new Set(recordFor(question, deciderId).map((e) => e.act.id))
    return (actsByDecider.get(deciderId) ?? []).flatMap((act) => {
      if (onRecord.has(act.id)) return []
      const on = [question, ...subQuestionsOf(question.id)].find((q) => {
        const reviews = reviewsOn(act.id, q.id).filter((r) => !r.stopped)
        return reviews.length > 0 && !readOn.has(`${act.id} ${q.id}`) && !reviews.some((r) => r.tier === 'editor')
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

  // What a record works out to on a position question.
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
      .filter((c) => c.question.archived_at === null)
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
        if (isOpen(question)) for (const k of asked) former.push({ ...askedOf(k), parent: question })
        continue
      }

      const under: PutTo[] = []
      const place = (sub: PutTo) => {
        if (isOpen(sub.question)) under.push(sub)
        else if (!closedBeforeThem(sub.question)) former.push({ ...sub, parent: question })
      }
      for (const measure of measuresIn(question, body.id)) if (seatsPutTo(measure)(seat)) place({ ...putTo, question: measure, contender: contender(measure, role)! })
      for (const k of asked) place(askedOf(k))
      // An ask of an office they will hold later, or held before.
      const askedNow = new Set(asked.map((k) => k.ask.id))
      for (const ask of asksOf.get(question.id) ?? []) {
        if (askedNow.has(ask.id) || !appliesIn(ask, body.id)) continue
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
    readings,
    shownReports: shown.reports,
    shownAs: shown.shownAs,
    sameActsOf,
    reportIn,
    reviewBy,
    reviewsOn,
    reviewersOf,
    isStopped,
    saidNothingOn,
    editorsVerdict,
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
    everyRoleByDecider,
    recordFor,
    standingFor,
    listingFor,
    acrossFor,
    presumedFor,
    entryOf,
    rootOf,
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
