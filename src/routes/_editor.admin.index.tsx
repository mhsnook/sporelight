import { Link, createFileRoute } from '@tanstack/react-router'
import { useMemo, useState, type ReactNode } from 'react'
import { useLiveQuery } from '@tanstack/react-db'
import { datesIn, type Dates } from '../../shared/dates.ts'
import { framedText, type FramedQuestion } from '../../shared/framing.ts'
import { DATE_STYLES, DEFAULT_TIME_ZONE, EDITORS_ID, SITE_ID, dateStyleOf, dayIn, takesEvidenceOn, type AccountDates, type AccountRole, type DateStyle, type Person } from '../../shared/schema.ts'
import { authClient, isLastEditor, usePeople, useSession } from '../lib/auth.ts'
import { db } from '../lib/db.ts'
import { errorText } from '../lib/errors.ts'
import { personChoices } from '../lib/role-form.ts'
import { today, useDates, useTracker } from '../lib/tracker.tsx'
import { countPhrases, plural } from '../lib/position.ts'
import { nounOf } from '../lib/question-form.ts'
import { AccountControls, useAccountDates } from '../components/AccountControls.tsx'
import { Syncing } from '../components/bits.tsx'
import { Field } from '../components/form.tsx'
import { StopsUnder, takingUnder } from '../components/Asks.tsx'
import { Modal } from '../components/Modal.tsx'
import { SubQuestionGroup } from '../components/SubQuestionGroup.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/admin/')({ component: Admin, head: () => headTitle('Admin') })

function Admin() {
  const { isReady } = useTracker()
  return (
    <div className="space-y-12">
      <h1 className="h-page">Admin</h1>
      {isReady ? (
        <div className="grid grid-cols-1 items-start gap-x-6 gap-y-12 lg:grid-cols-2">
          <Bodies />
          <People />
        </div>
      ) : (
        <Syncing />
      )}
      <Accounts />
      <Questions />
      <div className="grid grid-cols-1 items-start gap-x-6 gap-y-12 lg:grid-cols-2">
        {isReady && <SiteTimeZone />}
        <SiteDateStyle />
      </div>
    </div>
  )
}

function SectionHead({ title, count, children }: { title: string; count: ReactNode; children: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-2xl font-extrabold">
        {title} <span className="inline-block text-faint">{count}</span>
      </h2>
      {children}
    </div>
  )
}

const BODIES_SHOWN = 5

function Bodies() {
  const { tracker } = useTracker()
  const bodies = tracker.bodiesInOrder
  const atLarge = tracker.offices.filter((o) => o.body_id === null).length
  return (
    <section>
      <SectionHead title="Bodies" count={bodies.length}>
        <Link to="/admin/bodies/new" className="btn btn-sm">
          Add a body
        </Link>
      </SectionHead>
      <div className="card space-y-3 p-4">
        <p className="text-sm text-muted">
          The legislatures, councils and boards questions are put to, with {plural(tracker.seats.length, 'seat', 'seats')} between them. {plural(atLarge, 'office is', 'offices are')} held at large.
        </p>
        <ul>
          {bodies.slice(0, BODIES_SHOWN).map((b) => (
            <li key={b.id} className="py-1">
              <Link to="/admin/bodies/$slug" params={{ slug: b.slug }} className="link font-semibold">
                {b.name}
              </Link>{' '}
              <span className="text-sm text-muted">{plural(tracker.seatsByBody.get(b.id)?.length ?? 0, 'seat', 'seats')}</span>
            </li>
          ))}
        </ul>
        <Link to="/admin/bodies" className="btn btn-sm">
          All bodies
        </Link>
      </div>
    </section>
  )
}

const PEOPLE_SHOWN = 8

function People() {
  const { tracker } = useTracker()
  const [typed, setTyped] = useState('')
  const needle = typed.trim().toLowerCase()
  const everyone = useMemo(() => personChoices(tracker.deciders), [tracker.deciders])
  const matching = needle ? everyone.filter(({ decider }) => [decider.name, decider.sort_name, ...decider.other_names].some((n) => n.toLowerCase().includes(needle))) : []
  const seatsOf = (deciderId: string) =>
    [...new Set((tracker.everyRoleByDecider.get(deciderId) ?? []).flatMap((r) => tracker.seatById.get(r.seat_id)?.label ?? []))].join(', ')

  return (
    <section id="people">
      <SectionHead title="People" count={everyone.length}>
        <Link to="/admin/people/new" className="btn btn-sm">
          Add a person
        </Link>
      </SectionHead>
      <div className="card space-y-3 p-4">
        <p className="text-sm text-muted">Everyone who holds, held or is running for a seat. Someone new is added here, or from a seat on a question’s page.</p>
        <Field label="Find someone" id="people-search">
          <input id="people-search" type="search" className="field" value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
        </Field>
        {needle && (
          <>
            <p role="status" className="text-sm text-muted tabular-nums">
              {matching.length > PEOPLE_SHOWN ? `The first ${PEOPLE_SHOWN} of ${matching.length}` : plural(matching.length, 'person', 'people')}
            </p>
            <ul aria-label="People found">
              {matching.slice(0, PEOPLE_SHOWN).map(({ text, decider }) => (
                <li key={decider.id} className="py-1">
                  <Link to="/admin/people/$slug" params={{ slug: decider.slug }} className="link font-semibold">
                    {text}
                  </Link>{' '}
                  <span className="text-sm text-muted">
                    {decider.other_names.length > 0 && `${decider.other_names.join(', ')} · `}
                    {seatsOf(decider.id) || 'No seat'}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  )
}

// A table's heading row and its rows share one column template, so they line up.
const accountCols = 'md:grid-cols-[minmax(0,1fr)_10rem_8rem_8rem_8.5rem]'
const questionCols = 'md:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_6rem_7rem_10rem]'

function seenText(at: string | null | undefined, timeZone: string, formatDate: Dates['formatDate']) {
  if (!at) return 'Not recorded'
  const day = dayIn(timeZone, new Date(at))
  return day === dayIn(timeZone) ? 'Today' : formatDate(day)
}

function Accounts() {
  const { byId } = usePeople()
  const me = useSession().id
  const dates = useAccountDates(byId.size)

  // The identity the retired editor token wrote as is kept for its reviews, and nobody can act as it.
  const accounts = useMemo(
    () =>
      [...byId.values()]
        .filter((p) => p.id !== EDITORS_ID)
        .sort((a, b) => Number(a.deactivated_at !== null) - Number(b.deactivated_at !== null) || Number(b.id === me) - Number(a.id === me) || (dates[a.id]?.joined ?? '').localeCompare(dates[b.id]?.joined ?? '')),
    [byId, me, dates],
  )

  return (
    <section>
      <SectionHead title="Accounts" count={accounts.length}>
        <p className="text-sm text-muted">Listed by display name. Email addresses are not shown.</p>
      </SectionHead>
      <div className="card overflow-hidden">
        <div className={`list-head ${accountCols}`}>
          <span>Name</span>
          <span>Role</span>
          <span>Joined</span>
          <span>Last seen</span>
          <span />
        </div>
        <ul>
          {accounts.map((p) => (
            <AccountRow key={p.id} person={p} isMe={p.id === me} lastEditor={isLastEditor(accounts, p.id)} dates={dates[p.id]} />
          ))}
        </ul>
      </div>
    </section>
  )
}

function AccountRow({ person, isMe, lastEditor, dates }: { person: Person; isMe: boolean; lastEditor: boolean; dates: AccountDates | undefined }) {
  const { formatDate } = useDates()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const name = person.display_name ?? 'No name yet'
  const seen = seenText(dates?.last_seen, useTracker().timeZone, formatDate)
  const joined = dates ? formatDate(dates.joined) : 'Not recorded'
  const deactivated = person.deactivated_at !== null

  async function act(call: () => Promise<{ error: { message?: string } | null }>) {
    setBusy(true)
    setError(null)
    const { error } = await call().catch((err: unknown) => ({ error: { message: errorText(err) } }))
    setBusy(false)
    if (error) setError(error.message ?? 'Not saved.')
  }
  const setRole = (role: AccountRole) => act(() => authClient.admin.setRole({ userId: person.id, role }))

  return (
    <li className={`list-row ${accountCols} ${deactivated ? 'bg-paper text-muted' : ''}`}>
      <div className="min-w-0">
        <p className={`font-bold ${person.display_name ? 'text-ink' : 'font-normal text-faint italic'}`}>
          <Link to="/admin/accounts/$personId" params={{ personId: person.id }} className="link">
            {name}
          </Link>{' '}
          {isMe && <span className="font-normal text-muted">(you)</span>}
          {person.kind === 'agent' && <span className="tag ml-2 text-muted">Agent</span>}
        </p>
        {deactivated && <p className="text-sm">Deactivated {formatDate(person.deactivated_at!)}</p>}
        {person.reviews_stopped_at && <p className="text-sm">Reviews stopped counting {formatDate(person.reviews_stopped_at)}</p>}
        <p className="text-sm text-muted md:hidden">
          Joined {joined} · seen {seen.toLowerCase()}
        </p>
      </div>
      <div>
        {deactivated || person.kind === 'agent' ? (
          <span>{person.role === 'editor' ? 'Editor' : 'Member'}</span>
        ) : (
          <select
            aria-label={`Role of ${name}`}
            className="field min-h-11 py-1.5"
            value={person.role}
            disabled={busy || lastEditor}
            onChange={(e) => void setRole(e.target.value as AccountRole)}
          >
            <option value="member">Member</option>
            <option value="editor">Editor</option>
          </select>
        )}
      </div>
      <span className="hidden md:block">{joined}</span>
      <span className="hidden md:block">{seen}</span>
      <div className="md:text-right">{!isMe && <AccountControls person={person} disabled={busy || lastEditor} />}</div>
      {lastEditor && (
        <p className="border-l-4 border-ink bg-paper px-3 py-1.5 text-sm font-semibold md:col-span-5">
          {name} is the only editor, so this role cannot be changed and this account cannot be deactivated. Make someone else an editor first.
        </p>
      )}
      {error && (
        <p role="status" className="text-sm text-oppose md:col-span-5">
          {error}
        </p>
      )}
    </li>
  )
}

const questionCount = (questions: FramedQuestion[]) => {
  const under = questions.filter((q) => q.parent_id).length
  return countPhrases([
    [questions.length - under, 'top-level', 'top-level'],
    [under, 'sub-question', 'sub-questions'],
  ]).join(', ')
}

function Questions() {
  const { tracker } = useTracker()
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

  return (
    <section>
      <SectionHead title="Questions" count={questionCount(listed)}>
        <Link to="/questions/new" className="btn btn-sm">
          New question
        </Link>
      </SectionHead>
      <p className="mb-3 text-sm text-muted">
        The news is searched daily for questions marked as in the news.{' '}
        <Link to="/news/reader" className="link font-semibold">
          How the search is set up
        </Link>
      </p>
      <QuestionList questions={listed} />
      {archived.length > 0 && (
        <>
          <h3 className="mt-8 text-lg font-extrabold">
            Archived <span className="text-faint">{questionCount(archived)}</span>
          </h3>
          <p className="mb-3 text-sm text-muted">Not listed on /questions and left out of the news search. Each page still works at its address.</p>
          <QuestionList questions={archived} />
        </>
      )}
    </section>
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
    <li className="border-t-2 border-dashed border-line first:border-t-0">
      <QuestionRow question={question} grouped={grouped} />
      <SubQuestionGroup question={question} under={under} summaryClass="-mt-2 px-4 pt-2 pb-4 text-sm font-semibold">
        <ul className="border-t-2 border-dashed border-line bg-paper pl-4 md:pl-0">
          {under.map((q) => (
            <QuestionGroup key={q.id} question={q} ids={ids} grouped />
          ))}
        </ul>
      </SubQuestionGroup>
    </li>
  )
}

// Every zone this browser knows. UTC is not in that list on every browser.
const TIME_ZONES = [...new Set([DEFAULT_TIME_ZONE, ...Intl.supportedValuesOf('timeZone')])]

// Rendered once synced: before the site's row has arrived the zone is only the default, and an update throws.
function SiteTimeZone() {
  const { formatDate } = useDates()
  const { timeZone } = useTracker()
  const [error, setError] = useState<string | null>(null)
  function save(zone: string) {
    setError(null)
    db.site.update(SITE_ID, (s) => void (s.time_zone = zone)).isPersisted.promise.catch((err: unknown) => setError(`Not saved: ${errorText(err)}`))
  }
  return (
    <section>
      <h2 className="mb-3 text-2xl font-extrabold">Time zone</h2>
      <div className="card space-y-3 p-4">
        <p className="text-sm text-muted">
          The site's day turns over at midnight in this time zone. That day decides who holds a seat, whether a question has closed, and the dates forms start with. It is {formatDate(dayIn(timeZone))} there now.
        </p>
        <Field label="Time zone" id="site-time-zone">
          <select id="site-time-zone" className="field" value={timeZone} onChange={(e) => save(e.target.value)}>
            {(TIME_ZONES.includes(timeZone) ? TIME_ZONES : [timeZone, ...TIME_ZONES]).map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </select>
        </Field>
        {error && (
          <p role="status" className="text-sm text-oppose">
            {error}
          </p>
        )}
      </div>
    </section>
  )
}

// The choice is off until the site's row has arrived: an update to a row that is not there throws.
function SiteDateStyle() {
  const { timeZone } = useTracker()
  const { data } = useLiveQuery((q) => q.from({ row: db.site }))
  const siteRow = data[0]
  const [error, setError] = useState<string | null>(null)
  const today = dayIn(timeZone)
  const failed = (err: unknown) => setError(`Not saved: ${errorText(err)}`)
  function save(style: DateStyle) {
    setError(null)
    try {
      db.site.update(SITE_ID, (s) => void (s.date_style = style)).isPersisted.promise.catch(failed)
    } catch (err) {
      failed(err)
    }
  }
  return (
    <section>
      <h2 className="mb-3 text-2xl font-extrabold">Dates</h2>
      <div className="card space-y-3 p-4">
        <p className="text-sm text-muted">How dates are written on every page and in the news feed, and how a date is typed into a form. Dates already on file do not change.</p>
        <Field label="Date style" id="site-date-style">
          <select id="site-date-style" className="field" disabled={!siteRow} value={dateStyleOf(siteRow?.date_style)} onChange={(e) => save(dateStyleOf(e.target.value))}>
            {DATE_STYLES.map((style) => {
              const { label, formatDigits, formatDate } = datesIn(style)
              return (
                <option key={style} value={style}>
                  {label}: {formatDigits(today)}, {formatDate(today)}
                </option>
              )
            })}
          </select>
        </Field>
        {error && (
          <p role="status" className="text-sm text-oppose">
            {error}
          </p>
        )}
      </div>
    </section>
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
