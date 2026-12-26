import { Link, createFileRoute } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { framedText, type FramedQuestion } from '../../shared/framing.ts'
import { takesEvidenceOn } from '../../shared/schema.ts'
import { db } from '../lib/db.ts'
import { errorText } from '../lib/errors.ts'
import { countPhrases } from '../lib/position.ts'
import { nounOf } from '../lib/question-form.ts'
import { today, useTracker } from '../lib/tracker.tsx'
import { StopsUnder, takingUnder } from '../components/Asks.tsx'
import { Syncing } from '../components/bits.tsx'
import { EditorsHead } from '../components/EditorsArea.tsx'
import { Modal } from '../components/Modal.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { SubQuestionGroup } from '../components/SubQuestionGroup.tsx'

export const Route = createFileRoute('/_editor/editors/questions')({ component: Questions, head: () => headTitle('Questions, for editors') })

// A table's heading row and its rows share one column template, so they line up.
const questionCols = 'md:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_6rem_7rem_13rem]'

const questionCount = (questions: FramedQuestion[]) => {
  const under = questions.filter((q) => q.parent_id).length
  return countPhrases([
    [questions.length - under, 'top-level', 'top-level'],
    [under, 'sub-question', 'sub-questions'],
  ]).join(', ')
}

function Questions() {
  const { tracker, isReady } = useTracker()
  const all = useMemo(
    () =>
      [...tracker.questionById.values()].sort(
        (a, b) => (tracker.bodyById.get(a.body_id)?.name ?? '').localeCompare(tracker.bodyById.get(b.body_id)?.name ?? '') || a.sort - b.sort || a.title.localeCompare(b.title),
      ),
    [tracker],
  )
  // What is under an archived question is archived with it. What is under a closed one stays beside it here.
  const isArchived = (q: FramedQuestion) => q.archived_at !== null || tracker.rootOf(q).archived_at !== null
  const listed = all.filter((q) => !isArchived(q))
  const archived = all.filter(isArchived)
  if (!isReady) return <Syncing />

  return (
    <div className="space-y-6">
      <EditorsHead
        title="Questions"
        count={questionCount(listed)}
        about={
          <>
            The news is searched for questions marked as in the news.{' '}
            <Link to="/editors/news-reader" className="link font-semibold">
              How the search is set up
            </Link>
          </>
        }
      >
        <Link to="/questions/new" className="btn btn-sm">
          New question
        </Link>
      </EditorsHead>
      <QuestionList questions={listed} />
      {archived.length > 0 && (
        <section>
          <h2 className="text-lg font-extrabold">
            Archived <span className="text-faint">{questionCount(archived)}</span>
          </h2>
          <p className="mb-3 text-sm text-muted">Not listed on /questions and left out of the news search. Each page still works at its address.</p>
          <QuestionList questions={archived} />
        </section>
      )}
    </div>
  )
}

function QuestionList({ questions }: { questions: FramedQuestion[] }) {
  // A sub-question archived on its own is in the other list from its question, and gets a row of its own there.
  const ids = new Set(questions.map((q) => q.id))
  const ownRows = questions.filter((q) => !q.parent_id || !ids.has(q.parent_id))
  return (
    <div className="card overflow-hidden">
      <div className={`list-head ${questionCols}`}>
        <span>Title</span>
        <span>Body</span>
        <span>Status</span>
        <span>News search</span>
        <span />
      </div>
      <ul>
        {ownRows.map((q) => (
          <QuestionGroup key={q.id} question={q} ids={ids} />
        ))}
      </ul>
    </div>
  )
}

// A question's row, then its sub-questions from the same list in a section that opens.
function QuestionGroup({ question, ids, grouped = false }: { question: FramedQuestion; ids: ReadonlySet<string>; grouped?: boolean }) {
  const { tracker } = useTracker()
  const under = tracker.subQuestionsOf(question.id).filter((q) => ids.has(q.id))
  return (
    <li className="border-t border-line first:border-t-0">
      <QuestionRow question={question} grouped={grouped} />
      <SubQuestionGroup question={question} under={under} summaryClass="-mt-2 px-4 pt-2 pb-4 text-sm font-semibold">
        <ul className="border-t border-line bg-paper pl-4 md:pl-0">
          {under.map((q) => (
            <QuestionGroup key={q.id} question={q} ids={ids} grouped />
          ))}
        </ul>
      </SubQuestionGroup>
    </li>
  )
}

const STATUS = { open: 'Open', resolved: 'Resolved', lapsed: 'Lapsed' } as const

function QuestionRow({ question, grouped }: { question: FramedQuestion; grouped: boolean }) {
  const { tracker } = useTracker()
  const parent = question.parent_id ? tracker.questionById.get(question.parent_id) : undefined
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const archived = question.archived_at !== null
  // Open or lapsed in its own right, but archived with the question it is under.
  const withParent = !archived && !takesEvidenceOn(question, tracker.rootOf(question), today())
  const stopsOthers = takingUnder(tracker, question).length > 0
  function setArchived(on: boolean) {
    setError(null)
    setConfirming(false)
    db.questions.update(question.id, (q) => void (q.archived_at = on ? new Date().toISOString() : null)).isPersisted.promise.catch((err: unknown) => setError(`Not saved: ${errorText(err)}`))
  }
  return (
    <div className={`list-row ${questionCols}`}>
      <div className={`min-w-0 ${grouped ? 'md:pl-6' : ''}`}>
        {question.parent_id && (
          <p className="text-sm text-muted first-letter:uppercase">
            {nounOf(question, tracker.isAsk(question))}
            {!grouped && parent && ` under ${parent.short_title}`}
          </p>
        )}
        <Link to="/q/$slug" params={{ slug: question.slug }} className="link font-semibold">
          {framedText(question)}
        </Link>
      </div>
      <span className="flex flex-wrap gap-x-2 text-sm text-muted md:contents md:text-base md:text-ink">
        <span>{tracker.bodyById.get(question.body_id)?.name}</span>
        <span>
          <span className="md:hidden">· </span>
          {withParent ? 'Archived with its question' : STATUS[question.status]}
        </span>
        <span className="md:text-muted">
          <span className="md:hidden">· </span>
          {question.is_hot ? (
            'In the news'
          ) : (
            <>
              <span className="md:hidden">Not in the news search</span>
              <span className="hidden md:inline">No</span>
            </>
          )}
        </span>
      </span>
      <span className="flex items-center gap-3 md:justify-end">
        {!question.parent_id && (
          <Link to="/q/$slug/review" params={{ slug: question.slug }} className="link text-sm font-semibold">
            Review
          </Link>
        )}
        <Link to="/q/$slug/edit" params={{ slug: question.slug }} className="link text-sm font-semibold">
          Edit
        </Link>
        <button type="button" className="btn btn-sm" onClick={() => (!archived && stopsOthers ? setConfirming(true) : setArchived(!archived))}>
          {archived ? 'Unarchive' : 'Archive'}
        </button>
      </span>
      {stopsOthers && <Modal open={confirming} onClose={() => setConfirming(false)} title="Archive this question" description={framedText(question)}>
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
      </Modal>}
      {error && (
        <p role="status" className="text-sm text-oppose md:col-span-5">
          {error}
        </p>
      )}
    </div>
  )
}
