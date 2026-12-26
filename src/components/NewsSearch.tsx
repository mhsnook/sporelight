import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { NewsRun, NewsStep, ReadOutcome } from '../../shared/news-run.ts'
import { onReset } from '../lib/db.ts'
import { pastLine, runStatus, runSummary, traceOf, traceTotals, type TraceRow } from '../lib/news-trace.ts'
import { plural } from '../lib/position.ts'
import { createTabState, useTabState } from '../lib/tab-state.ts'
import { ProgressBar } from './bits.tsx'
import { useDates } from '../lib/tracker.tsx'

const POLL_MS = 1500

// The last answer from each path read with `keep`, until the page reloads or someone else signs in.
const keptAnswers = new Map<string, unknown>()
onReset(() => keptAnswers.clear())

// Fetches an editor endpoint, and again every `pollMs` for as long as `stillChanging` says the answer may change.
// A 404 counts as not there yet. A change of `reloadKey` fetches again and keeps what is shown meanwhile.
// With `keep`, a later visit shows the last answer at once while it is fetched again. `isFresh` says that this visit's own request has been answered or has failed.
export function useEditorJson<T>(path: string | null, pollMs: number, stillChanging: (data: T | undefined) => boolean, reloadKey: string | null = null, keep = false) {
  const keptAt = (at: string | null) => (keep && at ? (keptAnswers.get(at) as T | undefined) : undefined)
  const [data, setData] = useState(() => keptAt(path))
  const [failure, setFailure] = useState<string | null>(null)
  const [isFresh, setIsFresh] = useState(false)
  const changing = useRef(stillChanging)
  changing.current = stillChanging
  const shownPath = useRef(path)
  useEffect(() => {
    if (shownPath.current !== path) setData(keptAt(path))
    shownPath.current = path
    setFailure(null)
    if (!path) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let latest: T | undefined
    const load = async () => {
      try {
        const res = await fetch(path)
        if (res.ok) latest = (await res.json()) as T
        else if (res.status !== 404) throw new Error(`${path} answered ${res.status}.`)
        if (stopped) return
        if (keep) keptAnswers.set(path, latest)
        setData(latest)
        setFailure(null)
      } catch (err) {
        if (!stopped) setFailure(err instanceof Error ? err.message : String(err))
      }
      if (stopped) return
      setIsFresh(true)
      if (changing.current(latest)) timer = setTimeout(load, pollMs)
    }
    void load()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [path, pollMs, reloadKey])
  return { data, failure, isFresh }
}

type RunWithSteps = { run: NewsRun; steps: NewsStep[] }

export function useNewsRun(runId: string | null) {
  return useEditorJson<RunWithSteps>(runId && `/api/editor/news-runs/${runId}`, POLL_MS, (d) => !runStatus(d?.run ?? null, new Date()).finished)
}

const LIST_POLL_MS = 5000

// The latest runs, read again while any of them is unfinished and whenever `reloadKey` changes.
// With a question, only the searches of past coverage made for it.
export const useRunList = (pastOfQuestion: string | null = null, reloadKey: string | null = null, keep = false) =>
  useEditorJson<{ runs: NewsRun[] }>(
    `/api/editor/news-runs${pastOfQuestion ? `?past_of=${encodeURIComponent(pastOfQuestion)}` : ''}`,
    LIST_POLL_MS,
    (d) => !d || d.runs.some((r) => !runStatus(r, new Date()).finished),
    reloadKey,
    keep,
  )

// One run in a list of runs: when it started, who started it and what it added up to.
export function RunLine({ run }: { run: NewsRun }) {
  const { formatTime } = useDates()
  return (
    <>
      <span className="flex items-baseline justify-between gap-2 font-bold">
        {formatTime(run.started_at)}
        <span className="tag shrink-0 text-faint">{run.started_by === 'cron' ? 'scheduled' : run.past ? 'editor · past coverage' : 'editor'}</span>
      </span>
      <span className="block text-sm text-muted">{runSummary(run, new Date())}</span>
    </>
  )
}

// The reason the Worker gave for refusing, if it gave one.
export const refusalIn = async (res: Response) => ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error

// `answered`: the request that started the run has ended, and the run with it, whatever its record says.
type Started = { runId: string | null; startFailure: string | null; answered: boolean }
const NOT_STARTED: Started = { runId: null, startFailure: null, answered: false }
// Kept while the editor reviews cards on other pages, so a search still going is shown, and not started twice, when they come back.
const newsSearchRun = createTabState(NOT_STARTED)

// Starts a run at an editor endpoint, under an id chosen here so its steps can be followed while the request is still open.
// `what` names the search in the message shown when it could not be started. The run is forgotten when the page is
// left, unless `kept` is given to hold it.
export function useStartedRun(path: string, what: string, kept?: typeof newsSearchRun) {
  const [own] = useState(() => createTabState(NOT_STARTED))
  const state = kept ?? own
  const { runId, startFailure, answered } = useTabState(state)
  const { data, failure } = useNewsRun(runId)
  const run = data?.run ?? null
  const ended = runStatus(run, new Date()).finished || answered

  async function start(asked: Record<string, unknown> = {}) {
    const id = crypto.randomUUID()
    state.set({ runId: id, startFailure: null, answered: false })
    const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...asked, run_id: id }) }).catch((err: unknown) => err)
    // The run records its own outcome. Only a request that never reached it needs saying here.
    let startFailure: string | null = null
    if (!(res instanceof Response)) startFailure = `${what} could not be started: ${String(res)}`
    else if (!res.ok && res.status !== 500) {
      const refusal = await refusalIn(res)
      startFailure = `${what} could not be started (${res.status}${typeof refusal === 'string' ? `: ${refusal}` : ''}).`
    }
    if (state.get().runId === id) state.set({ runId: id, startFailure, answered: true })
  }

  return { runId, run, steps: data?.steps ?? [], failure: startFailure ?? failure, ended, running: runId !== null && !ended, start, close: () => state.set(NOT_STARTED) }
}

// The run a page started, with a link to it among every run and, once it has ended, a way to put it away.
export function StartedRun({ started }: { started: ReturnType<typeof useStartedRun> }) {
  if (!started.runId) return null
  return (
    <NewsRunView
      run={started.run}
      steps={started.steps}
      failure={started.failure}
      actions={
        <>
          <Link to="/editors/news-reader" search={{ tab: 'past-searches', run: started.runId }} className="link">
            Every run
          </Link>
          {started.ended && (
            <button type="button" className="link cursor-pointer" onClick={started.close}>
              Close
            </button>
          )}
        </>
      }
    />
  )
}

// The button that starts a run, and the run it started below, on a row of its own.
export function NewsSearch() {
  const started = useStartedRun('/api/editor/news-search', 'The news search', newsSearchRun)
  return (
    <>
      <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto">
        <button type="button" className="btn btn-sm" onClick={() => started.start()} disabled={started.running} title="Searches the news for questions marked as in the news">
          {started.running ? 'Searching…' : 'Search the news now'}
        </button>
        <Link to="/editors/news-reader" search={{ tab: 'past-searches' }} className="link text-sm font-semibold">
          Past searches
        </Link>
      </div>
      {started.runId && (
        <div className="basis-full">
          <StartedRun started={started} />
        </div>
      )}
    </>
  )
}

const MARK: Record<'search' | 'stopped_reading' | 'stopped' | 'reading' | ReadOutcome, { glyph: string; className: string }> = {
  search: { glyph: '⌕', className: 'border-ink bg-surface' },
  reading: { glyph: '', className: 'border-ink border-t-transparent bg-surface animate-spin' },
  queued: { glyph: '✓', className: 'border-ink bg-support text-white' },
  lead: { glyph: '~', className: 'border-ink bg-surface' },
  nothing: { glyph: '–', className: 'border-line bg-surface text-faint' },
  failed: { glyph: '✕', className: 'border-ink bg-oppose text-white' },
  stopped_reading: { glyph: '!', className: 'border-ink bg-mixed' },
  stopped: { glyph: '!', className: 'border-ink bg-oppose text-white' },
}

const rowMark = (row: TraceRow) => MARK[row.kind === 'article' ? row.state : row.kind]
const questionOf = (row: TraceRow | undefined) => (row && (row.kind === 'search' || row.kind === 'article') ? row.question : null)

function rowText(row: TraceRow) {
  if (row.kind === 'stopped' || row.kind === 'stopped_reading') {
    return row.kind === 'stopped' ? { lead: 'Stopped', rest: row.reason } : { lead: 'Stopped reading articles', rest: `${row.reason} Articles found after this are left for the next run.` }
  }
  if (row.kind === 'search') return { lead: `Searched for ${row.query}`, rest: `${plural(row.hits, 'result', 'results')}, ${row.named} naming someone on the roster` }
  const rest = {
    reading: 'Reading…',
    queued: `Queued ${plural(row.queued, 'entry', 'entries')}`,
    lead: `Not read, queued as a lead: ${row.detail ?? ''}`,
    nothing: row.detail ? `Nothing queued: ${row.detail}` : 'Nothing on the question',
    failed: `Not queued: ${row.detail ?? ''} The next run tries it again.`,
  }[row.state]
  return { lead: row.title ?? row.url, rest }
}

// One run: a bar for how many of its searches are done, its totals, and its steps, newest last.
export function NewsRunView({ run, steps, failure, actions }: { run: NewsRun | null; steps: NewsStep[]; failure?: string | null; actions?: ReactNode }) {
  const { formatDate } = useDates()
  const list = useRef<HTMLOListElement>(null)
  const trace = traceOf(steps)
  const totals = traceTotals(trace)
  const status = runStatus(run, new Date())
  const endedEarly = status.finished && (run?.outcome !== 'searched' || totals.searchesDone < trace.searchesTotal)
  const deferred = status.report?.deferred ?? 0
  useEffect(() => {
    if (!status.finished) list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [trace.rows.length, status.finished])

  return (
    <section aria-label="News search" className="card mt-5 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-black">{status.heading}</h2>
        {actions && <span className="flex gap-4 text-sm font-semibold">{actions}</span>}
      </div>
      {run?.past && <p className="mt-1 text-sm text-muted">Past coverage: {pastLine(run.past, formatDate)}</p>}
      <ProgressBar
        label="Searches done"
        done={totals.searchesDone}
        total={trace.searchesTotal}
        className="mt-3 h-3"
        fillClassName={endedEarly ? 'bg-oppose' : 'bg-support'}
      />
      <p className="mt-2 text-sm text-muted tabular-nums">
        {totals.searchesDone} of {trace.searchesTotal} searches · {plural(totals.reads, 'article', 'articles')} read, at most {trace.maxReads} a run · {totals.queued} queued
        {totals.failed ? ` · ${totals.failed} not queued` : ''}
        {deferred ? ` · ${deferred} left for the next run` : ''}
      </p>
      {(failure || (status.note && !status.report?.error)) && <p className="mt-2 font-bold">{failure ?? status.note}</p>}
      {trace.rows.length > 0 && (
        <ol ref={list} aria-label="Steps" className="mt-3 flex max-h-96 flex-col gap-1.5 overflow-y-auto border-l-2 border-line pr-1 pl-3">
          {trace.rows.map((row, i) => {
            const mark = rowMark(row)
            const { lead, rest } = rowText(row)
            const question = questionOf(row)
            return (
              <li key={i} className="text-sm">
                {question !== null && question !== questionOf(trace.rows[i - 1]) && <p className="tag mt-1.5 mb-1 text-faint">{question}</p>}
                <div className="flex items-start gap-2.5">
                  <span aria-hidden className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 text-[11px] leading-none font-black ${mark.className}`}>
                    {mark.glyph}
                  </span>
                  <span className="min-w-0">
                    <span className="font-bold break-words">
                      {row.kind === 'article' ? (
                        <a href={row.url} target="_blank" rel="noreferrer" className="link">
                          {lead}
                        </a>
                      ) : (
                        lead
                      )}
                    </span>
                    <span className="block text-muted">{rest}</span>
                  </span>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
