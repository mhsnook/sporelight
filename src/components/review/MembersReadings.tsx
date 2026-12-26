import type { ProposalItem } from '../../../shared/schema.ts'
import { answersLabel, reviewerOf } from '../../lib/reviewers.ts'
import { useTracker } from '../../lib/tracker.tsx'

// On an editor's card, what people have said each act shows since it came in. The sender's own reading is what the card is filled in with.
export function MembersReadings({ items, sender }: { items: ProposalItem[]; sender: string | null }) {
  const { tracker, people } = useTracker()
  const readings = items.flatMap((item) => {
    const question = tracker.questionById.get(item.question_id)
    if (!item.act_id || !question) return []
    return tracker
      .reviewsOn(tracker.shownAs(item.act_id), question.id)
      .filter((r) => r.tier === 'person' && r.review.reviewer_id !== sender)
      .map((r) => ({ ...r, question }))
  })
  if (readings.length === 0) return null
  const onSeveral = new Set(items.map((i) => i.question_id)).size > 1
  return (
    <div className="text-sm" data-testid="members-readings">
      <p className="font-bold">Members’ readings</p>
      <ul className="mt-1 space-y-0.5">
        {readings.map(({ review, tier, stopped, question }) => {
          const { name, deactivated } = reviewerOf({ review, tier }, people)
          return (
            <li key={review.id} className={stopped ? 'text-muted line-through' : ''}>
              <span className={name ? 'font-semibold' : 'text-muted italic'}>{name ?? (deactivated ? 'A deactivated account' : 'No name yet')}</span>: {answersLabel(review, question)}
              {onSeveral && <span className="text-muted"> · on {question.short_title}</span>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
