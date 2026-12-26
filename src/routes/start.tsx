import { Link, createFileRoute, useLocation } from '@tanstack/react-router'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { framedText, type FramedQuestion } from '../../shared/framing.ts'
import type { NewsReader, NewsRun } from '../../shared/news-run.ts'
import type { Body } from '../../shared/schema.ts'
import { useSession, useSignedIn } from '../lib/auth.ts'
import { db, useSyncGeneration } from '../lib/db.ts'
import { errorText } from '../lib/errors.ts'
import { queueReason, runStatus, runSummary } from '../lib/news-trace.ts'
import { plural } from '../lib/position.ts'
import { STAGES, type News, type Stage, type StageState, type Start } from '../lib/start.ts'
import { useProposals, useStart } from '../lib/start-rows.ts'
import { useDates } from '../lib/tracker.tsx'
import { useEditorJson, useRunList } from '../components/NewsSearch.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { openSignIn } from '../components/SignIn.tsx'
import { StageIcon } from '../components/StageIcon.tsx'

export const Route = createFileRoute('/start')({
  component: StartPage,
  head: () => headTitle('Getting started'),
  // The question the stages are about, by its slug, and the stage shown, or `all` for a list of them.
  validateSearch: (s: Record<string, unknown>): { question?: string; stage?: Shown } => ({
    question: typeof s.question === 'string' && s.question ? s.question : undefined,
    stage: ([...STAGES, 'all'] as const).find((stage) => stage === s.stage),
  }),
})

type Shown = Stage | 'all'

// How long before the reader's settings are asked for again when they could not be read.
const RETRY_MS = 5000

function StartPage() {
  const { role, isPending } = useSession()
  const generation = useSyncGeneration()
  if (isPending) return null
  return role === 'editor' ? <EditorStart key={generation} /> : <WhatAnAccountIsFor />
}

const TITLE: Record<Stage, string> = {
  question: 'Question desk',
  roster: 'Roster desk',
  news: 'News reader',
  people: 'People and trust',
  partners: 'Partners',
  reviews: 'First reviews',
}

const STATE_LABEL: Record<StageState, string> = { to_do: 'To do', under_way: 'Under way', done: 'Done', nothing_now: 'Nothing to do now', not_available: 'Not available yet', checking: 'Checking…', not_known: 'Not known' }

// What the News reader stage reads beside the synced rows.
type Reader = { settings: NewsReader | undefined; runs: NewsRun[] | undefined; failure: string | null }

const SLOW_MS = 5000

// In place of a stage's facts until they arrive.
function Checking() {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS)
    return () => clearTimeout(timer)
  }, [])
  return <p className="font-normal text-muted">{slow ? 'Still checking. The answer is taking longer than usual.' : 'Checking…'}</p>
}

// `fact` is what is on file now, `about` what the stage is for, and `actions` where its work is done, the main one first.
type StageText = { fact: ReactNode; about?: ReactNode; actions?: ReactNode }

function EditorStart() {
  const { question: asked } = Route.useSearch()
  const { id, person, peopleReady } = useSignedIn()
  const navigate = Route.useNavigate()
  const setUpBy = useLocation({ select: (l) => l.state.setUpBy })
  const list = useRunList(null, null, true)
  const isFinished = (run: NewsRun) => runStatus(run, new Date()).finished
  const searching = list.data?.runs.some((r) => !isFinished(r))
  const lastFinished = list.data?.runs.find(isFinished)?.id ?? null
  // Read again when a search ends, which can be the first to have finished.
  const settings = useEditorJson<NewsReader>('/api/editor/news-reader', RETRY_MS, (d) => !d, lastFinished, true)
  const searched = settings.data?.has_searched
  const failure = settings.failure ?? list.failure
  const news = useMemo<News | 'checking' | 'not_known'>(
    () => (searched !== undefined && searching !== undefined ? { searched, searching } : failure ? 'not_known' : 'checking'),
    [searched, searching, failure],
  )
  const proposals = useProposals()
  const start = useStart({ news, proposals, asked })
  const [notSaved, setNotSaved] = useState<string | null>(null)
  const reader: Reader = { settings: settings.data, runs: list.data?.runs, failure }

  // Another stage can be chosen before the write fails, so the page says so and not the stage.
  function markInNews(question: FramedQuestion) {
    setNotSaved(null)
    // The stage they are working on stays in view, whatever the reader answers.
    void navigate({ search: (prev) => ({ ...prev, stage: prev.stage ?? 'news' }), replace: true, resetScroll: false })
    db.questions.update(question.id, (q) => void (q.is_hot = true)).isPersisted.promise.catch((err: unknown) => setNotSaved(`“${question.short_title}” was not marked as in the news: ${errorText(err)}`))
  }

  const text: Record<Stage, StageText> | undefined = start && {
    question: questionText(start),
    roster: rosterText(start),
    news: { fact: <NewsFact reader={reader} start={start} />, about: 'It searches the news for the questions marked as in the news, and reads what it finds for the people on their rosters.', actions: <NewsActions start={start} onMark={markInNews} /> },
    people: peopleText(start),
    partners: PARTNERS,
    reviews: reviewsText(start),
  }
  return (
    <div className="space-y-8">
      {setUpBy === id && <p className="rounded-xl border-2 border-ink bg-mint px-4 py-2.5 font-semibold">You are this site’s first editor.</p>}
      {notSaved && (
        <p role="alert" className="rounded-xl border-2 border-ink bg-oppose/15 px-4 py-2.5 font-bold">
          {notSaved}
        </p>
      )}
      <header className="space-y-2 md:text-center">
        <h1 className="h-section">Getting started</h1>
        <p className="mx-auto max-w-2xl text-balance text-muted sm:text-lg">What this site needs before it can follow a question. The stages can be done in any order.</p>
        {peopleReady && !person?.display_name && (
          <p className="text-sm text-muted">
            You have not chosen a name yet.{' '}
            <Link to="/profile" className="link">
              Choose one on your profile
            </Link>
          </p>
        )}
      </header>
      <Stages start={start} text={text} isFresh={list.isFresh && settings.isFresh} />
    </div>
  )
}

const everyStage = <T,>(value: T) => Object.fromEntries(STAGES.map((stage) => [stage, value])) as Record<Stage, T>
const ALL_CHECKING = everyStage<StageState>('checking')
const CHECKING_TEXT = everyStage<StageText>({ fact: <Checking /> })

// The row of stages, and under it the one chosen or the list of them all. `start` and `text` are left out until the record has arrived.
// `isFresh` says that the news reader has been asked on this visit.
function Stages({ start, text = CHECKING_TEXT, isFresh }: { start: Start | undefined; text: Record<Stage, StageText> | undefined; isFresh: boolean }) {
  const { stage: chosen } = Route.useSearch()
  // With none chosen, the first stage to do on arrival stays in view when it is done, so its result can be read.
  // Which that is can change until everything has been checked on this visit.
  const states = start?.states ?? ALL_CHECKING
  const next: Shown | undefined = start && (start.next ?? 'all')
  const settled = isFresh && next && (next === 'all' || states[next] !== 'checking') ? next : undefined
  const [arrival, setArrival] = useState({ chosen, shown: settled })
  if (arrival.chosen !== chosen || (!arrival.shown && settled)) setArrival({ chosen, shown: settled })
  const shown = chosen ?? arrival.shown ?? next
  return (
    <>
      <Tiles states={states} shown={shown} />
      {!shown ? (
        <div className="text-center">
          <Checking />
        </div>
      ) : shown === 'all' ? (
        <StageList states={states} text={text} />
      ) : (
        <div className="space-y-5">
          <StageCard stage={shown} state={states[shown]} text={text[shown]} />
          <p>
            <Link to="/start" search={(prev) => ({ ...prev, stage: 'all' })} replace resetScroll={false} className="link text-sm font-semibold">
              Every stage in a list
            </Link>
          </p>
        </div>
      )}
    </>
  )
}

const TILE: Record<StageState, string> = {
  to_do: 'border-transparent bg-ink/[0.07]',
  under_way: 'border-ink bg-surface',
  done: 'border-ink bg-surface',
  nothing_now: 'border-transparent bg-ink/[0.07]',
  not_available: 'border-transparent bg-ink/[0.07]',
  checking: 'border-transparent bg-ink/[0.07]',
  not_known: 'border-transparent bg-ink/[0.07]',
}

// Every stage in a row, each a link that shows it below. The icon of one not begun is faded.
function Tiles({ states, shown }: { states: Record<Stage, StageState>; shown: Shown | undefined }) {
  return (
    <nav aria-label="Stages">
      <ol className="mx-auto grid max-w-4xl grid-cols-3 gap-2 sm:grid-cols-6 sm:gap-2.5">
        {STAGES.map((stage) => {
          const state = states[stage]
          const isShown = stage === shown
          const begun = state === 'done' || state === 'under_way'
          return (
            <li key={stage} className="grid">
              <Link
                to="/start"
                search={(prev) => ({ ...prev, stage })}
                replace
                resetScroll={false}
                aria-current={isShown ? 'page' : undefined}
                className={`flex flex-col items-center gap-1 rounded-xl border-2 px-1 py-3 text-center hover:border-ink ${isShown ? 'border-ink bg-surface shadow-hard-go' : TILE[state]}`}
              >
                <StageIcon stage={stage} className={`size-8 ${begun || isShown ? '' : 'opacity-40'}`} />
                <span className="text-[13px] leading-tight font-bold sm:text-sm">{TITLE[stage]}</span>
                <span className="mt-auto text-xs leading-tight font-semibold text-muted">
                  {state === 'done' && <span aria-hidden>✓ </span>}
                  {STATE_LABEL[state]}
                </span>
              </Link>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

const STATE_STYLE: Record<StageState, string> = {
  to_do: 'border-ink bg-surface',
  under_way: 'border-ink bg-mixed',
  done: 'border-ink bg-lean-support',
  nothing_now: 'border-line text-muted',
  not_available: 'border-transparent bg-ink/10 text-muted',
  checking: 'border-line text-muted',
  not_known: 'border-line text-muted',
}

const StateTag = ({ state }: { state: StageState }) => (
  <span className={`tag rounded-full border-2 px-2.5 py-0.5 whitespace-nowrap ${STATE_STYLE[state]}`}>{STATE_LABEL[state]}</span>
)

const ICON_FILL: Record<Stage, string> = { question: 'bg-surface', roster: 'bg-mint', news: 'bg-mixed', people: 'bg-lean-support', partners: 'bg-mint', reviews: 'bg-surface' }

function RoundIcon({ stage, className, iconClassName }: { stage: Stage; className: string; iconClassName: string }) {
  return (
    <span className={`shrink-0 place-items-center rounded-full border-2 border-ink ${ICON_FILL[stage]} ${className}`}>
      <StageIcon stage={stage} className={iconClassName} />
    </span>
  )
}

function StageCard({ stage, state, text }: { stage: Stage; state: StageState; text: StageText }) {
  return (
    <section aria-labelledby={`${stage}-heading`} className="card p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:gap-5">
        <RoundIcon stage={stage} className="hidden size-[72px] sm:grid" iconClassName="size-10" />
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h2 id={`${stage}-heading`} className="text-2xl font-black sm:text-[28px]">
              {TITLE[stage]}
            </h2>
            <StateTag state={state} />
          </div>
          <div className="space-y-2 font-semibold">{text.fact}</div>
          {text.about && <div className="max-w-2xl space-y-2 text-muted">{text.about}</div>}
          {text.actions && <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-1 [&>.btn:first-child]:bg-ink [&>.btn:first-child]:text-paper [&>.btn:first-child]:shadow-hard-go">{text.actions}</div>}
        </div>
      </div>
    </section>
  )
}

function StageList({ states, text }: { states: Record<Stage, StageState>; text: Record<Stage, StageText> }) {
  return (
    <ul aria-label="Every stage" className="card divide-y-2 divide-line">
      {STAGES.map((stage) => (
        <li key={stage} className="flex gap-4 p-4 sm:px-6">
          <RoundIcon stage={stage} className="grid size-11" iconClassName="size-6" />
          <div className="grid min-w-0 flex-1 gap-x-8 gap-y-2 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:items-center">
            <div className="space-y-1">
              <h2 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-extrabold">
                {TITLE[stage]} <StateTag state={states[stage]} />
              </h2>
              <div className="space-y-1 text-muted">{text[stage].fact}</div>
            </div>
            {text[stage].actions && <div className="flex flex-wrap items-center gap-x-4 gap-y-2">{text[stage].actions}</div>}
          </div>
        </li>
      ))}
    </ul>
  )
}

const more = 'link font-semibold'
// Put in the address of the editors' pages, whose link back here reads it.
const backTo = (question: FramedQuestion | undefined) => ({ start: question?.slug ?? '' })

function questionText({ question, open, bodies }: Start): StageText {
  return {
    fact: question ? (
      <>
        <p>
          <Link to="/q/$slug" params={{ slug: question.slug }} className="link">
            {framedText(question)}
          </Link>
          <span className="font-normal text-muted">, put to {bodies.map((b) => b.name).join(' and ')}</span>
        </p>
        {open.length > 1 && <ChooseQuestion open={open} question={question} />}
      </>
    ) : bodies.length > 0 ? (
      <p>{bodies[0].name} is on file. No question has been put to it yet.</p>
    ) : (
      <p>No question is on file, and no body to put one to.</p>
    ),
    about: (
      <>
        {bodies.length === 0 && <p>Start with the body that decides, such as a council, a legislature or a board. Its name is enough. Then write the question put to it.</p>}
        <p>A goal everyone endorses tells you nothing about where anyone stands. Name the measure, and what it costs.</p>
        <p>The site cannot replace your judgement of which questions matter. It helps you keep track of them.</p>
      </>
    ),
    actions:
      bodies.length === 0 ? (
        <Link to="/editors/bodies/new" search={backTo(question)} className="btn">
          Add the body that decides
        </Link>
      ) : question ? (
        <>
          <Link to="/q/$slug/edit" params={{ slug: question.slug }} search={backTo(question)} className={more}>
            Edit this question
          </Link>
          <Link to="/questions/new" search={{ ...backTo(question), in: bodies[0].slug }} className={more}>
            Add another question
          </Link>
        </>
      ) : (
        <Link to="/questions/new" search={{ ...backTo(question), in: bodies[0].slug }} className="btn">
          Write the question
        </Link>
      ),
  }
}

function ChooseQuestion({ open, question }: { open: FramedQuestion[]; question: FramedQuestion }) {
  const navigate = Route.useNavigate()
  return (
    <div className="max-w-md">
      <label className="label" htmlFor="start-question">
        The question these stages are about
      </label>
      <select
        id="start-question"
        className="field font-normal"
        value={question.slug}
        onChange={(e) => void navigate({ search: (prev) => ({ ...prev, question: e.target.value }), replace: true, resetScroll: false })}
      >
        {open.map((q) => (
          <option key={q.id} value={q.slug}>
            {q.short_title}
          </option>
        ))}
      </select>
    </div>
  )
}

function rosterText({ question, bodies, seats, unseated }: Start): StageText {
  if (bodies.length === 0) {
    return {
      fact: <p>No body is on file, so there are no seats to fill.</p>,
      about: 'A roster is the list of seats in the body that decides, and who holds each one.',
      actions: (
        <Link to="/editors/bodies/new" search={backTo(question)} className="btn">
          Add the body that decides
        </Link>
      ),
    }
  }
  const seated = bodies.filter((b) => !unseated.includes(b))
  const names = (some: Body[]) => some.map((b) => b.name).join(' and ')
  return {
    fact: (
      <>
        {seated.length > 0 && (
          <p>
            {seats.held} of {plural(seats.voting, 'voting seat', 'voting seats')} in {names(seated)} {seats.held === 1 ? 'has' : 'have'} a holder on file.
          </p>
        )}
        {unseated.length > 0 && (
          <p>
            {names(unseated)} {unseated.length === 1 ? 'has' : 'have'} no voting seats on file.
          </p>
        )}
      </>
    ),
    about: 'The news reader looks for the people on the roster by name, so a search finds nothing it can use until some seats are filled.',
    actions: (
      <>
        {unseated.map((b) => (
          <Link key={b.id} to="/editors/bodies/$slug/seats/new" params={{ slug: b.slug }} search={backTo(question)} className="btn">
            {bodies.length > 1 ? `Add seats to ${b.name}` : 'Add seats'}
          </Link>
        ))}
        {bodies.map((b) => (
          <Link key={b.id} to="/editors/bodies/$slug" params={{ slug: b.slug }} search={backTo(question)} className={unseated.length === 0 && seats.held === 0 ? 'btn' : more}>
            {bodies.length > 1 ? `Seats in ${b.name}` : 'Seats and their holders'}
          </Link>
        ))}
        <Link to="/editors/people/new" search={backTo(question)} className={more}>
          Add a person
        </Link>
      </>
    ),
  }
}

function NewsFact({ reader: { settings, runs, failure }, start: { question } }: { reader: Reader; start: Start }) {
  const { formatTime } = useDates()
  if (!settings || !runs) return failure ? <p>Whether the news reader is set up could not be checked. {failure}</p> : <Checking />
  const [last] = runs
  const status = last && runStatus(last, new Date())
  const gateway = <code>{settings.gateway}</code>
  return (
    <>
      {!settings.gateway ? (
        <p>
          The reader is not set up. Create an AI Gateway in the Cloudflare dashboard, put its name in <code>AI_GATEWAY</code> in <code>wrangler.jsonc</code>, and deploy.
        </p>
      ) : !status ? (
        <p>The reader is set to use the AI Gateway {gateway}. No search has run yet, so whether the gateway answers is not known.</p>
      ) : status.finished && status.note && last.outcome !== 'skipped' ? (
        <>
          <p>The last search, on {formatTime(last.started_at)}, did not finish: {status.note}</p>
          <p className="font-normal">Check that the AI Gateway {gateway} exists in the Cloudflare dashboard, under AI &gt; AI Gateway, that it has credits, and that no spending limit has been reached.</p>
        </>
      ) : (
        <p>
          The reader uses the AI Gateway {gateway}. The last search was on {formatTime(last.started_at)}: {runSummary(last, new Date())}.
        </p>
      )}
      {failure && <p className="font-normal">This was read earlier, and could not be checked again: {failure}</p>}
      {settings.settings.frequency !== 'asked' && settings.queue.paused && <p className="font-normal">The scheduled search is paused. {queueReason(settings.queue, formatTime)}</p>}
      {question && <p className="font-normal">{question.is_hot ? `“${question.short_title}” is marked as in the news.` : `“${question.short_title}” is not marked as in the news, so the news search leaves it out.`}</p>}
    </>
  )
}

function NewsActions({ start: { question }, onMark }: { start: Start; onMark: (question: FramedQuestion) => void }) {
  return (
    <>
      {question && !question.is_hot && (
        <button type="button" className="btn" onClick={() => onMark(question)}>
          Mark it as in the news
        </button>
      )}
      {question?.is_hot && (
        <Link to="/news/review" search={backTo(question)} className="btn">
          Search now, from the review queue
        </Link>
      )}
      {question && (
        <Link to="/q/$slug/past" params={{ slug: question.slug }} search={backTo(question)} className={more}>
          Search past coverage
        </Link>
      )}
      <Link to="/editors/news-reader" search={backTo(question)} className={more}>
        How the reader is set up
      </Link>
    </>
  )
}

const peopleText = ({ others, question }: Start): StageText => ({
  fact: <p>{others.length > 0 ? `${plural(others.length, 'other person has', 'other people have')} an account with a name.` : 'Nobody else has an account with a name, so there is nothing to do here now.'}</p>,
  about: (
    <>
      <p>
        Anyone who signs in at <span className="font-semibold break-words text-ink">{window.location.host}</span> is a member, who can send in reports and review them. An editor can make a member an editor.
      </p>
      <p>A report counts as soon as it comes in, marked as not checked. An editor’s decision on it stands. Without one, people’s reviews count, and without those, an agent’s.</p>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        Trust settings <StateTag state="not_available" />
      </p>
    </>
  ),
  actions: (
    <>
      <Link to="/editors/accounts" search={backTo(question)} className={more}>
        Accounts
      </Link>
      <Link to="/about" hash="positions" className={more}>
        How a position is worked out
      </Link>
    </>
  ),
})

const PARTNERS: StageText = {
  fact: <p>One site cannot be connected to another yet.</p>,
  about: 'If you know experts on a question and trust them, you could rely on their judgement. For now, someone from a partner organisation can have an account here, and counts like anyone else.',
}

const reviewsText = ({ states, waiting, question }: Start): StageText => {
  return {
    fact: !waiting ? (
      <Checking />
    ) : (
      <p>
        {waiting.all > 0 ? `${plural(waiting.all, 'report is', 'reports are')} waiting for review.` : 'No report is waiting for review.'}
        {states.reviews === 'done' && ' You have reviewed at least one.'}
      </p>
    ),
    about: 'Reports come from the news reader and from people who send them in. Each one is on the record already, marked as not checked. Compare it with its source, then publish or dismiss it.',
    actions: (
      <>
        {question && waiting && waiting.onQuestion > 0 && (
          <Link to="/q/$slug/review" params={{ slug: question.slug }} search={backTo(question)} className="btn">
            Review the {waiting.onQuestion} on this question
          </Link>
        )}
        <Link to="/news/review" search={backTo(question)} className={waiting && waiting.all > 0 && waiting.onQuestion === 0 ? 'btn' : more}>
          The review queue
        </Link>
      </>
    ),
  }
}

// What /start shows someone who is not an editor.
function WhatAnAccountIsFor() {
  const { id } = useSession()
  return (
    <div className="card mx-auto max-w-xl space-y-4 p-6">
      <h1 className="h-card">What an account is for</h1>
      <p>You can read everything on this site without an account.</p>
      <p>With one, you can send in something a person has said or done, review what others have sent in, and comment. What you send in goes on the record at once, marked as not checked.</p>
      {id ? <p>You are signed in as a member, so you can do all of that now.</p> : <p>Signing in with your email address makes one. The address is never shown.</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        {!id && (
          <button type="button" className="btn btn-primary" onClick={() => openSignIn()}>
            Sign in
          </button>
        )}
        {id && (
          <Link to="/news/review" className="btn btn-primary">
            Review what came in
          </Link>
        )}
        <Link to="/questions" className={more}>
          Browse the questions
        </Link>
        <Link to="/about" hash="contribute" className={more}>
          Adding or disputing something
        </Link>
      </div>
    </div>
  )
}
