import { Link } from '@tanstack/react-router'
import type { Queue } from '../../lib/queue.ts'
import { topQuestionsOf } from '../../lib/queue-filter.ts'
import { reviewSender } from '../../lib/review.ts'

// The cards whose write failed, each with the reason. One that this page does not hold has a link to the page that does.
export function UnsavedCards({ queue, isHere = () => false, onClose }: { queue: Queue; isHere?: (proposalId: string) => boolean; onClose?: (proposalId: string) => void }) {
  const { isEditor, unsaved, reviewedFirst, notAsked } = queue
  return [...unsaved, ...reviewedFirst, ...notAsked].map((c) => (
    <p key={c.proposalId} role="alert" className="mt-5 rounded-xl border-2 border-ink bg-oppose/15 px-3.5 py-2.5 font-bold">
      Not saved: {c.title}
      {!unsaved.includes(c) ? (
        <>
          {notAsked.includes(c) ? ` (${c.reason}). ` : `. ${isEditor ? 'Another' : 'An'} editor reviewed it first. `}
          <button type="button" className="link cursor-pointer" onClick={() => (onClose?.(c.proposalId), reviewSender.forget(c.proposalId))}>
            Close
          </button>
        </>
      ) : (
        <>
          {` (${c.reason})`}
          {!isHere(c.proposalId) && (
            <>
              {' '}
              <CardLink queue={queue} proposalId={c.proposalId} />
            </>
          )}
        </>
      )}
    </p>
  ))
}

function CardLink({ queue: { tracker, itemsOf }, proposalId }: { queue: Queue; proposalId: string }) {
  const question = topQuestionsOf(tracker, itemsOf(proposalId)).find(tracker.isListed)
  return question ? (
    <Link to="/q/$slug/review" params={{ slug: question.slug }} state={{ openCard: proposalId }} className="link">
      Open it
    </Link>
  ) : (
    <Link to="/news/review/other" state={{ openCard: proposalId }} className="link">
      Open it
    </Link>
  )
}
