import { Link, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { useMemo } from 'react'
import { framedText } from '../../shared/framing.ts'
import type { Body, Seat } from '../../shared/schema.ts'
import { useIsEditor } from '../lib/auth.ts'
import { byChamber, seatsFound } from '../lib/roster.ts'
import { useTracker } from '../lib/tracker.tsx'
import { AskStatus } from '../components/Asks.tsx'
import { NotFound, Syncing } from '../components/bits.tsx'
import { Section } from '../components/form.tsx'
import { Holders, OfficeList, ROW_EDIT } from '../components/Holders.tsx'
import { PageTitle } from '../components/PageTitle.tsx'
import { TermToggle } from '../components/QuestionHeader.tsx'
import { SearchInput } from '../components/SearchInput.tsx'
import type { SiteSearch } from './__root.tsx'

// How many seats of each chamber are listed until the reader asks for all of them or searches.
const SHOWN = 20

export const Route = createFileRoute('/b/$slug')({
  component: Roster,
  validateSearch: (s: Record<string, unknown>): { q?: string; all?: boolean } => ({ q: typeof s.q === 'string' && s.q ? s.q : undefined, all: s.all === true || undefined }),
  // The body a question is viewed through says nothing here, where the address names the body.
  search: { middlewares: [stripSearchParams<SiteSearch>(['body'])] },
})

// A body for everyone to read. Editors also get the links to the forms that change it.
function Roster() {
  const { slug } = Route.useParams()
  const { tracker, isReady } = useTracker()
  const editor = useIsEditor()
  if (!isReady) return <Syncing />
  const body = tracker.bodyBySlug.get(slug)
  if (!body) return <NotFound what="body" />
  const offices = tracker.offices.filter((o) => o.body_id === body.id)

  return (
    <div className="space-y-8">
      <PageTitle>{body.name}</PageTitle>
      <header className="space-y-3">
        <p>
          <Link to="/questions" className="link text-sm">
            ← Questions
          </Link>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="h-page">{body.name}</h1>
          {body.is_demo && <span className="tag-pill">Demo data, not real</span>}
        </div>
        {body.jurisdiction && <p className="tag">{body.jurisdiction}</p>}
        {body.description && <p className="max-w-2xl text-muted">{body.description}</p>}
        {editor && (
          <div className="flex flex-wrap gap-2">
            <Link to="/editors/bodies/$slug" params={{ slug }} className="btn btn-sm btn-editor">
              Edit this body
            </Link>
            <Link to="/editors/bodies/$slug/seats/new" params={{ slug }} className="btn btn-sm btn-editor">
              Add seats
            </Link>
            <Link to="/editors/bodies/$slug" params={{ slug }} hash="party-colors" className="btn btn-sm btn-editor">
              Party colours
            </Link>
          </div>
        )}
        <TermToggle body={body} />
      </header>
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Seats body={body} />
        <div className="space-y-6">
          {offices.length > 0 && (
            <Section id="key-roles" title="Key roles">
              <OfficeList offices={offices} />
            </Section>
          )}
          <Questions body={body} />
        </div>
      </div>
    </div>
  )
}

function Seats({ body }: { body: Body }) {
  const { tracker } = useTracker()
  const { q, all } = Route.useSearch()
  const navigate = Route.useNavigate()
  const found = useMemo(() => byChamber(seatsFound(tracker, body.id, q)), [tracker, body.id, q])
  const inBody = tracker.seatsByBody.get(body.id)?.length ?? 0
  if (inBody === 0) return <p className="text-muted">No seats on file yet.</p>

  return (
    <div className="space-y-6">
      {(inBody > SHOWN || q) && (
        <div>
          <label className="label" htmlFor="seat-search">
            Find a seat
          </label>
          <SearchInput
            id="seat-search"
            className="field"
            placeholder="Type a name, seat or party"
            autoComplete="off"
            onText={(text) => navigate({ search: (prev) => ({ ...prev, q: text }), replace: true, resetScroll: false })}
          />
        </div>
      )}
      {found.length === 0 && <p className="text-muted">No seat here matches that.</p>}
      {found.map(({ chamber, seats }) => {
        const shown = all || q ? seats : seats.slice(0, SHOWN)
        const name = chamber ?? (found.length > 1 ? 'In no chamber' : 'Seats')
        return (
          <section key={chamber} aria-label={name}>
            <h2 className="mb-3 text-2xl font-extrabold">
              {name} <span className="text-faint tabular-nums">{seats.length}</span>
            </h2>
            <ul className="card divide-y divide-line overflow-hidden">
              {shown.map((s) => (
                <SeatRow key={s.id} seat={s} />
              ))}
            </ul>
            {shown.length < seats.length && (
              <Link to="." search={(prev) => ({ ...prev, all: true })} replace resetScroll={false} className="btn btn-sm mt-4">
                Show all {seats.length}
              </Link>
            )}
          </section>
        )
      })}
    </div>
  )
}

function SeatRow({ seat }: { seat: Seat }) {
  const { tracker } = useTracker()
  const editor = useIsEditor()
  // A label such as "TX-7" already says its region.
  const about = [!seat.label.includes(seat.region ?? '') && seat.region, !seat.is_voting && 'Non-voting'].filter(Boolean).join(' · ')
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <span className="w-24 shrink-0 text-sm break-words sm:w-36">
        {seat.label}
        {about && <span className="block text-xs text-muted">{about}</span>}
      </span>
      <span className="min-w-0 flex-1">
        <Holders claims={tracker.rolesBySeat.get(seat.id) ?? []} />
      </span>
      {editor && (
        <Link to="/editors/seats/$seatId" params={{ seatId: seat.id }} className={ROW_EDIT}>
          Edit <span className="sr-only">{seat.label}</span>
        </Link>
      )}
    </li>
  )
}

function Questions({ body }: { body: Body }) {
  const { tracker } = useTracker()
  const questions = tracker.questionsIn(body.id)
  return (
    <Section id="questions" title="Questions">
      {questions.length === 0 ? (
        <p className="text-sm">None yet.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {questions.map((q) => (
            <li key={q.id} className="space-y-1 py-2">
              <Link to="/q/$slug" params={{ slug: q.slug }} search={{ body: q.body_id !== body.id ? body.slug : undefined }} className="link block font-semibold">
                {framedText(q)}
              </Link>
              <AskStatus ask={q} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
