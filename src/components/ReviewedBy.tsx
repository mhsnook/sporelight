import type { FramedQuestion } from '../../shared/framing.ts'
import type { DecisionRow, ReviewerRow } from '../lib/build-tracker.ts'
import { stanceLabel } from '../lib/position.ts'
import { ORDER_NOTE, answersLabel, confirmsLine, deciderOf, notCountedLine, notStandingLine, readingFromLine, reviewedByLine, reviewerOf, type ReviewerPerson } from '../lib/reviewers.ts'
import { useTracker } from '../lib/tracker.tsx'
import { MethodLink } from './MethodLink.tsx'

// Whose word the reading of an act on a question is: a short line that opens to every decision and review of it.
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
          {reviewers.decisions.map((row) => (
            <DecisionItem key={row.decision.id} row={row} question={question} people={people} />
          ))}
          {reviewers.rows.map((row) => (
            <ReviewerItem key={row.review.id} row={row} question={question} people={people} />
          ))}
        </ul>
        <p className="text-xs text-muted">
          {ORDER_NOTE}{' '}
          <MethodLink to="reviews">How reviews count</MethodLink>
        </p>
      </div>
    </details>
  )
}

function Who({ name, deactivated, is }: { name: string | null; deactivated: boolean; is: string }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2">
      {name ? <span className="font-semibold">{name}</span> : <span className="text-faint italic">{deactivated ? 'A deactivated account' : 'No name yet'}</span>}
      <span className="text-xs text-muted">{is}</span>
    </p>
  )
}

// What a decision or review says: as given, or as given on a sub-question with what that counts as here.
function Said({ row, given, question, struck }: { row: Pick<DecisionRow, 'via' | 'alignment' | 'weight'>; given: Pick<DecisionRow, 'alignment' | 'weight'>; question: FramedQuestion; struck: boolean }) {
  return (
    <p className={`first-letter:uppercase ${struck ? 'line-through' : ''}`}>
      {row.via && row.alignment ? `On ${row.via.short_title}: ${answersLabel(given, row.via)}, which counts here as “${stanceLabel(row.alignment, question)}”` : answersLabel(row, question)}
    </p>
  )
}

function DecisionItem({ row, question, people }: { row: DecisionRow; question: FramedQuestion; people: ReadonlyMap<string, ReviewerPerson> }) {
  return (
    <li className={row.notStanding ? 'text-muted' : ''} data-testid="decision">
      <Who {...deciderOf(row, people)} />
      <Said row={row} given={row.decision} question={question} struck={row.notStanding === 'stopped'} />
      {row.notStanding && <p className="text-xs">{notStandingLine(row.notStanding)}</p>}
    </li>
  )
}

function ReviewerItem({ row, question, people }: { row: ReviewerRow; question: FramedQuestion; people: ReadonlyMap<string, ReviewerPerson> }) {
  const { name, deactivated, is } = reviewerOf(row, people)
  return (
    <li className={row.notCounted ? 'text-muted' : ''}>
      <Who name={name} deactivated={deactivated} is={is ?? 'no account on file, so counted with the agents'} />
      <Said row={row} given={row.review} question={question} struck={row.notCounted?.why === 'stopped'} />
      {row.confirms && <p className="text-xs text-muted">{confirmsLine(row.confirms, people)}</p>}
      {row.notCounted && <p className="text-xs">{notCountedLine(row.notCounted)}</p>}
    </li>
  )
}
