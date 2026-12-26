import { Link } from '@tanstack/react-router'
import { NewsRunView, RunLine, useNewsRun, useRunList } from './NewsSearch.tsx'
import { Syncing } from './bits.tsx'

// Every run of the news search, with the one asked for open beside the list, or else the newest.
export function PastSearches({ runId }: { runId: string | undefined }) {
  const runs = useRunList()
  const list = runs.data?.runs ?? []
  const chosenId = runId ?? list[0]?.id ?? null
  const chosen = useNewsRun(chosenId)

  return (
    <section aria-label="Past searches" className="space-y-6">
      <p className="max-w-3xl text-muted">
        Every run of the news search, scheduled or started by an editor, newest first, with each search it made and what became of each article it read.
      </p>
      {runs.failure && <p className="font-bold">{runs.failure}</p>}
      {!runs.data ? (
        <Syncing />
      ) : list.length === 0 ? (
        <p className="card bg-mint p-6 text-center font-bold">No run has been recorded yet.</p>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 @4xl:grid-cols-[320px_minmax(0,1fr)]">
          <ol aria-label="Runs" className="flex flex-col gap-2">
            {list.map((run) => (
              <li key={run.id}>
                <Link
                  to="/editors/news-reader"
                  search={{ tab: 'past-searches', run: run.id }}
                  className={`block rounded-[14px] border-2 border-ink px-3.5 py-2.5 hover:shadow-hard-md ${run.id === chosenId ? 'bg-mint shadow-hard-md' : 'bg-surface'}`}
                >
                  <RunLine run={run} />
                </Link>
              </li>
            ))}
          </ol>
          <div className="@4xl:-mt-5">
            {chosen.data ? <NewsRunView run={chosen.data.run} steps={chosen.data.steps} failure={chosen.failure} /> : chosen.failure ? <p className="font-bold">{chosen.failure}</p> : <Syncing />}
          </div>
        </div>
      )}
    </section>
  )
}
