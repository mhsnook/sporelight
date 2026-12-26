import { takesNoEvidence, type ProposalItem } from '../../shared/schema.ts'
import type { Tracker } from './build-tracker.ts'

export const UNKNOWN_PAIR = 'Unknown question or decider.'

// Why nothing more can be said of this person on this question, or null when something can.
export function evidenceRefusal(
  tracker: Pick<Tracker, 'questionById' | 'deciderById' | 'isListed' | 'rootOf' | 'isPutTo'>,
  { question_id, decider_id }: Pick<ProposalItem, 'question_id' | 'decider_id'>,
): string | null {
  const question = tracker.questionById.get(question_id)
  const decider = tracker.deciderById.get(decider_id)
  if (!question || !decider) return UNKNOWN_PAIR
  if (!tracker.isListed(question)) return takesNoEvidence(question, tracker.rootOf(question))
  if (!tracker.isPutTo(question, decider.id)) return `"${question.short_title}" is not put to ${decider.name}.`
  return null
}
