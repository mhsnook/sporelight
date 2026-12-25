import { Link, createFileRoute } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'
import { FREQUENCIES, NAME_NEAR_CHARS, frequencyOf, providerName, type NewsReader, type ReaderSettings } from '../../shared/news-run.ts'
import { RunLine, refusalIn, useEditorJson, useRunList } from '../components/NewsSearch.tsx'
import { Syncing } from '../components/bits.tsx'
import { Field } from '../components/form.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { postAsReader } from '../lib/auth.ts'
import { errorText } from '../lib/errors.ts'
import { FREQUENCY_NAMES, dailyMost, queueReason, scheduleText } from '../lib/news-trace.ts'
import { plural } from '../lib/position.ts'
import { useDates } from '../lib/tracker.tsx'

export const Route = createFileRoute('/_editor/news/reader')({ component: NewsReaderPage, head: () => headTitle('News reader') })

const READER_PATH = '/api/editor/news-reader'

function NewsReaderPage() {
  const { data, failure } = useEditorJson<NewsReader>(READER_PATH, 0, () => false)
  const [saved, setSaved] = useState<NewsReader>()
  const reader = saved ?? data
  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <p className="flex flex-wrap gap-x-4 text-sm">
          <Link to="/news/review" className="link font-semibold">
            Review queue
          </Link>
          <Link to="/news/runs" className="link font-semibold">
            News search runs
          </Link>
        </p>
        <h1 className="h-page">News reader</h1>
        <p className="max-w-2xl text-muted">
          An AI agent that searches the news on the questions marked as in the news, reads the articles it finds and fills in review cards. What it finds counts on the record, marked as not checked, until an editor
          reviews it. Editors choose how often it searches and how strictly it keeps quotes. Its other settings are fixed in the site’s code.
        </p>
      </header>
      {failure && <p className="font-bold">{failure}</p>}
      {reader ? <Settings reader={reader} onSaved={setSaved} /> : !failure && <Syncing />}
      <LatestRuns />
    </div>
  )
}

function Settings({ reader, onSaved }: { reader: NewsReader; onSaved: (reader: NewsReader) => void }) {
  const { formatTime } = useDates()
  const asked = reader.settings.frequency === 'asked'
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        <section aria-label="Connections" className="card px-5 py-2">
          <dl className="divide-y divide-line">
            <Setting name="Model provider">Cloudflare AI Gateway</Setting>
            <Setting name="Gateway">
              <code>{reader.gateway}</code>
            </Setting>
            <Setting name="Model">
              <code className="break-all">{reader.model}</code>
            </Setting>
            <Setting name="API key">None needed: bound to the Worker</Setting>
            <Setting name="Web search">{providerName(reader.search_provider)}, through the same gateway</Setting>
          </dl>
        </section>
        <section>
          <h2 className="mb-3 text-xl font-extrabold">Questions it searches for</h2>
          {reader.questions.length > 0 ? (
            <ul className="card px-5 py-2">
              {reader.questions.map((q) => (
                <li key={q.slug} className="py-1.5">
                  <Link to="/q/$slug" params={{ slug: q.slug }} className="link font-semibold">
                    {q.short_title}
                  </Link>{' '}
                  <span className="text-sm text-muted">{q.body_name}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="card p-5">No open question is marked as in the news, so the search has nothing to look for.</p>
          )}
          <p className="mt-3 text-sm text-muted">An editor marks a question as in the news on its edit page. Questions that have closed or been archived, and those of a demo body, are left out.</p>
        </section>
      </div>
      <div className="space-y-6">
        <section aria-label="Scheduled search" className="card space-y-4 p-5">
          <Connections provider={providerName(reader.search_provider)} />
          <div className="space-y-1 border-t border-line pt-4">
            <p className="font-extrabold">The scheduled search is {asked ? 'off' : reader.queue.paused ? 'paused' : 'on'}.</p>
            {!asked && <p>{queueReason(reader.queue, formatTime)}</p>}
            <p className="text-sm text-muted">
              {!asked &&
                `A scheduled search is skipped while automated proposals are waiting and no editor has reviewed one in the last ${reader.queue.review_lasts_hours} hours. The first one due after a review goes ahead. `}
              An editor can start a search from the review queue at any time.
            </p>
          </div>
        </section>
        <Choices reader={reader} onSaved={onSaved} />
      </div>
    </div>
  )
}

function Setting({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
      <dt className="font-bold">{name}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  )
}

// What editors choose. Each choice is saved as it is made, and shown once it is saved.
function Choices({ reader, onSaved }: { reader: NewsReader; onSaved: (reader: NewsReader) => void }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { frequency, name_near_quote } = reader.settings
  const most = dailyMost(frequency, reader)

  async function save(change: Partial<ReaderSettings>) {
    setSaving(true)
    setError(null)
    try {
      const res = await postAsReader(READER_PATH, change)
      if (!res.ok) throw new Error(String((await refusalIn(res)) ?? `The site answered ${res.status}.`))
      onSaved({ ...reader, ...((await res.json()) as Pick<NewsReader, 'settings'>) })
    } catch (err) {
      setError(`Not saved: ${errorText(err)}`)
    }
    setSaving(false)
  }

  return (
    <section aria-label="Rules" className="card divide-y divide-line px-5 py-2">
      <div className="space-y-2 py-3">
        <Field label="Searches the news" id="reader-frequency">
          <select id="reader-frequency" className="field" disabled={saving} value={frequency} onChange={(e) => save({ frequency: frequencyOf(e.target.value) })}>
            {FREQUENCIES.map((choice) => {
              const { searches, modelCalls } = dailyMost(choice, reader)
              return (
                <option key={choice} value={choice}>
                  {FREQUENCY_NAMES[choice]}
                  {choice !== 'asked' && `: ${plural(searches, 'search', 'searches')}, ${plural(modelCalls, 'model call', 'model calls')}`}
                </option>
              )
            })}
          </select>
        </Field>
        <p className="text-sm">
          {scheduleText(frequency, reader.schedule)}
          {frequency !== 'asked' && ` At most ${plural(most.searches, 'search', 'searches')} and ${plural(most.modelCalls, 'model call', 'model calls')} a day, for the questions in the news now.`}
        </p>
        <p className="text-sm text-muted">
          One run makes {plural(reader.searches_per_question, 'search', 'searches')} for each question in the news and reads at most {plural(reader.max_reads, 'article', 'articles')}, each with one model call. The rest wait for the
          next run. After a change to a more frequent choice, the first search can start within the hour.
        </p>
      </div>
      <div className="py-3">
        <p className="text-sm font-bold">Keeps a quote only if</p>
        <p className="text-lg font-extrabold">Its words are found in the article</p>
        <p className="mt-1 text-sm text-muted">
          The words are looked for in the text fetched from the article. Differences in case, spacing, quote marks and dashes are ignored. An article that could not be read is queued with its search excerpt, which is not checked and
          is not put on the record. This rule is always on.
        </p>
        <label className="mt-3 flex cursor-pointer items-start gap-2 has-disabled:cursor-default">
          <input type="checkbox" checked={name_near_quote} disabled={saving} onChange={(e) => save({ name_near_quote: e.target.checked })} className="mt-1 size-4 shrink-0 accent-ink" />
          <span className="font-bold">Also require that the article names the speaker within {NAME_NEAR_CHARS} characters of the quote</span>
        </label>
        <p className="mt-1 pl-6 text-sm text-muted">
          A last name alone counts if the article gives the full name elsewhere, unless it is also a common word, such as Green. For a statement, the name has to be outside the quote marks. For a vote, a signature or another act,
          it can be in the quoted sentence. A change applies to articles read from then on.
        </p>
      </div>
      {error && (
        <p role="alert" className="py-3 text-sm text-oppose">
          {error}
        </p>
      )}
    </section>
  )
}

const Node = ({ children }: { children: string }) => <span className="rounded-xl border-2 border-ink bg-surface px-3.5 py-2 text-sm font-extrabold shadow-hard-sm">{children}</span>

// What the settings list says, drawn: the search and the model are both reached through the gateway.
function Connections({ provider }: { provider: string }) {
  const line = <span className="h-4 border-l-2 border-ink" />
  return (
    <div aria-hidden className="flex flex-col items-center text-center">
      <Node>Sporelight</Node>
      {line}
      <Node>Cloudflare AI Gateway</Node>
      {line}
      <Node>{`${provider} web search and the model`}</Node>
    </div>
  )
}

const RUNS_SHOWN = 5

function LatestRuns() {
  const { data, failure } = useRunList()
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-extrabold">Latest runs</h2>
        <Link to="/news/runs" className="link text-sm font-semibold">
          Every run
        </Link>
      </div>
      {failure && <p className="font-bold">{failure}</p>}
      {data?.runs.length === 0 && <p className="card p-5">No run has been recorded yet.</p>}
      {data && data.runs.length > 0 && (
        <ol aria-label="Latest runs" className="card divide-y divide-line overflow-hidden">
          {data.runs.slice(0, RUNS_SHOWN).map((run) => (
            <li key={run.id}>
              <Link to="/news/runs" search={{ run: run.id }} className="block px-5 py-3 hover:bg-mint">
                <RunLine run={run} />
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
