import { Link, createFileRoute } from '@tanstack/react-router'
import { useMemo } from 'react'
import { useIsEditor } from '../lib/auth.ts'
import { everyoneOptions } from '../lib/person-search.ts'
import { useTracker } from '../lib/tracker.tsx'
import { SeatLine, Syncing } from '../components/bits.tsx'
import { Field, Section } from '../components/form.tsx'
import { OfficeList } from '../components/Holders.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { PersonFinder } from '../components/PersonPicker.tsx'

// How many people are listed until the reader asks for all of them.
const SHOWN = 30

export const Route = createFileRoute('/people')({
  component: People,
  head: () => headTitle('People'),
  validateSearch: (s: Record<string, unknown>): { all?: boolean } => ({ all: s.all === true || undefined }),
})

// Everyone on file, also those no roster names. Editors also get the links to the forms that add to it.
function People() {
  const { tracker, isReady } = useTracker()
  const { all } = Route.useSearch()
  const editor = useIsEditor()
  const everyone = useMemo(() => everyoneOptions(tracker), [tracker])
  if (!isReady) return <Syncing />
  const shown = all ? everyone : everyone.slice(0, SHOWN)

  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <p>
          <Link to="/questions" className="link text-sm">
            ← Questions
          </Link>
        </p>
        <h1 className="h-page">
          People <span className="inline-block text-2xl font-extrabold text-faint tabular-nums">{everyone.length}</span>
        </h1>
        <p className="max-w-2xl text-muted">Everyone on file: those who hold, held or are running for a seat, and those with no seat.</p>
        {editor && (
          <div className="flex flex-wrap gap-2">
            <Link to="/editors/people/new" className="btn btn-sm btn-editor">
              Add a person
            </Link>
            <Link to="/editors/offices/new" className="btn btn-sm btn-editor">
              Add an office held at large
            </Link>
          </div>
        )}
      </header>
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Field label="Find someone" id="people-search">
            <PersonFinder id="people-search" people={everyone} />
          </Field>
          {everyone.length > 0 && (
            <ul aria-label="Everyone on file" className="card divide-y divide-line overflow-hidden">
              {shown.map((p) => (
                <li key={p.id} className="px-4 py-2.5">
                  <Link to="/p/$slug" params={{ slug: p.slug }} className="link font-bold">
                    {p.name}
                  </Link>
                  <Seats personId={p.id} />
                </li>
              ))}
            </ul>
          )}
          {shown.length < everyone.length && (
            <Link to="." search={(prev) => ({ ...prev, all: true })} replace resetScroll={false} className="btn btn-sm">
              Show all {everyone.length}
            </Link>
          )}
        </div>
        <Section id="at-large" title="Offices held at large" hint="Roles that belong to their holder in their own right, such as leading an outside organisation. Each shows with its holder in every body they sit in.">
          <OfficeList offices={tracker.offices.filter((o) => o.body_id === null)} />
        </Section>
      </div>
    </div>
  )
}

// Every claim someone has on a seat, each with how it stands on the day viewed.
function Seats({ personId }: { personId: string }) {
  const { tracker } = useTracker()
  const claims = tracker.seatsAndOfficesOf(personId).bodies.flatMap(({ body, seats }) => seats.map((s) => ({ ...s, body })))
  if (claims.length === 0) return <span className="block text-sm text-muted">No seat</span>
  return claims.map(({ role, seat, body }) => (
    <span key={role.id} className="block text-sm text-muted">
      {body.name} · <SeatLine role={role} seat={seat} day={tracker.asOf} />
    </span>
  ))
}
