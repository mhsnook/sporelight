import { Link, createFileRoute, redirect } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import type { Direction } from '../../shared/schema.ts'
import { postAsReader } from '../lib/auth.ts'
import { KIND_LABEL, plural, stanceLabel, WEIGHT_LABEL } from '../lib/position.ts'
import { useQueue } from '../lib/queue.ts'
import { trialView, type TrialResponse, type TrialView } from '../lib/reader-trial.ts'
import { useDates, useTracker } from '../lib/tracker.tsx'
import { Marked, splitPassage } from '../components/RecordItem.tsx'
import { EditorOnly } from '../components/EditorOnly.tsx'
import { NewsSearch } from '../components/NewsSearch.tsx'
import { Syncing } from '../components/bits.tsx'
import { QuestionList } from '../components/review/QuestionList.tsx'
import { UnsavedCards } from '../components/review/UnsavedCards.tsx'
import { headTitle } from '../components/PageTitle.tsx'

type ReviewSearch = { question?: string }

export const Route = createFileRoute('/_reviewer/news/review')({
  component: QuestionsToReview,
  head: () => headTitle('Review queue'),
  // The address a question's queue had before it had a page of its own.
  validateSearch: (s: Record<string, unknown>): ReviewSearch => ({ question: typeof s.question === 'string' && s.question ? s.question : undefined }),
  beforeLoad: ({ search: { question, ...search } }) => {
    if (question) throw redirect({ to: '/q/$slug/review', params: { slug: question }, search, replace: true })
  },
})

function QuestionsToReview() {
  const queue = useQueue()
  const { isReady, isEditor, pending, tallies } = queue
  if (!isReady) return <Syncing />
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <h1 className="h-page">Review queue</h1>
        <p className="flex-1 tabular-nums">{pending.length ? `${plural(pending.length, 'proposal', 'proposals')} waiting${isEditor ? '' : ' for you'}` : ''}</p>
        <EditorOnly>
          <NewsSearch />
        </EditorOnly>
      </div>
      {!isEditor && (
        <p className="mt-3 max-w-2xl text-muted">
          Read what came in and say what it shows. Your reading counts at once where no editor has decided, and is public under your name. Editors check every report themselves.
        </p>
      )}
      <UnsavedCards queue={queue} />

      <div className="mt-8 max-w-3xl">
        {pending.length === 0 && (
          <div className="card card-lg mb-6 bg-mint px-5 py-7 text-center">
            <h2 className="text-2xl font-black">{isEditor ? 'Nothing is waiting on any question.' : 'Nothing is waiting for you.'}</h2>
            <p className="mt-2">{isEditor ? 'Every proposal has been reviewed.' : 'You have given a reading on every report you can review.'} The news search runs once a day.</p>
          </div>
        )}
        <QuestionList queue={queue} tallies={tallies} label="Questions to review" />
      </div>

      <div className="mt-10 border-t-2 border-line pt-5">
        <EditorOnly>
          <Link to="/news/reader" className="link text-sm font-semibold">
            How the news search is set up
          </Link>
        </EditorOnly>
        <ReadArticleTrial />
      </div>
    </div>
  )
}

// Runs the article reader on one page without queueing anything, to see what
// the model makes of it.
function ReadArticleTrial() {
  const { tracker } = useTracker()
  const [view, setView] = useState<TrialView | null>(null)
  const [running, setRunning] = useState(false)
  const groups = tracker.bodiesInOrder
    .map((body) => ({ body, questions: [...tracker.questionById.values()].filter((q) => !q.parent_id && q.body_id === body.id).sort((a, b) => Number(b.is_hot) - Number(a.is_hot) || a.short_title.localeCompare(b.short_title)) }))
    .filter((g) => g.questions.length > 0)
  const firstHot = groups.flatMap((g) => g.questions).find((q) => q.is_hot)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const questionId = String(f.get('trial_question'))
    setView(null)
    setRunning(true)
    try {
      const res = await postAsReader('/api/read-article', { url: f.get('trial_url'), question_id: questionId })
      const names = {
        person: (id: string) => tracker.deciderById.get(id)?.name ?? id,
        question: (id: string) => tracker.questionById.get(id)?.short_title ?? id,
        shows: (alignment: Direction, id: string) => {
          const about = tracker.questionById.get(id)
          return about ? stanceLabel(alignment, about) : alignment
        },
      }
      setView(trialView((await res.json()) as TrialResponse, names, names.question(questionId)))
    } catch (err) {
      setView({ kind: 'message', headline: 'The reader could not try this page.', detail: String(err) })
    } finally {
      setRunning(false)
    }
  }

  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-sm font-bold">Try the article reader on one page</summary>
      <form onSubmit={onSubmit} onInput={() => setView(null)} className="mt-3 flex flex-col gap-3">
        <p className="text-sm text-muted">Fetches the page and has the model read it for everyone on the question’s roster it names. Shows what would be queued; queues nothing.</p>
        <div className="grid gap-3 sm:grid-cols-[1fr_20rem_auto] sm:items-end">
          <div>
            <label className="label" htmlFor="trial_url">
              Article URL
            </label>
            <input id="trial_url" name="trial_url" type="url" required className="field" />
          </div>
          <div>
            <label className="label" htmlFor="trial_question">
              Question
            </label>
            <select id="trial_question" name="trial_question" className="field" defaultValue={firstHot?.id}>
              {groups.map(({ body, questions }) => (
                <optgroup key={body.id} label={body.name}>
                  {questions.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.short_title}
                      {q.is_hot ? ' (in the news)' : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <button className="btn btn-sm" disabled={running}>
            {running ? 'Reading…' : 'Read it'}
          </button>
        </div>
        {running && <p className="text-sm text-muted">Fetching the page and waiting for the model. This takes up to half a minute.</p>}
        {view && <TrialResult view={view} />}
      </form>
    </details>
  )
}

function TrialResult({ view }: { view: TrialView }) {
  const { formatDate } = useDates()
  const pageText = view.article && (
    <details className="text-sm">
      <summary className="cursor-pointer font-semibold">
        What the reader got from the page ({view.article.chars.toLocaleString()} characters{view.article.truncated ? ', cut short' : ''})
      </summary>
      <p className="mt-2 whitespace-pre-wrap text-muted">{view.article.opening}…</p>
    </details>
  )
  const readFor = view.readFor && view.readFor.length > 0 && (
    <p className="text-sm">
      <span className="font-semibold">Read for:</span> {view.readFor.join(', ')}. <span className="text-muted">Anyone else on the roster was not named in a way the reader recognises.</span>
    </p>
  )
  if (view.kind === 'message') {
    return (
      <div className="flex flex-col gap-2 rounded-[14px] border-2 border-line bg-paper p-4" role="status">
        <p className="font-bold">{view.headline}</p>
        <p className="text-sm text-muted">{view.detail}</p>
        {readFor}
        {pageText}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-3 rounded-[14px] border-2 border-line bg-paper p-4" role="status">
      <p className="font-bold">{view.acts.length === 0 ? 'Nothing would be queued: the model found no act in this page.' : `Would queue ${view.acts.length} ${view.acts.length === 1 ? 'entry' : 'entries'}.`}</p>
      {readFor}
      {view.acts.map((a, i) => {
        const split = splitPassage(a.passage, a.quote)
        return (
          <article key={i} className="flex flex-col gap-1.5 rounded-[12px] border-2 border-ink bg-surface p-3">
            <p className="text-sm">
              <span className="font-bold">{a.person}</span> · {a.question} · {KIND_LABEL[a.kind]} · {a.shows} · {WEIGHT_LABEL[a.weight]}
              {a.occurredOn ? ` · ${formatDate(a.occurredOn)}` : ''}
            </p>
            <p className="leading-relaxed text-muted">{split ? <Marked {...split} /> : <Marked before="" mark={a.quote} after="" />}</p>
            <p className="text-xs text-muted">Model’s reason: {a.reason}</p>
          </article>
        )
      })}
      {view.dropped.length > 0 && (
        <div className="text-sm">
          <p className="font-semibold">Left out</p>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-muted">
            {view.dropped.map((d, i) => (
              <li key={i}>
                {d.person} on {d.question}: “{d.quote}” {d.why}.
              </li>
            ))}
          </ul>
        </div>
      )}
      {view.named.length > 0 && (
        <div className="text-sm">
          <p className="font-semibold">Named, with nothing to record</p>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-muted">
            {view.named.map((n, i) => (
              <li key={i}>
                {n.person}: “{n.words}”
              </li>
            ))}
          </ul>
        </div>
      )}
      {pageText}
    </div>
  )
}
