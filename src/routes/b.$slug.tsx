import { Link, createFileRoute } from '@tanstack/react-router'
import { framedText } from '../../shared/framing.ts'
import { useIsEditor } from '../lib/auth.ts'
import { plural } from '../lib/position.ts'
import { byLabel, holderNames } from '../lib/role-form.ts'
import { useTracker } from '../lib/tracker.tsx'
import { NotFound, Syncing } from '../components/bits.tsx'
import { PageTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/b/$slug')({ component: Roster })

// A body for everyone to read: its seats and who holds them. Editors also get the links that change it.
function Roster() {
  const { slug } = Route.useParams()
  const { tracker, isReady } = useTracker()
  const editor = useIsEditor()
  if (!isReady) return <Syncing />
  const body = tracker.bodyBySlug.get(slug)
  if (!body) return <NotFound what="body" />
  const seats = [...(tracker.seatsByBody.get(body.id) ?? [])].sort((a, b) => byLabel(a.label, b.label))
  const chambers = [...new Set(seats.map((s) => s.chamber))].sort()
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
        <h1 className="h-page">{body.name}</h1>
        <p className="max-w-2xl text-muted">{body.description}</p>
        {editor && (
          <div className="flex flex-wrap gap-2">
            <Link to="/admin/bodies/$slug" params={{ slug }} className="btn btn-sm btn-editor">
              Edit this body
            </Link>
            <Link to="/admin/bodies/$slug/seats/new" params={{ slug }} className="btn btn-sm btn-editor">
              Add seats
            </Link>
            <Link to="/admin/bodies/$slug" params={{ slug }} hash="party-colors" className="btn btn-sm btn-editor">
              Party colours
            </Link>
          </div>
        )}
      </header>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-8">
          {chambers.map((chamber) => {
            const here = seats.filter((s) => s.chamber === chamber)
            return (
              <section key={chamber}>
                <h2 className="mb-3 text-2xl font-extrabold">
                  {chamber ?? 'Seats'} <span className="text-faint">{here.length}</span>
                </h2>
                <ul className="card divide-y divide-line overflow-hidden">
                  {here.slice(0, 12).map((s) => (
                    <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="w-28 shrink-0 text-sm text-muted">{s.label}</span>
                      <span className="flex-1 font-bold">{holderNames(s, tracker) || <span className="font-normal text-faint">Vacant</span>}</span>
                      {editor && (
                        <Link to="/admin/seats/$seatId" params={{ seatId: s.id }} className="rounded-full border-2 border-ink bg-editor px-3 text-sm leading-7 font-bold">
                          Edit <span className="sr-only">{s.label}</span>
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
        <div className="space-y-8">
          <section>
            <h2 className="mb-3 text-2xl font-extrabold">Questions</h2>
            <ul className="card divide-y divide-line overflow-hidden">
              {tracker.questionsIn(body.id).map((q) => (
                <li key={q.id} className="px-4 py-2.5">
                  <Link to="/q/$slug" params={{ slug: q.slug }} className="link font-semibold">
                    {framedText(q)}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          {offices.length > 0 && (
            <section>
              <h2 className="mb-3 text-2xl font-extrabold">Key roles</h2>
              <ul className="card divide-y divide-line overflow-hidden">
                {offices.map((o) => (
                  <li key={o.id} className="px-4 py-2.5 font-semibold">
                    {o.label}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="text-sm text-muted">{plural(seats.length, 'seat', 'seats')} in all.</p>
        </div>
      </div>
    </div>
  )
}
