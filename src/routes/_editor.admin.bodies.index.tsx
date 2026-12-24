import { Link, createFileRoute } from '@tanstack/react-router'
import { formatDate } from '../lib/position.ts'
import { chambersIn } from '../lib/role-form.ts'
import { useTracker } from '../lib/tracker.tsx'
import { Syncing } from '../components/bits.tsx'
import { Section } from '../components/form.tsx'
import { OfficeList } from '../components/OfficeForm.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/admin/bodies/')({ component: Bodies, head: () => headTitle('Bodies') })

const bodyCols = 'break-words md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.3fr)_3rem_minmax(0,1.2fr)_minmax(0,1.3fr)_2rem]'

function Bodies() {
  const { tracker, isReady } = useTracker()
  if (!isReady) return <Syncing />

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link to="/admin" className="link text-sm">
          ← Admin
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="h-page">Bodies</h1>
          <Link to="/admin/bodies/new" className="btn">
            Add a body
          </Link>
        </div>
      </div>
      <p className="text-muted">The legislatures, councils and boards questions are put to, each with its seats and the day its next term starts.</p>
      <div className="card overflow-hidden">
        <div className={`list-head ${bodyCols}`}>
          <span>Body</span>
          <span>Jurisdiction</span>
          <span>Seats</span>
          <span>Chambers</span>
          <span>Next term</span>
          <span />
        </div>
        <ul>
          {tracker.bodiesInOrder.map((b) => {
            const chambers = chambersIn(tracker.seats, b.id).join(', ')
            const nextTerm = b.next_term_on && `${b.next_term_label ?? 'Next term'}, ${formatDate(b.next_term_on)}`
            return (
              <li key={b.id} className={`list-row ${bodyCols}`}>
                <span className="min-w-0 font-semibold">
                  {b.name}
                  {b.is_demo && <span className="font-normal text-faint"> (demo)</span>}
                </span>
                <span className="flex flex-wrap gap-x-4 text-sm text-muted md:contents">
                  <span className="max-md:empty:hidden">{b.jurisdiction}</span>
                  <span className="tabular-nums">
                    {tracker.seatsByBody.get(b.id)?.length ?? 0} <span className="md:sr-only">seats</span>
                  </span>
                  <span className="max-md:empty:hidden">{chambers}</span>
                  <span className="max-md:empty:hidden">{nextTerm}</span>
                </span>
                <Link to="/admin/bodies/$slug" params={{ slug: b.slug }} className="link justify-self-start text-sm font-semibold md:justify-self-end">
                  Edit <span className="sr-only">{b.name}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      </div>
      <Section id="at-large" title="Held at large" hint="Roles that belong to their holder in their own right, such as leading an outside organisation. Each shows with its holder in every body they sit in.">
        <OfficeList offices={tracker.offices.filter((o) => o.body_id === null).sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label))} />
        <Link to="/admin/offices/new" className="btn btn-sm">
          Add an office held at large
        </Link>
      </Section>
    </div>
  )
}
