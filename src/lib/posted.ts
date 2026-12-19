import type { Act, Comment, Decider, Proposal, ProposalItem, Question, Review, Source } from '../../shared/schema.ts'
import { groupBy, type NotCounted, type Tracker } from './build-tracker.ts'
import { claimOf, type Claim } from './claims.ts'

// Where a review stands now: counting toward the act's reading, not counting and why, or behind no reading at all.
export type ReviewStanding = { counts: true } | { counts: false; why: NotCounted } | { counts: false; why: 'no_reading' }

export type PostedReview = { review: Review; act: Act; decider: Decider; question: Question; standing: ReviewStanding }
export type PostedComment = { comment: Comment; decider: Decider; question: Question }
export type PostedProposal = { proposal: Proposal; source: Source | undefined; claims: (Claim & { decider: Decider; question: Question })[] }

// Everything one person or agent has posted in public, newest first: their
// reviews, their comments and the proposals they sent in. A row whose act,
// person or question is no longer on file is left out.
export function postedBy(tracker: Tracker, personId: string, comments: readonly Comment[], proposals: readonly Proposal[], items: readonly ProposalItem[]) {
  const reviews = tracker.reviews
    .filter((r) => r.reviewer_id === personId)
    .flatMap((review): PostedReview[] => {
      const act = tracker.actById.get(review.act_id)
      const decider = act && tracker.deciderById.get(act.decider_id)
      const question = tracker.questionById.get(review.question_id)
      if (!act || !decider || !question) return []
      const row = tracker.reviewersOf(act.id, question.id)?.rows.find((r) => r.review.id === review.id)
      const standing: ReviewStanding = !row ? { counts: false, why: 'no_reading' } : row.notCounted ? { counts: false, why: row.notCounted } : { counts: true }
      return [{ review, act, decider, question, standing }]
    })
    .sort((a, b) => b.review.updated_at.localeCompare(a.review.updated_at))

  const theirComments = comments
    .filter((c) => c.person_id === personId)
    .flatMap((comment): PostedComment[] => {
      const split = comment.thread_id.indexOf(':')
      const question = tracker.questionById.get(comment.thread_id.slice(0, split))
      const decider = tracker.deciderById.get(comment.thread_id.slice(split + 1))
      return question && decider ? [{ comment, decider, question }] : []
    })
    .sort((a, b) => b.comment.created_at.localeCompare(a.comment.created_at))

  const itemsOf = groupBy(items, (i) => i.proposal_id)
  const sent = proposals
    .filter((p) => p.submitted_by === personId)
    .map((proposal): PostedProposal => ({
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

  return { reviews, comments: theirComments, proposals: sent, counting: reviews.filter((r) => r.standing.counts).length }
}

export type Posted = ReturnType<typeof postedBy>
