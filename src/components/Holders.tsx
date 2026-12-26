import { Link } from '@tanstack/react-router'
import type { Certainty, Office } from '../../shared/schema.ts'
import { useIsEditor } from '../lib/auth.ts'
import { useTracker } from '../lib/tracker.tsx'
import { CertaintyTag } from './bits.tsx'

// What an editor changes a row with, at the end of the row.
export const ROW_EDIT = 'inline-flex min-h-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-ink bg-editor px-3 text-sm font-bold hover:bg-editor-deep'

// Whoever holds a seat or an office on the day viewed, from the claims in effect then. One who may yet hold it is marked so.
export function Holders({ claims }: { claims: { id: string; decider_id: string; certainty: Certainty; affiliation?: string | null }[] }) {
  const { tracker } = useTracker()
  const held = claims.flatMap((claim) => {
    const person = tracker.deciderById.get(claim.decider_id)
    return person ? [{ claim, person }] : []
  })
  if (held.length === 0) return <span className="text-faint">Vacant</span>
  return held.map(({ claim, person }) => (
    <span key={claim.id} className="flex flex-wrap items-center gap-x-2">
      <Link to="/p/$slug" params={{ slug: person.slug }} className="link font-bold">
        {person.name}
      </Link>
      {claim.affiliation && <span className="text-sm text-muted">{claim.affiliation}</span>}
      <CertaintyTag certainty={claim.certainty} />
    </span>
  ))
}

const inOrder = (a: Office, b: Office) => a.sort - b.sort || a.label.localeCompare(b.label)

// Offices with whoever holds each. Editors also get a link to each office's page.
export function OfficeList({ offices }: { offices: Office[] }) {
  const { tracker } = useTracker()
  const editor = useIsEditor()
  if (offices.length === 0) return <p className="text-sm">None yet.</p>
  return (
    <ul className="divide-y divide-line border-y border-line">
      {[...offices].sort(inOrder).map((o) => (
        <li key={o.id} className="flex items-start justify-between gap-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-muted">
              {o.label}
              {o.chamber && ` · ${o.chamber}`}
            </span>
            <Holders claims={(tracker.sittingByOffice.get(o.id) ?? []).map((t) => t.holder)} />
          </span>
          {editor && (
            <Link to="/editors/offices/$officeId" params={{ officeId: o.id }} className={ROW_EDIT}>
              Edit <span className="sr-only">{o.label}</span>
            </Link>
          )}
        </li>
      ))}
    </ul>
  )
}
