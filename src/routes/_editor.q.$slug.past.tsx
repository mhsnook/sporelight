import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { MAX_PAST_MONTHS, monthsBetween, pastSearchSchema, type NewsRun } from '../../shared/news-run.ts'
import type { Question } from '../../shared/schema.ts'
import { StartedRun, useEditorJson, useStartedRun } from '../components/NewsSearch.tsx'
import { NotFound, Syncing } from '../components/bits.tsx'
import { Field } from '../components/form.tsx'
import { pastLine, runStatus, runSummary, startedAt } from '../lib/news-trace.ts'
import { plural } from '../lib/position.ts'
import { today, useTracker } from '../lib/tracker.tsx'

export const Route = createFileRoute('/_editor/q/$slug/past')({ component: PastCoverage })

function PastCoverage() {
  const { slug } = Route.useParams()
  const { tracker, isReady } = useTracker()
  if (!isReady) return <Syncing />
  const question = tracker.questionBySlug.get(slug)
  if (!question) return <NotFound what="question" />
  return <PastSearchPage key={question.id} question={question} bodyName={tracker.bodyById.get(question.body_id)?.name ?? ''} />
}

const LIST_POLL_MS = 5000

type Asked = { terms: string; from: string; to: string; site: string }

function PastSearchPage({ question, bodyName }: { question: Question; bodyName: string }) {
  const day = today()
  const [asked, setAsked] = useState<Asked>({
    terms: `"${question.short_title}" ${bodyName}`.trim(),
    from: '',
    to: question.closed_on && question.closed_on < day ? question.closed_on : day,
    site: '',
  })
  const [problems, setProblems] = useState<string[]>([])
  const started = useStartedRun('/api/editor/past-search', 'The search')
  const earlier = useEditorJson<{ runs: NewsRun[] }>(
    `/api/editor/news-runs?past_of=${encodeURIComponent(question.id)}`,
    LIST_POLL_MS,
    // A run just started is listed once the Worker has recorded it, which can be after the list was first read.
    (d) => !d || d.runs.some((r) => !runStatus(r, new Date()).finished) || (started.runId !== null && !started.wasRefused && !d.runs.some((r) => r.id === started.runId)),
    started.runId,
  )
  const set = (field: keyof Asked) => (e: { target: { value: string } }) => setAsked({ ...asked, [field]: e.target.value })
  const searches = monthsBetween(asked.from, asked.to < day ? asked.to : day).length

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const parsed = pastSearchSchema.safeParse({ ...asked, question_id: question.id })
    setProblems(parsed.success ? [] : parsed.error.issues.map((issue) => issue.message))
    if (parsed.success) void started.start(parsed.data)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-2">
        <Link to="/q/$slug/edit" params={{ slug: question.slug }} className="link text-sm">
          ← Edit {question.short_title}
        </Link>
        <h1 className="h-page">Search past coverage</h1>
        <p>
          <Link to="/q/$slug" params={{ slug: question.slug }} className="link">
            {question.title}
          </Link>
        </p>
        <p className="text-muted">
          The scheduled search covers open questions in the month it runs. This one searches an earlier stretch of time for this question, open or closed. What it finds is read the same way and goes to the{' '}
          <Link to="/news/review" className="link">
            review queue
          </Link>
          , each article with its publish date.
        </p>
      </div>

      {question.archived_at ? (
        <p className="card p-4 font-bold">This question is archived, so nothing more is added to its record.</p>
      ) : (
        <form onSubmit={submit} className="card space-y-4 p-4 sm:p-6" aria-label="Search past coverage">
          {problems.length > 0 && (
            <div role="alert" className="rounded-xl border-2 border-oppose bg-surface p-4 text-sm">
              <ul className="list-disc space-y-1 pl-5">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          <Field label="Search for" id="terms" hint="The words the coverage would use, such as the name of the bill. Each search adds a month and year to them.">
            <input id="terms" className="field" value={asked.terms} onChange={set('terms')} maxLength={300} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From" id="from">
              <input id="from" type="date" className="field" value={asked.from} onChange={set('from')} max={day} required />
            </Field>
            <Field label="To" id="to">
              <input id="to" type="date" className="field" value={asked.to} onChange={set('to')} required />
            </Field>
          </div>
          <Field label="Only on this site" id="site" optional hint="A host name such as example.com, or the address of any page on the site. Results from anywhere else are left unread.">
            <input id="site" className="field" value={asked.site} onChange={set('site')} />
          </Field>
          <p className="text-sm text-muted">
            The search cannot be limited by date, so each month in the range is searched for by name, at most {MAX_PAST_MONTHS} months in a run. Articles from outside the range can come back, and are read like the rest. A run
            reads a limited number of articles: run the same search again to read what was left, and articles already read for this question are skipped.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="btn btn-primary" disabled={started.running}>
              {started.running ? 'Searching…' : 'Search past coverage'}
            </button>
            {searches > 0 && <span className="text-sm text-muted">{plural(searches, 'search', 'searches')}</span>}
          </div>
        </form>
      )}

      <StartedRun started={started} />

      <section aria-labelledby="earlier-searches" className="card space-y-3 p-4 sm:p-6">
        <h2 id="earlier-searches" className="text-lg font-extrabold">
          Searches made for this question
        </h2>
        {earlier.failure && <p className="font-bold">{earlier.failure}</p>}
        {!earlier.data ? (
          !earlier.failure && <Syncing />
        ) : earlier.data.runs.length === 0 ? (
          <p className="text-sm text-muted">None yet.</p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {earlier.data.runs.map(
              (run) =>
                run.past && (
                  <li key={run.id} className="space-y-1 py-2 text-sm">
                    <p className="font-bold">{pastLine(run.past).replace(/^Past coverage: /, '')}</p>
                    <p className="text-muted">
                      {startedAt(run)} · {runSummary(run, new Date())}
                    </p>
                    <p className="flex flex-wrap gap-4">
                      <Link to="/news/runs" search={{ run: run.id }} className="link">
                        Steps <span className="sr-only">of the search started {startedAt(run)}</span>
                      </Link>
                      <button type="button" className="link cursor-pointer" onClick={() => setAsked({ terms: run.past!.terms, from: run.past!.from, to: run.past!.to, site: run.past!.site ?? '' })}>
                        Fill in the form with this search <span className="sr-only">started {startedAt(run)}</span>
                      </button>
                    </p>
                  </li>
                ),
            )}
          </ul>
        )}
      </section>
    </div>
  )
}
