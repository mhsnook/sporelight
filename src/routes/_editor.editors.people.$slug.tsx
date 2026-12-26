import { Link, createFileRoute } from '@tanstack/react-router'
import { useDates, useTracker } from '../lib/tracker.tsx'
import { claimLabel } from '../lib/position.ts'
import { holdingLabel } from '../lib/office-form.ts'
import { NotFound, Syncing } from '../components/bits.tsx'
import { PersonForm } from '../components/PersonForm.tsx'
import { Columns, Section } from '../components/form.tsx'
import { PageTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/editors/people/$slug')({ component: EditPerson })

function EditPerson() {
  const { formatDate } = useDates()
  const { slug } = Route.useParams()
  const { tracker, isReady } = useTracker()
  if (!isReady) return <Syncing />
  const decider = tracker.deciderBySlug.get(slug)
  if (!decider) return <NotFound what="person" />

  const roles = [...(tracker.everyRoleByDecider.get(decider.id) ?? [])].sort((a, b) => (a.starts_on ?? '').localeCompare(b.starts_on ?? '') || a.id.localeCompare(b.id))
  const holdings = tracker.officeHolders.flatMap((holder) => {
    const office = holder.decider_id === decider.id ? tracker.offices.find((o) => o.id === holder.office_id) : undefined
    return office ? [{ holder, office }] : []
  })

  return (
    <div className="space-y-6">
      <PageTitle>{`Edit ${decider.name}`}</PageTitle>
      <div className="space-y-2">
        <Link to="/editors/people" className="link text-sm">
          ← People on file
        </Link>
        <h1 className="h-page">{decider.name}</h1>
        <p>
          <Link to="/p/$slug" params={{ slug: decider.slug }} className="link">
            Public page
          </Link>
        </p>
      </div>

      <Columns
        side={
          <>
            <Section id="roles" title="Seats" hint="Each claim on a seat, past, present or to come.">
              {roles.length === 0 && <p className="text-sm">No seat yet. Someone with no seat is not shown on any question.</p>}
              {roles.length > 0 && (
                <ul className="divide-y divide-line border-y border-line">
                  {roles.map((r) => {
                    const seat = tracker.seatById.get(r.seat_id)
                    const body = seat && tracker.bodyById.get(seat.body_id)
                    return (
                      <li key={r.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                        <span>
                          <span className="font-medium">{seat?.label ?? 'A seat that no longer exists'}</span>
                          {body && (
                            <>
                              <span className="text-muted"> · </span>
                              <Link to="/editors/bodies/$slug" params={{ slug: body.slug }} className="link text-muted">
                                {body.name}
                              </Link>
                            </>
                          )}
                          <span className="block text-xs text-muted first-letter:uppercase">
                            {claimLabel(r, tracker.asOf, formatDate)}
                            {r.affiliation && ` · ${r.affiliation}`}
                          </span>
                        </span>
                        <Link to="/editors/roles/$roleId" params={{ roleId: r.id }} className="link shrink-0">
                          Edit <span className="sr-only">the role on {seat?.label}</span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
              <Link to="/editors/roles/new" search={{ person: decider.slug }} className="btn btn-sm">
                Give them a role on a seat
              </Link>
            </Section>

            <Section id="offices" title="Offices" hint="Each office they hold, held or are to hold. An office is given from its own page.">
              {holdings.length === 0 && <p className="text-sm">None.</p>}
              {holdings.length > 0 && (
                <ul className="divide-y divide-line border-y border-line">
                  {holdings.map(({ holder, office }) => (
                    <li key={holder.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                      <span>
                        <span className="font-medium">{office.label}</span>
                        <span className="text-muted"> · {office.body_id ? tracker.bodyById.get(office.body_id)?.name : 'held at large'}</span>
                        <span className="block text-xs text-muted first-letter:uppercase">{holdingLabel(holder, tracker.asOf, formatDate)}</span>
                      </span>
                      <Link to="/editors/holdings/$holdingId" params={{ holdingId: holder.id }} className="link shrink-0">
                        Edit <span className="sr-only">their holding of {office.label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </>
        }
      >
        <PersonForm key={decider.id} editing={decider} />
      </Columns>
    </div>
  )
}
