import type { FramedQuestion } from '../../shared/framing.ts'
import type { Proposal, ProposalItem } from '../../shared/schema.ts'
import type { Tracker } from './build-tracker.ts'
import { askedOf, progressOn, type AskedOn } from './member-review.ts'

const DAY_MS = 24 * 60 * 60 * 1000
export const LATELY_DAYS = 7

// `proposal` is the one a link was about, whose card is opened first.
export type CardSearch = { proposal?: string }
export const validateCardSearch = (s: Record<string, unknown>): CardSearch => ({ proposal: typeof s.proposal === 'string' && s.proposal ? s.proposal : undefined })

type Questions = Pick<Tracker, 'questionById' | 'rootOf'>
export type ItemsOf = (proposalId: string) => ProposalItem[]

// How many waiting proposals have an item on a top-level question or anything under it.
export type QuestionTally = { question: FramedQuestion; waiting: number; lastDay: number }

// The top-level questions a proposal's items are on or under, each once.
export function topQuestionsOf(tracker: Questions, items: ProposalItem[]): FramedQuestion[] {
  const tops = new Set<FramedQuestion>()
  for (const item of items) {
    const question = tracker.questionById.get(item.question_id)
    if (question) tops.add(tracker.rootOf(question))
  }
  return [...tops]
}

// The questions with something waiting, busiest first, then the top-level
// questions marked as in the news with nothing waiting. Archived ones are left
// out: what waits on them is in `narrowToUnlisted`. A proposal counts once per
// top-level question, however many of its items fall under it.
export function tallyQueue(tracker: Questions & Pick<Tracker, 'isListed'>, pending: Proposal[], itemsOf: ItemsOf, now: Date): QuestionTally[] {
  const since = now.getTime() - DAY_MS
  const tallies = new Map<string, QuestionTally>()
  for (const question of tracker.questionById.values()) {
    if (question.is_hot && !question.parent_id && tracker.isListed(question)) tallies.set(question.id, { question, waiting: 0, lastDay: 0 })
  }
  for (const proposal of pending) {
    const recent = Date.parse(proposal.created_at) >= since
    for (const question of topQuestionsOf(tracker, itemsOf(proposal.id))) {
      if (!tracker.isListed(question)) continue
      const tally = tallies.get(question.id) ?? { question, waiting: 0, lastDay: 0 }
      tally.waiting++
      if (recent) tally.lastDay++
      tallies.set(question.id, tally)
    }
  }
  return [...tallies.values()].sort(
    (a, b) => b.waiting - a.waiting || b.lastDay - a.lastDay || a.question.sort - b.question.sort || a.question.short_title.localeCompare(b.question.short_title),
  )
}

// The proposals with an item on a top-level question or one under it, in the order they came in.
export const narrowQueue = <P extends Proposal>(tracker: Questions, proposals: P[], itemsOf: ItemsOf, questionId: string): P[] =>
  proposals.filter((p) => topQuestionsOf(tracker, itemsOf(p.id)).some((q) => q.id === questionId))

// The proposals `tallyQueue` counts under no question: every item is on an archived question or on none on file.
export const narrowToUnlisted = <P extends Proposal>(tracker: Questions & Pick<Tracker, 'isListed'>, proposals: P[], itemsOf: ItemsOf): P[] =>
  proposals.filter((p) => !topQuestionsOf(tracker, itemsOf(p.id)).some(tracker.isListed))

// What one person has reviewed in the last few days. `reviewedAt` says when they reviewed a proposal, or null.
export function reviewedLately<P extends Proposal>(reviewed: P[], reviewedAt: (proposal: P) => string | null, now: Date): P[] {
  const since = now.getTime() - LATELY_DAYS * DAY_MS
  return reviewed.filter((p) => Date.parse(reviewedAt(p) ?? '') >= since)
}

// What waits for one person and what they are shown as reviewed. `reviewedAt` is when that person reviewed a proposal, or null.
type PersonsQueue = { pending: Proposal[]; reviewed: Proposal[]; reviewedAt: (proposal: Proposal) => string | null }

// An editor settles a proposal for everyone, so every editor has the same two lists. `waiting` is in the order it is worked through.
export const editorsQueue = (proposals: Proposal[], waiting: Proposal[], personId: string): PersonsQueue => ({
  pending: waiting,
  reviewed: proposals.filter((p) => p.status !== 'pending').sort((a, b) => (b.reviewed_at ?? '').localeCompare(a.reviewed_at ?? '')),
  reviewedAt: (p) => (p.reviewed_by === personId ? p.reviewed_at : null),
})

// A member's readings leave the proposal waiting for the editors, so what waits for a member is what still wants an answer of theirs.
// What they sent in themselves came with their reading, and is in neither list.
export function membersQueue(tracker: AskedOn, proposals: Proposal[], waiting: Proposal[], itemsOf: ItemsOf, personId: string): PersonsQueue {
  const progress = new Map(proposals.map((p) => [p.id, progressOn(askedOf(tracker, itemsOf(p.id), personId))]))
  const left = (p: Proposal) => progress.get(p.id)?.left ?? 0
  const reviewedAt = (p: Proposal) => progress.get(p.id)?.lastGiven ?? null
  return {
    // One they answered in part goes to the end, or it would come straight back up.
    pending: waiting.filter((p) => left(p) > 0).sort((a, b) => Number(reviewedAt(a) !== null) - Number(reviewedAt(b) !== null)),
    reviewed: proposals
      .filter((p) => left(p) === 0 && reviewedAt(p) !== null && p.submitted_by !== personId)
      .sort((a, b) => reviewedAt(b)!.localeCompare(reviewedAt(a)!)),
    reviewedAt,
  }
}
