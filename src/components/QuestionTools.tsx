import { Link } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'
import { framedText, type FramedQuestion } from '../../shared/framing.ts'
import { takesEvidenceOn } from '../../shared/schema.ts'
import { db } from '../lib/db.ts'
import { errorText } from '../lib/errors.ts'
import { countPhrases } from '../lib/position.ts'
import { nounOf } from '../lib/question-form.ts'
import { today, useTracker, type Tracker } from '../lib/tracker.tsx'
import { AskStatus, StopsUnder, takingUnder } from './Asks.tsx'
import { ROW_EDIT } from './Holders.tsx'
import { Modal } from './Modal.tsx'
import { SubQuestionGroup } from './SubQuestionGroup.tsx'

// What editors get on /questions besides what everyone does. Each piece is left out by the page for anyone else, and the
// sync room refuses their writes.

// What is under an archived question is archived with it. What is under a closed one is not.
const isArchived = (tracker: Tracker, q: FramedQuestion) => q.archived_at !== null || tracker.rootOf(q).archived_at !== null

// Under a question's card: what an editor does with it, and with each question under it that is not archived.
export function QuestionTools({ question }: { question: FramedQuestion }) {
  const { tracker } = useTracker()
  return (
    <div className="space-y-2 rounded-2xl border-2 border-ink bg-editor px-3 py-2.5">
      <Tools question={question} tag={<span className="editor-tag">Editors</span>} />
      <Under question={question} under={tracker.subQuestionsOf(question.id).filter((q) => q.archived_at === null)} />
    </div>
  )
}

export function ArchivedQuestions() {
  const { tracker } = useTracker()
  const bodyName = (q: FramedQuestion) => tracker.bodyById.get(q.body_id)?.name ?? ''
  const archived = tracker.questions.filter((q) => isArchived(tracker, q))
  // One under an archived question is listed there, and one archived on its own gets a row of its own.
  const rows = archived
    .filter((q) => !q.parent_id || tracker.rootOf(q).archived_at === null)
    .sort((a, b) => bodyName(a).localeCompare(bodyName(b)) || a.sort - b.sort || a.title.localeCompare(b.title))
  if (rows.length === 0) return null
  const under = archived.filter((q) => q.parent_id).length
  const counts = countPhrases([
    [archived.length - under, 'top-level', 'top-level'],
    [under, 'sub-question', 'sub-questions'],
  ])
  return (
    <section aria-labelledby="archived" className="space-y-3 rounded-2xl border-2 border-ink bg-editor p-4 sm:p-5">
      <span className="editor-tag">Editors</span>
      <div>
        <h2 id="archived" className="text-2xl font-extrabold">
          Archived <span className="text-faint">{counts.join(', ')}</span>
        </h2>
        <p className="text-sm text-muted">Shown here to editors only, and left out of the news search. Each page still works at its address.</p>
      </div>
      <ul className="space-y-3">
        {rows.map((q) => (
          <li key={q.id} className="space-y-2 rounded-xl border-2 border-ink bg-surface px-3 py-2.5">
            <Named question={q} place={[q.parent_id && `under ${tracker.rootOf(q).short_title}`, bodyName(q)].filter(Boolean).join(' · ')} />
            <Tools question={q} />
            <Under question={q} under={tracker.subQuestionsOf(q.id)} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function Under({ question, under }: { question: FramedQuestion; under: FramedQuestion[] }) {
  return (
    <SubQuestionGroup question={question} under={under} summaryClass="py-1 text-sm font-semibold">
      <ul className="divide-y divide-line rounded-xl border-2 border-ink bg-surface px-3">
        {under.map((q) => (
          <li key={q.id} className="space-y-1.5 py-2.5">
            <Named question={q} />
            <Tools question={q} />
          </li>
        ))}
      </ul>
    </SubQuestionGroup>
  )
}

function Named({ question, place }: { question: FramedQuestion; place?: string }) {
  const { tracker } = useTracker()
  return (
    <div>
      <p className="text-sm text-muted first-letter:uppercase">{[question.parent_id && nounOf(question, tracker.isAsk(question)), place].filter(Boolean).join(' ')}</p>
      <Link to="/q/$slug" params={{ slug: question.slug }} className="link font-semibold">
        {framedText(question)}
      </Link>
    </div>
  )
}

// `tag` goes before what is said of the question.
function Tools({ question, tag }: { question: FramedQuestion; tag?: ReactNode }) {
  const { tracker } = useTracker()
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const archived = question.archived_at !== null
  const withParent = !archived && !takesEvidenceOn(question, tracker.rootOf(question), today())
  const stopsOthers = takingUnder(tracker, question).length > 0
  const name = <span className="sr-only"> {question.short_title}</span>
  function setArchived(on: boolean) {
    setError(null)
    setConfirming(false)
    db.questions.update(question.id, (q) => void (q.archived_at = on ? new Date().toISOString() : null)).isPersisted.promise.catch((err: unknown) => setError(`Not saved: ${errorText(err)}`))
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <span className="flex flex-wrap items-center gap-2 text-sm">
        {tag}
        {question.is_hot ? <span className="rounded-full border-2 border-ink bg-mixed px-2 text-[13px] font-bold">In the news</span> : <span className="text-muted">Not in the news</span>}
        {!tracker.isOpen(question) && <AskStatus ask={question} />}
        {withParent && <span className="text-muted">Archived with its question</span>}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        {!question.parent_id && (
          <Link to="/q/$slug/review" params={{ slug: question.slug }} className={ROW_EDIT}>
            Review{name}
          </Link>
        )}
        <Link to="/q/$slug/edit" params={{ slug: question.slug }} className={ROW_EDIT}>
          Edit{name}
        </Link>
        <button type="button" className={ROW_EDIT} onClick={() => (!archived && stopsOthers ? setConfirming(true) : setArchived(!archived))}>
          {archived ? 'Unarchive' : 'Archive'}
          {name}
        </button>
      </span>
      {stopsOthers && (
        <Modal open={confirming} onClose={() => setConfirming(false)} title="Archive this question" description={framedText(question)}>
          <div className="space-y-4">
            <StopsUnder question={question} noun={nounOf(question, tracker.isAsk(question))} by="archiving" />
            <div className="flex gap-2">
              <button type="button" className="btn btn-primary" onClick={() => setArchived(true)}>
                Archive the question
              </button>
              <button type="button" className="btn" onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </div>
          </div>
        </Modal>
      )}
      {error && (
        <p role="status" className="w-full text-sm text-oppose">
          {error}
        </p>
      )}
    </div>
  )
}
