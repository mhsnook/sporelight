import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useRef } from 'react'
import { framedText, type FramedQuestion } from '../../shared/framing.ts'
import { isParty, type Body, type Seat } from '../../shared/schema.ts'
import { NEEDS_ATTENTION } from '../../shared/standing.ts'
import { groupBy } from '../lib/build-tracker.ts'
import { isHeld, today, useDates, useTracker, useViewedBody, type HeldSeat, type KeyPerson, type NearbyStanding } from '../lib/tracker.tsx'
import { SPECTRUM, STANDINGS, STANDING_BG, claimTag, standingLabel, type Standing } from '../lib/position.ts'
import { countIn, placementLabel, placementOf, tally, type Placement } from '../lib/presumed.ts'
import { CertaintyTag, FilterIcon, FootingTag, NotFound, SearchIcon, StandingDot, StandingPill, Syncing, Token, hatched } from '../components/bits.tsx'
import { PresumedSources } from '../components/Presumed.tsx'
import { Hemicycle } from '../components/Hemicycle.tsx'
import { QuestionHeader } from '../components/QuestionHeader.tsx'
import { AskStatus, CloseQuestion, ClosedNote, KeyPeople } from '../components/Asks.tsx'
import { LatestReports } from '../components/LatestReports.tsx'
import { QuestionSteps } from '../components/QuestionSteps.tsx'
import { PageTitle } from '../components/PageTitle.tsx'
import { SearchInput } from '../components/SearchInput.tsx'
import { latestReports } from '../lib/latest-reports.ts'
import { partyGroups } from '../lib/parties.ts'
import { nounOf } from '../lib/question-form.ts'
import { useIsEditor } from '../lib/auth.ts'

// How many of a group to list before a reader has to ask for the rest.
const PREVIEW = 12
const LATEST = 3

type BoardSearch = { view?: 'party'; q?: string; chamber?: string; standing?: Standing; presumed?: boolean; thin?: boolean; contested?: boolean }

export const Route = createFileRoute('/q/$slug/')({
  component: Board,
  validateSearch: (s: Record<string, unknown>): BoardSearch => ({
    view: s.view === 'party' ? 'party' : undefined,
    q: typeof s.q === 'string' && s.q ? s.q : undefined,
    chamber: typeof s.chamber === 'string' && s.chamber ? s.chamber : undefined,
    standing: STANDINGS.includes(s.standing as Standing) ? (s.standing as Standing) : undefined,
    presumed: s.presumed === true || undefined,
    thin: s.thin === true || undefined,
    contested: s.contested === true || undefined,
  }),
})

const whyAsked = ({ ask, roleLabel, certainty }: KeyPerson) => (!roleLabel ? `asked about ${ask.short_title}` : certainty === 'certain' ? roleLabel : `${certainty} ${roleLabel}`)

function Board() {
  const { formatDate } = useDates()
  const { slug } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const filterBar = useRef<HTMLDivElement>(null)
  const results = useHeldHeight()
  const { tracker, isReady } = useTracker()
  const question = tracker.questionBySlug.get(slug)
  const { body } = useViewedBody(question)
  const everySeat = useMemo(() => (question && body ? tracker.board(question, body.id) : []), [tracker, question, body])
  const rows = useMemo(() => everySeat.filter(isHeld), [everySeat])
  const latest = useMemo(() => latestReports(everySeat, LATEST), [everySeat])
  const keyPeople = useMemo(() => (question && body ? tracker.keyPeople(question, body.id) : []), [tracker, question, body])
  const whyKey = useMemo(
    () => new Map([...groupBy(keyPeople, (k) => k.contender.decider.id)].map(([id, asked]) => [id, [...new Set(asked.map(whyAsked))].join(', ')])),
    [keyPeople],
  )
  // The question whose charts have settled. A chart drawn again by a filter, a body or a day does not settle a second time.
  const settledFor = useRef<string>(undefined)
  const hasCharts = isReady && rows.length > 0
  useEffect(() => {
    if (hasCharts) settledFor.current = question?.id
  }, [hasCharts, question?.id])
  const isEditor = useIsEditor()
  const day = today()
  const hasParties = useMemo(() => rows.some((r) => r.seat.is_voting && isParty(r.incumbent.role.affiliation)), [rows])
  const partyOf = useMemo(() => {
    if (search.view !== 'party' || !hasParties || !body) return undefined
    const groupOf = partyGroups(tracker, body.id, day)
    return (r: HeldSeat) => groupOf(r.incumbent.role.affiliation)
  }, [tracker, body, search.view, hasParties, day])
  // By seat, for holders with no record on this question who have one on a question near it.
  const nearbyBySeat = useMemo(() => {
    if (!question || !body) return new Map<string, NearbyStanding[]>()
    const unknown = rows.filter((r) => r.incumbent.standing === 'unknown')
    return new Map(unknown.map((r) => [r.seat.id, tracker.nearbyStandings(question, r.incumbent.decider.id, body.id)] as const).filter(([, standings]) => standings.length > 0))
  }, [tracker, question, body, rows])
  // Seats nobody certainly or likely holds on the day viewed, but someone may.
  const undecided = everySeat.filter((r) => !r.incumbent && r.alternates.length > 0)
  // Seats nobody holds or may hold on the day viewed. Someone may be due to.
  const vacant = everySeat.filter((r) => !r.incumbent && r.alternates.length === 0)

  if (!isReady) return <Syncing />
  if (!question || !body) return <NotFound what="question" />
  if (tracker.isAsk(question)) return <Ask question={question} bodyId={body.id} />

  const set = (patch: BoardSearch) => navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true, resetScroll: false })
  const chambers = [...new Set(rows.map((r) => r.seat.chamber).filter((c) => c !== null))].sort()
  const chamber = chambers.includes(search.chamber ?? '') ? search.chamber : undefined
  // Everyone with a claim on the seat besides its holder: possible holders on
  // the day viewed and anyone due, likely or running to take it later.
  const others = (r: HeldSeat) => [...r.alternates, ...r.upcoming]
  const hasOthers = rows.some((r) => others(r).length > 0)
  const needle = search.q?.toLowerCase()

  // Everything but the chamber, which decides which charts are drawn rather
  // than which seats in them are lit.
  const matches = (r: HeldSeat) => {
    const inc = r.incumbent
    if (search.standing && placementOf(inc).standing !== search.standing) return false
    if (search.presumed && !inc.presumed) return false
    if (search.thin && !NEEDS_ATTENTION.has(inc.footing)) return false
    if (search.contested && !others(r).some((c) => c.standing !== 'unknown')) return false
    if (needle) {
      const haystack = [inc.decider.name, r.seat.label, inc.role.affiliation, ...others(r).map((c) => c.decider.name)].join(' ').toLowerCase()
      if (!haystack.includes(needle)) return false
    }
    return true
  }

  const scoped = chamber ? rows.filter((r) => r.seat.chamber === chamber) : rows
  const visible = scoped.filter(matches)
  const counts = tally(scoped.map((r) => r.incumbent))
  const hasPresumed = counts.some((c) => c.presumed)
  // Seats in no chamber are drawn together under the body's name, beside any named chambers.
  const everyChart = [...chambers, ...(rows.some((r) => r.seat.chamber === null) ? [null] : [])]
  const charts = chamber ? [chamber] : everyChart
  const latestBeside = everyChart.length === 1 && latest.length > 0
  const hasNearby = (r: HeldSeat) => nearbyBySeat.has(r.seat.id)
  const groupsOf = (presumed: boolean) => STANDINGS.map((standing) => ({
    standing,
    presumed,
    rows: visible
      .filter((r) => {
        const placed = placementOf(r.incumbent)
        return placed.standing === standing && placed.presumed === presumed
      })
      .sort((a, b) => Number(hasNearby(b)) - Number(hasNearby(a)) || a.incumbent.decider.sort_name.localeCompare(b.incumbent.decider.sort_name)),
  })).filter((g) => g.rows.length > 0)
  const statedGroups = groupsOf(false)
  const presumedGroups = groupsOf(true)
  // The groups above this one leave the page, so the reader is taken to where the full list starts.
  const showAll = ({ standing, presumed }: Placement) => {
    set({ standing, presumed: presumed || undefined })
    filterBar.current?.scrollIntoView()
  }
  const listOf = (group: Placement & { rows: HeldSeat[] }) => {
    const shown = search.standing || needle ? group.rows : group.rows.slice(0, PREVIEW)
    return (
      <>
        {group.rows.some(hasNearby) && <p className="mb-3 text-sm text-muted">People with a record on a related question are listed first.</p>}
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((row) => (
            <SeatCard key={row.seat.id} row={row} question={question} nearby={nearbyBySeat.get(row.seat.id) ?? []} />
          ))}
        </ul>
        {shown.length < group.rows.length && (
          <button type="button" className="mt-3 text-sm link" onClick={() => showAll(group)}>
            Show all {group.rows.length}
          </button>
        )}
      </>
    )
  }
  const statedSection = (group: (typeof statedGroups)[number]) => (
    <section key={group.standing}>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
        <StandingDot standing={group.standing} />
        {standingLabel(group.standing, question)}
        <span className="font-sans text-sm font-normal text-muted tabular-nums">{group.rows.length}</span>
      </h2>
      {listOf(group)}
    </section>
  )

  return (
    <div className="space-y-6">
      <PageTitle>{question.short_title}</PageTitle>
      <QuestionHeader question={question} />
      <ClosedNote question={question} />
      <EditorTools question={question} body={body} />

      <QuestionSteps question={question} bodyId={body.id} />

      <div className={latestBeside ? 'grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : 'space-y-6'}>
        <div className="space-y-6">
          {hasParties && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span id="chart-view" className="text-sm font-semibold">Colour the seats by</span>
              <Segments
                labelledBy="chart-view"
                options={[{ value: undefined, label: 'Standing' }, { value: 'party' as const, label: 'Party' }]}
                chosen={partyOf && 'party'}
                onChoose={(view) => set({ view })}
              />
              {partyOf && isEditor && (
                <Link to="/editors/bodies/$slug" params={{ slug: body.slug }} hash="party-colors" className="link text-sm">
                  Choose these colours on the body’s page
                </Link>
              )}
            </div>
          )}
          <div className={`grid gap-4 ${charts.length > 1 ? 'lg:grid-cols-2' : ''}`}>
            {charts.map((c) => (
              <Hemicycle
                key={`${question.id} ${c ?? 'all'}`}
                title={c ?? body?.name ?? 'Seats'}
                rows={rows.filter((r) => r.seat.chamber === c)}
                votingSeats={everySeat.filter((r) => r.seat.chamber === c && r.seat.is_voting).length}
                question={question}
                isLit={matches}
                keyPeople={whyKey}
                partyOf={partyOf}
                settles={settledFor.current !== question.id}
              />
            ))}
          </div>
          {!question.parent_id && (
            <Link to="/q/$slug/landscape" params={{ slug: question.slug }} className="link inline-block font-semibold">
              See the landscape: every question and step together →
            </Link>
          )}

          <div className="flex flex-wrap gap-2">
            {SPECTRUM.filter((s) => counts.some((c) => c.standing === s)).map((s) => {
              const presumed = countIn(counts, s, true)
              const on = search.standing === s
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({ standing: on ? undefined : s })}
                  className={`flex min-w-32 flex-1 flex-col items-start rounded-lg border px-4 py-3 text-left transition-colors ${on ? 'border-ink bg-surface' : 'border-line hover:border-ink'}`}
                >
                  <span className="flex items-center gap-1.5 text-sm text-muted">
                    <StandingDot standing={s} />
                    {standingLabel(s, question)}
                  </span>
                  <span className="mt-1 block font-display text-3xl leading-none font-semibold tabular-nums">{countIn(counts, s, false)}</span>
                  {presumed > 0 && (
                    <span className="mt-1 flex items-center gap-1.5 text-xs text-muted tabular-nums">
                      {s !== 'unknown' && <Token standing={s} presumed className="size-2.5" />}+{presumed} {s === 'unknown' ? 'presumed both ways' : 'presumed'}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          <KeyPeople people={keyPeople} />
        </div>
        <LatestReports question={question} reports={latest} inRow={!latestBeside} />
      </div>

      <div ref={filterBar} className="space-y-3 border-y border-line py-3">
        <div className="relative">
          <SearchInput
            className="field min-h-14 pr-12 text-lg"
            placeholder="Search name, seat, party"
            aria-label="Search"
            onText={(q) => set({ q })}
          />
          <SearchIcon className="pointer-events-none absolute top-1/2 right-4 size-6 -translate-y-1/2" />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {chambers.length > 1 && (
            <Segments label="Chamber" options={[{ value: undefined, label: 'Both' }, ...chambers.map((c) => ({ value: c, label: c }))]} chosen={chamber} onChoose={(c) => set({ chamber: c })} />
          )}
          {(hasPresumed || search.presumed) && (
            <Toggle on={!!search.presumed} onChange={(presumed) => set({ presumed: presumed || undefined })}>
              Presumed, not yet on record
            </Toggle>
          )}
          <Toggle on={!!search.thin} onChange={(thin) => set({ thin: thin || undefined })}>
            Needs more evidence
          </Toggle>
          {hasOthers && (
            <Toggle on={!!search.contested} onChange={(contested) => set({ contested: contested || undefined })}>
              Challenger or successor on record
            </Toggle>
          )}
          <span className="ml-auto text-sm text-muted tabular-nums">
            {visible.length} of {scoped.length}
          </span>
        </div>
      </div>

      <div ref={results}>
        {/* A screen tall while the list is narrowed, so that coming back to it can scroll to where the reader was. */}
        <div className={`space-y-6 ${visible.length < rows.length ? 'min-h-dvh' : ''}`}>
          {statedGroups.length + presumedGroups.length === 0 && <p className="py-8 text-center text-muted">Nobody matches those filters.</p>}
          {undecided.length > 0 && (
            <section>
              <h2 className="mb-3 text-lg font-semibold">Not decided yet</h2>
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {undecided.map((row) => (
                  <li key={row.seat.id} className="rounded-xl border-2 border-line bg-surface py-2 pr-3 pl-4">
                    <span className="block text-xs text-muted">{row.seat.label}</span>
                    {row.alternates.map((a, i) => (
                      <span key={a.decider.id}>
                        {i > 0 && ' or '}
                        <Link to="/q/$slug/$decider" params={{ slug: question.slug, decider: a.decider.slug }} className="link font-medium">
                          {a.decider.name}
                        </Link>
                      </span>
                    ))}
                    <AddRunning seat={row.seat} question={question} compact />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {vacant.length > 0 && (
            <section>
              <h2 className="mb-3 text-lg font-semibold">Vacant</h2>
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {vacant.map((row) => (
                  <li key={row.seat.id} className="rounded-xl border-2 border-line bg-surface py-2 pr-3 pl-4">
                    <span className="block text-xs text-muted">{row.seat.label}</span>
                    {row.upcoming.length === 0 && <span className="text-sm text-muted">Nobody holds this seat.</span>}
                    {row.upcoming.map((c) => (
                      <span key={c.role.id} className="block text-sm">
                        <span className="text-muted">{claimTag(c.role, tracker.asOf, formatDate)}:</span>{' '}
                        <Link to="/q/$slug/$decider" params={{ slug: question.slug, decider: c.decider.slug }} className="link font-medium">
                          {c.decider.name}
                        </Link>
                      </span>
                    ))}
                    <AddRunning seat={row.seat} question={question} compact />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {statedGroups.filter((g) => g.standing !== 'unknown').map(statedSection)}
          {presumedGroups.length > 0 && (
            <section aria-labelledby="presumed" className="space-y-5">
              <div>
                <h2 id="presumed" className="flex items-center gap-2 text-lg font-semibold">
                  Presumed, not yet on record
                  <span className="font-sans text-sm font-normal text-muted tabular-nums">{presumedGroups.reduce((n, g) => n + g.rows.length, 0)}</span>
                </h2>
                <p className="max-w-3xl text-sm text-muted">
                  These people have not said where they stand. Someone who speaks for their party or for a bloc they are in has, so they are presumed to agree until they say so themselves.
                </p>
              </div>
              {presumedGroups.map((group) => (
                <div key={group.standing}>
                  <h3 className="mb-3 flex items-center gap-2 font-semibold">
                    <StandingDot standing={group.standing} presumed />
                    {placementLabel(group, question)}
                    <span className="font-sans text-sm font-normal text-muted tabular-nums">{group.rows.length}</span>
                  </h3>
                  {listOf(group)}
                </div>
              ))}
            </section>
          )}
          {statedGroups.filter((g) => g.standing === 'unknown').map(statedSection)}
        </div>
      </div>
    </div>
  )
}

// An ask is put to a few named people, so it gets a list in place of a seat chart.
function Ask({ question, bodyId }: { question: FramedQuestion; bodyId: string }) {
  const { formatDate } = useDates()
  const { tracker } = useTracker()
  const parent = question.parent_id ? tracker.questionById.get(question.parent_id) : undefined
  const people = tracker.peopleOf(question, bodyId)
  return (
    <div className="space-y-6">
      <PageTitle>{question.short_title}</PageTitle>
      <QuestionHeader question={question} />
      <ClosedNote question={question} />
      {people.length === 0 && <p className="text-muted">Nobody holds the role this is asked of on {formatDate(tracker.asOf)}.</p>}
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {people.map(({ key, roleLabel, certainty, contender, seat }) => (
          <li key={key}>
            <Link
              to="/q/$slug/$decider"
              params={{ slug: question.slug, decider: contender.decider.slug }}
              className="block rounded-xl border-2 border-ink bg-surface p-3 transition-transform hover:-translate-y-0.5"
            >
              <span className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                <span className="leading-snug font-medium">{contender.decider.name}</span>
                <StandingPill standing={contender.standing} question={question} />
              </span>
              <span className="block text-xs text-muted">
                {roleLabel ?? seat.label}
                {contender.role.affiliation && ` · ${contender.role.affiliation}`}
              </span>
              <span className="mt-2 flex flex-wrap items-center gap-2">
                {contender.footing !== 'unknown' && <FootingTag footing={contender.footing} />}
                <CertaintyTag certainty={certainty} />
                <AskStatus ask={question} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <QuestionSteps question={question} bodyId={bodyId} />
      <div className="flex flex-wrap items-center gap-4">
        <EditorTools question={question} body={tracker.bodyById.get(bodyId)} />
        {parent && (
          <Link to="/q/$slug" params={{ slug: parent.slug }} className="link text-sm">
            ← {framedText(parent)}
          </Link>
        )}
      </div>
    </div>
  )
}

// Keeps an element tall enough for the page to reach the bottom of the window
// where the reader has scrolled to. Without it, a filter that shortens the page
// moves them up. Scrolling up gives back the height that is no longer needed.
function useHeldHeight() {
  const held = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const hold = () => {
      if (!held.current) return
      const page = document.documentElement
      // On a phone whose address bar has slid away, only innerHeight counts the room it left.
      const windowHeight = Math.max(window.innerHeight, page.clientHeight)
      const belowWindow = Math.max(0, page.scrollHeight - windowHeight - window.scrollY)
      held.current.style.minHeight = `${Math.max(0, held.current.getBoundingClientRect().height - belowWindow)}px`
    }
    // At a new width the lists have a new height of their own, so the old one is let go before measuring.
    let width = window.innerWidth
    const onResize = () => {
      if (held.current && window.innerWidth !== width) held.current.style.minHeight = ''
      width = window.innerWidth
      hold()
    }
    window.addEventListener('scroll', hold, { passive: true })
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('scroll', hold)
      window.removeEventListener('resize', onResize)
    }
  }, [])
  return held
}

function EditorTools({ question, body }: { question: FramedQuestion; body: Body | undefined }) {
  const { tracker } = useTracker()
  if (!useIsEditor()) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link to="/q/$slug/edit" params={{ slug: question.slug }} className="btn btn-editor">
        Edit this {nounOf(question, tracker.isAsk(question))}
      </Link>
      <Link to="/q/$slug/review" params={{ slug: tracker.rootOf(question).slug }} className="btn btn-editor">
        Review proposals
      </Link>
      <CloseQuestion question={question} />
      {body && (
        <Link to="/editors/bodies/$slug" params={{ slug: body.slug }} className="btn btn-editor">
          Edit {body.name}
        </Link>
      )}
    </div>
  )
}

// One choice of a few, as buttons joined in a row.
function Segments<T extends string>({ label, labelledBy, options, chosen, onChoose }: { label?: string; labelledBy?: string; options: { value: T | undefined; label: string }[]; chosen: T | undefined; onChoose: (value: T | undefined) => void }) {
  return (
    <div className="flex" role="group" aria-label={label} aria-labelledby={labelledBy}>
      {options.map((o) => (
        <button
          key={o.label}
          type="button"
          aria-pressed={chosen === o.value}
          onClick={() => onChoose(o.value)}
          className={`btn -ml-px rounded-none first:ml-0 first:rounded-l-md last:rounded-r-md ${chosen === o.value ? 'btn-primary relative' : ''}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Toggle({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => onChange(!on)} className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[15px] font-semibold ${on ? 'bg-ink text-paper' : 'link'}`}>
      <FilterIcon className="size-4 shrink-0" />
      {children}
    </button>
  )
}

function SeatCard({ row, question, nearby }: { row: HeldSeat; question: FramedQuestion; nearby: NearbyStanding[] }) {
  const { formatDate } = useDates()
  const { tracker } = useTracker()
  const inc = row.incumbent
  const placed = placementOf(inc)
  return (
    <li className="relative overflow-hidden rounded-xl border-2 border-ink bg-surface">
      <span className={`absolute inset-y-0 left-0 w-1.5 ${placed.presumed ? '' : STANDING_BG[placed.standing]}`} style={placed.presumed ? hatched(placed.standing) : undefined} />
      <Link to="/q/$slug/$decider" params={{ slug: question.slug, decider: inc.decider.slug }} className="block py-2 pr-3 pl-4 hover:bg-paper">
        <span className="flex items-start justify-between gap-2">
          <span className="leading-snug font-medium">{inc.decider.name}</span>
          <span className="flex shrink-0 flex-wrap justify-end gap-1">
            <CertaintyTag certainty={inc.role.certainty} />
            {inc.footing !== 'unknown' && <FootingTag footing={inc.footing} />}
          </span>
        </span>
        <span className="block text-xs text-muted">
          {row.seat.label}
          {inc.role.affiliation && ` · ${inc.role.affiliation}`}
          {!row.seat.is_voting && ' · non-voting'}
        </span>
        {nearby.map(({ question: other, standing }) => (
          <span key={other.id} className="mt-1 flex items-center gap-1.5 text-xs">
            <Token standing={standing} className="size-2.5" />
            {other.short_title}: {standingLabel(standing, other)}
          </span>
        ))}
      </Link>
      {inc.presumed && (
        <p className="border-t border-line py-1.5 pr-3 pl-4 text-xs text-muted">
          <PresumedSources presumed={inc.presumed} question={question} />
        </p>
      )}
      {row.alternates.length > 0 && (
        <p className="border-t border-line py-1.5 pr-3 pl-4 text-xs text-muted">
          or{' '}
          {row.alternates.map((a, i) => (
            <span key={a.decider.id}>
              {i > 0 && ', '}
              <Link to="/q/$slug/$decider" params={{ slug: question.slug, decider: a.decider.slug }} className="link text-ink">
                {a.decider.name}
              </Link>
            </span>
          ))}
        </p>
      )}
      {row.upcoming.length > 0 && (
        <ul className="border-t border-line py-1.5 pr-3 pl-4 text-xs">
          {row.upcoming.map((c) => (
            <li key={c.role.id}>
              <Link to="/q/$slug/$decider" params={{ slug: question.slug, decider: c.decider.slug }} className="flex items-start gap-1.5 py-0.5 hover:underline">
                <span className={`mt-1 size-2 shrink-0 rounded-full ${STANDING_BG[c.standing]}`} />
                <span className="min-w-0">
                  <span className="block">{c.decider.name}</span>
                  <span className="block text-muted">
                    {claimTag(c.role, tracker.asOf, formatDate)} · {standingLabel(c.standing, question)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <AddRunning seat={row.seat} question={question} />
    </li>
  )
}

// Editors only: starts a role for someone running for this seat, and comes back here once it is saved.
function AddRunning({ seat, question, compact }: { seat: Seat; question: FramedQuestion; compact?: boolean }) {
  if (!useIsEditor()) return null
  return (
    <Link to="/editors/roles/new" search={{ seat: seat.id, running: true, question: question.slug }} className={compact ? 'mt-1 block text-xs link' : 'block border-t border-line py-1.5 pr-3 pl-4 text-xs link'}>
      Add someone running <span className="sr-only">for {seat.label}</span>
    </Link>
  )
}
