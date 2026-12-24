import { pairOf, type Comment, type Proposal, type ProposalItem } from '../../shared/schema.ts'
import { groupBy, laterDecision, type NotCounted, type Tracker } from './build-tracker.ts'
import { claimOf } from './claims.ts'

// Where a review stands now: counting toward the act's reading, not counting and why, or behind no reading at all.
export type ReviewStanding = { counts: true } | { counts: false; why: NotCounted | 'no_reading' }

// Everything one person or agent has posted in public, newest first: their
// reviews, the decisions they made as an editor, the comments and proposals
// given (already narrowed to theirs), and how many of their reviews and
// decisions count now. A row whose act, person or question is no longer on
// file is left out.
export function postedBy(tracker: Tracker, personId: string, theirComments: readonly Comment[], theirProposals: readonly Proposal[], items: readonly ProposalItem[]) {
  const reviews = tracker.reviews
    .filter((r) => r.reviewer_id === personId)
    .flatMap((review) => {
      const act = tracker.actById.get(review.act_id)
      const decider = act && tracker.deciderById.get(act.decider_id)
      const question = tracker.questionById.get(review.question_id)
      if (!act || !decider || !question) return []
      const row = tracker.reviewersOf(act.id, question.id)?.rows.find((r) => r.review.id === review.id)
      const standing: ReviewStanding = tracker.isStopped(review)
        ? { counts: false, why: { why: 'stopped' } }
        : !row
          ? { counts: false, why: 'no_reading' }
          : row.notCounted
            ? { counts: false, why: row.notCounted }
            : { counts: true }
      return [{ review, act, decider, question, standing }]
    })
    .sort((a, b) => b.review.updated_at.localeCompare(a.review.updated_at))

  const decisions = tracker.decisions
    .filter((d) => d.decided_by === personId)
    .flatMap((decision) => {
      const act = tracker.actById.get(decision.act_id)
      const decider = act && tracker.deciderById.get(act.decider_id)
      const question = tracker.questionById.get(decision.question_id)
      return act && decider && question ? [{ decision, act, decider, question, notStanding: tracker.notStandingOf(decision) }] : []
    })
    .sort((a, b) => laterDecision(a.decision, b.decision))

  const comments = theirComments
    .flatMap((comment) => {
      const { questionId, deciderId } = pairOf(comment.thread_id)
      const question = tracker.questionById.get(questionId)
      const decider = tracker.deciderById.get(deciderId)
      return question && decider ? [{ comment, decider, question }] : []
    })
    .sort((a, b) => b.comment.created_at.localeCompare(a.comment.created_at))

  const itemsOf = groupBy(items, (i) => i.proposal_id)
  const proposals = theirProposals
    .map((proposal) => ({
      proposal,
      source: tracker.sourceById.get(proposal.source_id),
      claims: [...(itemsOf.get(proposal.id) ?? [])]
        .sort((a, b) => a.sort - b.sort)
        .flatMap((item) => {
          const decider = tracker.deciderById.get(item.decider_id)
          const question = tracker.questionById.get(item.question_id)
          return decider && question ? [{ ...claimOf(tracker, proposal, item), decider, question }] : []
        }),
    }))
    .sort((a, b) => b.proposal.created_at.localeCompare(a.proposal.created_at))

  return { reviews, decisions, comments, proposals, counting: reviews.filter((r) => r.standing.counts).length + decisions.filter((d) => d.notStanding === null).length }
}
