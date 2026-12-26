import { Link, createFileRoute } from '@tanstack/react-router'
import { memo, useState } from 'react'
import { MAX_PAST_MONTHS, pastMonths, pastSearchSchema, type NewsRun } from '../../shared/news-run.ts'
import { framedText, type FramedQuestion } from '../../shared/framing.ts'
import { takesEvidenceOn, takesNoEvidence } from '../../shared/schema.ts'
import { StartedRun, useRunList, useStartedRun } from '../components/NewsSearch.tsx'
import { NotFound, Syncing } from '../components/bits.tsx'
import { DayInput } from '../components/DayInput.tsx'
import { Columns, Field } from '../components/form.tsx'
import { PageTitle } from '../components/PageTitle.tsx'
import { pastLine, runSummary } from '../lib/news-trace.ts'
import { plural } from '../lib/position.ts'
import { today, useDates, useTracker } from '../lib/tracker.tsx'

export const Route = createFileRoute('/_editor/q/$slug/past')({ component: PastCoverage })

function PastCoverage() {
  const { slug } = Route.useParams()
  const { tracker, isReady } = useTracker()
  if (!isReady) return <Syncing />
  const question = tracker.questionBySlug.get(slug)
  if (!question) return <NotFound what="question" />
  const root = tracker.rootOf(question)
  return (
    <PastSearchPage
      key={question.id}
      question={question}
      bodyName={tracker.bodyById.get(question.body_id)?.name ?? ''}
      refusal={takesEvidenceOn(question, root, today()) ? null : takesNoEvidence(question, root)}
    />
  )
}

type Asked = { terms: string; from: string; to: string; site: string }

function PastSearchPage({ question, bodyName, refusal }: { question: FramedQuestion; bodyName: string; refusal: string | null }) {
  const day = today()
  const [asked, setAsked] = useState<Asked>({
    terms: `"${question.short_title}" ${bodyName}`.trim(),
    from: '',
    to: question.closed_on && question.closed_on < day ? question.closed_on : day,
    site: '',
  })
  const [problems, setProblems] = useState<string[]>([])
  const started = useStartedRun('/api/editor/past-search', 'The search')
  // The list is read again when a run starts and when it ends, since it is recorded a moment after it is asked for.
  const earlier = useRunList(question.id, `${started.runId} ${started.ended}`)
  const set = (field: 'terms' | 'site') => (e: { target: { value: string } }) => setAsked({ ...asked, [field]: e.target.value })
  const searches = pastMonths(asked, day).length

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const parsed = pastSearchSchema.safeParse({ ...asked, question_id: question.id })
    setProblems(parsed.success ? [] : parsed.error.issues.map((issue) => issue.message))
    if (parsed.success) void started.start(parsed.data)
  }

  return (
    <div className="space-y-6">
      <PageTitle>{`Past coverage of ${question.short_title}`}</PageTitle>
      <div className="space-y-2">
        <Link to="/q/$slug/edit" params={{ slug: question.slug }} className="link text-sm">
          ← Edit {question.short_title}
        </Link>
        <h1 className="h-page">Search past coverage</h1>
        <p>
          <Link to="/q/$slug" params={{ slug: question.slug }} className="link">
            {framedText(question)}
          </Link>
        </p>
        <p className="max-w-3xl text-muted">
          The scheduled search covers open questions in the month it runs. This one searches an earlier stretch of time for this question, open or closed. What it finds is read the same way and goes to the{' '}
          <Link to="/q/$slug/review" params={{ slug: question.slug }} className="link">
            review queue
          </Link>
          , each article with its publish date.
        </p>
      </div>

      <Columns side={<EarlierSearches runs={earlier.data?.runs} failure={earlier.failure} onRefill={setAsked} />}>
        {refusal ? (
          <p className="card p-4 font-bold">{refusal}</p>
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
            <div className="grid gap-4 @md:grid-cols-2">
              <Field label="From" id="from">
                <DayInput id="from" value={asked.from} onChange={(from) => setAsked({ ...asked, from })} max={day} required />
              </Field>
              <Field label="To" id="to">
                <DayInput id="to" value={asked.to} onChange={(to) => setAsked({ ...asked, to })} required />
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
      </Columns>
    </div>
  )
}

const EarlierSearches = memo(function EarlierSearches({ runs, failure, onRefill }: { runs: NewsRun[] | undefined; failure: string | null; onRefill: (asked: Asked) => void }) {
  const { formatDate, formatTime } = useDates()
  return (
    <section aria-labelledby="earlier-searches" className="card space-y-3 p-4 sm:p-6">
      <h2 id="earlier-searches" className="text-lg font-extrabold">
        Searches made for this question
      </h2>
      {failure && <p className="font-bold">{failure}</p>}
      {!runs ? (
        !failure && <Syncing />
      ) : runs.length === 0 ? (
        <p className="text-sm text-muted">None yet.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {runs.map((run) => {
            const { past } = run
            if (!past) return null
            const started = formatTime(run.started_at)
            return (
              <li key={run.id} className="space-y-1 py-2 text-sm">
                <p className="font-bold">{pastLine(past, formatDate)}</p>
                <p className="text-muted">
                  {started} · {runSummary(run, new Date())}
                </p>
                <p className="flex flex-wrap gap-4">
                  <Link to="/editors/news-reader" search={{ tab: 'past-searches', run: run.id }} className="link">
                    Steps <span className="sr-only">of the search started {started}</span>
                  </Link>
                  <button type="button" className="link cursor-pointer" onClick={() => onRefill({ terms: past.terms, from: past.from, to: past.to, site: past.site ?? '' })}>
                    Fill in the form with this search <span className="sr-only">started {started}</span>
                  </button>
                </p>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
})
