import { Link, createFileRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { NewsReader } from '../../shared/news-run.ts'
import { RunLine, useEditorJson, useRunList } from '../components/NewsSearch.tsx'
import { Syncing } from '../components/bits.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { queueReason, scheduleText } from '../lib/news-trace.ts'
import { plural } from '../lib/position.ts'

export const Route = createFileRoute('/_editor/news/reader')({ component: NewsReaderPage, head: () => headTitle('News reader') })

const PROVIDER_NAME: Record<string, string> = { exa: 'Exa' }
const providerName = (id: string) => PROVIDER_NAME[id] ?? id

function NewsReaderPage() {
  const { data: reader, failure } = useEditorJson<NewsReader>('/api/editor/news-reader', 0, () => false)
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
          reviews it. Its settings are fixed in the site’s code and cannot be changed here.
        </p>
      </header>
      {failure && <p className="font-bold">{failure}</p>}
      {reader ? <Settings reader={reader} /> : !failure && <Syncing />}
      <LatestRuns />
    </div>
  )
}

function Settings({ reader }: { reader: NewsReader }) {
  const { paused } = reader.queue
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
            <p className="card p-5">No open question is marked as in the news, so the daily search has nothing to look for.</p>
          )}
          <p className="mt-3 text-sm text-muted">An editor marks a question as in the news on its edit page. Questions that have closed or been archived, and those of a demo body, are left out.</p>
        </section>
      </div>
      <div className="space-y-6">
        <section aria-label="Daily search" className="card space-y-4 p-5">
          <Connections provider={providerName(reader.search_provider)} />
          <div className="space-y-1 border-t border-line pt-4">
            <p className="font-extrabold">{paused ? 'The daily search is paused.' : 'The daily search is on.'}</p>
            <p>{queueReason(reader.queue)}</p>
            <p className="text-sm text-muted">
              The daily search is skipped while automated proposals are waiting and no editor has reviewed one in the last {reader.queue.review_lasts_hours} hours. It goes ahead at its next time after a review. An editor can start a search from the review queue
              at any time.
            </p>
          </div>
        </section>
        <section aria-label="Rules" className="card px-5 py-2">
          <dl className="divide-y divide-line">
            <Rule name="Checks for news" value={scheduleText(reader.schedule)}>
              One run reads at most {plural(reader.max_reads, 'article', 'articles')}. The rest wait for the next run.
            </Rule>
            <Rule name="Keeps a quote only if" value="Its words are found in the article">
              The words are looked for in the text fetched from the article. Differences in case, spacing, quote marks and dashes are ignored. An article that could not be read is queued with its search excerpt, which is not checked
              and is not put on the record.
            </Rule>
          </dl>
        </section>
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

function Rule({ name, value, children }: { name: string; value: string; children: ReactNode }) {
  return (
    <div className="py-3">
      <dt className="text-sm font-bold">{name}</dt>
      <dd className="text-lg font-extrabold">{value}</dd>
      <dd className="mt-1 text-sm text-muted">{children}</dd>
    </div>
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
