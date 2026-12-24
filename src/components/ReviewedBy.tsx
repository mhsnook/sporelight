import { Link } from '@tanstack/react-router'
import type { FramedQuestion } from '../../shared/framing.ts'
import type { ReviewerRow } from '../lib/build-tracker.ts'
import { stanceLabel } from '../lib/position.ts'
import { ORDER_NOTE, answersLabel, confirmsLine, notCountedLine, readingFromLine, reviewedByLine, reviewerOf, type ReviewerPerson } from '../lib/reviewers.ts'
import { useTracker } from '../lib/tracker.tsx'

// Whose reviews the reading of an act on a question comes from: a short line that opens to every review of it.
export function ReviewedBy({ actId, questionId, className = '' }: { actId: string; questionId: string; className?: string }) {
  const { tracker, people } = useTracker()
  const reviewers = tracker.reviewersOf(actId, questionId)
  const question = tracker.questionById.get(questionId)
  if (!reviewers || !question) return null
  return (
    <details className={`text-sm ${className}`} data-testid="reviewed-by">
      <summary className="cursor-pointer text-xs text-muted hover:text-ink">{reviewedByLine(reviewers)}</summary>
      <div className="mt-2 space-y-3 rounded-lg border border-line bg-paper/60 p-3">
        <p>{readingFromLine(reviewers)}</p>
        <ul className="space-y-2.5">
          {reviewers.rows.map((row) => (
            <ReviewerItem key={row.review.id} row={row} question={question} people={people} />
          ))}
        </ul>
        <p className="text-xs text-muted">
          {ORDER_NOTE}{' '}
          <Link to="/about" hash="reviews" className="link">
            How reviews count
          </Link>
        </p>
      </div>
    </details>
  )
}

function ReviewerItem({ row, question, people }: { row: ReviewerRow; question: FramedQuestion; people: ReadonlyMap<string, ReviewerPerson> }) {
  const { name, deactivated, is } = reviewerOf(row, people)
  const stopped = row.notCounted?.why === 'stopped'
  return (
    <li className={row.notCounted ? 'text-muted' : ''}>
      <p className="flex flex-wrap items-baseline gap-x-2">
        {name ? <span className="font-semibold">{name}</span> : <span className="text-faint italic">{deactivated ? 'A deactivated account' : 'No name yet'}</span>}
        <span className="text-xs text-muted">{is ?? 'no account on file, so counted with the agents'}</span>
      </p>
      <p className={`first-letter:uppercase ${stopped ? 'line-through' : ''}`}>
        {row.via && row.alignment ? `On ${row.via.short_title}: ${answersLabel(row.review, row.via)}, which counts here as “${stanceLabel(row.alignment, question)}”` : answersLabel(row, question)}
      </p>
      {row.confirms && <p className="text-xs text-muted">{confirmsLine(row.confirms, people)}</p>}
      {row.notCounted && <p className="text-xs">{notCountedLine(row.notCounted)}</p>}
    </li>
  )
}
