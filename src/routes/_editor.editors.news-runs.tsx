import { Link, createFileRoute } from '@tanstack/react-router'
import { NewsRunView, RunLine, useNewsRun, useRunList } from '../components/NewsSearch.tsx'
import { Syncing } from '../components/bits.tsx'
import { EditorsHead } from '../components/EditorsArea.tsx'
import { headTitle } from '../components/PageTitle.tsx'

type RunsSearch = { run?: string }

export const Route = createFileRoute('/_editor/editors/news-runs')({
  component: NewsRuns,
  head: () => headTitle('Search runs'),
  validateSearch: (s: Record<string, unknown>): RunsSearch => ({ run: typeof s.run === 'string' && s.run ? s.run : undefined }),
})

function NewsRuns() {
  const search = Route.useSearch()
  const runs = useRunList()
  const list = runs.data?.runs ?? []
  const chosenId = search.run ?? list[0]?.id ?? null
  const chosen = useNewsRun(chosenId)

  return (
    <div className="space-y-6">
      <EditorsHead
        title="Search runs"
        about="Every run of the news search, scheduled or started by an editor, newest first, with each search it made and what became of each article it read."
      />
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
                  to="/editors/news-runs"
                  search={{ run: run.id }}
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
    </div>
  )
}
