import type { FramedQuestion } from '../../shared/framing.ts'
import { EDITORS_ID, type Body, type Person, type Proposal, type ProposalItem } from '../../shared/schema.ts'
import { groupBy, type Tracker } from './build-tracker.ts'
import { topQuestionsOf } from './queue-filter.ts'

// The stages of setting a site up, in the order /start recommends them.
export const STAGES = ['question', 'roster', 'news', 'people', 'partners', 'reviews'] as const
export type Stage = (typeof STAGES)[number]

//   nothing_now    its condition cannot be met at the moment
//   not_available  it waits on something that is not built
//   checking       what decides it has not arrived
//   not_known      what decides it could not be read
export type StageState = 'to_do' | 'under_way' | 'done' | 'nothing_now' | 'not_available' | 'checking' | 'not_known'

export type Proposals = { rows: readonly Proposal[]; items: readonly ProposalItem[] }
// Whether any search has ever finished, and whether one is running now.
export type News = { searched: boolean; searching: boolean }

export type StartRows = {
  tracker: Tracker
  // The id of the editor whose list this is.
  me: string
  people: Iterable<Person>
  // Left out until they have arrived.
  proposals?: Proposals
  news: News | 'checking' | 'not_known'
  // The slug of the question chosen in the address.
  asked?: string
}

export type Start = {
  states: Record<Stage, StageState>
  // The first stage that is to do, or that may turn out to be.
  next: Stage | undefined
  // The open questions to choose from, and the one the stages are about.
  open: FramedQuestion[]
  question: FramedQuestion | undefined
  // The bodies the roster stage is about: those the question is put to, or before there is one, the first body on file.
  bodies: Body[]
  seats: { held: number; voting: number }
  // Those of the bodies with no voting seat on file that the question is put to.
  unseated: Body[]
  others: Person[]
  // Reports waiting for review, and how many of those are on the chosen question or one under it. Left out until the proposals have arrived.
  waiting?: { all: number; onQuestion: number }
}

// Where setting this site up stands, worked out from rows on file. Rows of a demo body count toward nothing.
export function startOf({ tracker, me, people, proposals, news, asked }: StartRows): Start {
  const { bodyById, questionById } = tracker
  const isReal = (question: FramedQuestion | undefined) => question !== undefined && bodyById.get(question.body_id)?.is_demo === false
  const onReal = (row: { question_id: string }) => isReal(questionById.get(row.question_id))

  const realBodies = tracker.bodiesInOrder.filter((b) => !b.is_demo)
  const bodyRank = (q: FramedQuestion) => realBodies.findIndex((b) => b.id === q.body_id)
  const open = tracker.questions
    .filter((q) => !q.parent_id && isReal(q) && tracker.isListed(q) && tracker.isOpen(q))
    .sort((a, b) => Number(b.is_hot) - Number(a.is_hot) || bodyRank(a) - bodyRank(b) || a.sort - b.sort)
  const question = open.find((q) => q.slug === asked) ?? open[0]

  const bodies = question ? tracker.bodiesOf(question).filter((b) => !b.is_demo) : realBodies.slice(0, 1)
  const votingIn = (body: Body) => (tracker.seatsByBody.get(body.id) ?? []).filter((s) => s.is_voting && (!question?.chamber || s.chamber === question.chamber))
  const unseated = bodies.filter((b) => votingIn(b).length === 0)
  const votingSeats = bodies.flatMap(votingIn)
  const seats = { voting: votingSeats.length, held: votingSeats.filter((s) => tracker.rolesBySeat.get(s.id)?.some((r) => r.certainty !== 'possible')).length }

  const anyInNews = tracker.questions.some((q) => q.is_hot && isReal(q) && tracker.isListed(q) && tracker.isOpen(q))

  const others = [...people].filter((p) => p.id !== me && p.id !== EDITORS_ID && p.kind === 'person' && p.display_name !== null && p.deactivated_at === null)

  const items = proposals?.items ?? []
  const rows = proposals?.rows ?? []
  const itemsOf = groupBy(items, (i) => i.proposal_id)
  const questionsOf = (proposal: Proposal) => topQuestionsOf(tracker, itemsOf.get(proposal.id) ?? []).filter(isReal)
  const realProposals = rows.filter((p) => questionsOf(p).length > 0)
  const pending = realProposals.filter((p) => p.status === 'pending')
  // Sending a report in writes the sender's own review of it, which is not a review of a report.
  const sentIn = rows.filter((p) => p.submitted_by === me)
  const ownActs = new Set(sentIn.flatMap((p) => itemsOf.get(p.id) ?? []).map((i) => i.act_id))
  const reviewed =
    tracker.decisions.some((d) => d.decided_by === me && onReal(d)) ||
    realProposals.some((p) => p.reviewed_by === me) ||
    tracker.reviews.some((r) => r.reviewer_id === me && !ownActs.has(r.act_id) && onReal(r))

  const states: Start['states'] = {
    question: question ? 'done' : 'to_do',
    roster: seats.held === 0 ? 'to_do' : seats.held < seats.voting || unseated.length > 0 ? 'under_way' : 'done',
    news: typeof news === 'string' ? news : anyInNews && news.searched ? 'done' : news.searched || news.searching ? 'under_way' : 'to_do',
    people: others.length > 0 ? 'done' : 'nothing_now',
    partners: 'not_available',
    reviews: !proposals ? 'checking' : reviewed ? 'done' : pending.length > 0 ? 'to_do' : 'nothing_now',
  }
  return {
    states,
    next: STAGES.find((s) => states[s] === 'to_do' || states[s] === 'checking'),
    open,
    question,
    bodies,
    seats,
    unseated,
    others,
    waiting: proposals && { all: pending.length, onQuestion: pending.filter((p) => questionsOf(p).some((q) => q.id === question?.id)).length },
  }
}
