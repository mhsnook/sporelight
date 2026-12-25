import { useState } from 'react'
import type { Body } from '../../shared/schema.ts'
import { bodyParties, lookalikes, partyColorWrites, type BodyParty } from '../lib/parties.ts'
import { plural } from '../lib/position.ts'
import { commit } from '../lib/review.ts'
import { today, useTracker } from '../lib/tracker.tsx'
import { Section, notSaved } from './form.tsx'

const SUGGESTED = [
  { name: 'Red', color: '#e02b35' },
  { name: 'Orange', color: '#f47230' },
  { name: 'Yellow', color: '#f2c200' },
  { name: 'Green', color: '#17803d' },
  { name: 'Light blue', color: '#4fa8e8' },
  { name: 'Blue', color: '#1f5fd0' },
  { name: 'Purple', color: '#7b3fb5' },
  { name: 'Pink', color: '#ee7fac' },
]

export function PartyColors({ body }: { body: Body }) {
  const { tracker } = useTracker()
  const parties = bodyParties(tracker, body.id, today())
  return (
    <Section
      id="party-colors"
      title="Party colours"
      hint="A question’s seat chart can be coloured by party. A party with no colour chosen here is given one, which can change as the number of seats it holds does."
    >
      {parties.length === 0 ? (
        <p className="text-sm">No voting seat here has had a holder with a party.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {parties.map((party) => (
            <PartyColorItem key={party.name} body={body} party={party} alike={party.chosen ? lookalikes(party, parties) : []} />
          ))}
        </ul>
      )}
    </Section>
  )
}

function PartyColorItem({ body, party, alike }: { body: Body; party: BodyParty; alike: string[] }) {
  const { tracker } = useTracker()
  const [picking, setPicking] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const changed = picking !== null && picking !== party.fill

  function choose(color: string | null) {
    setPicking(null)
    setError(null)
    const writes = partyColorWrites(body.id, party.name, color, tracker.partyColors)
    if (writes.length === 0) return
    // One write at a time: the room can take two sent together in either order.
    setSaving(true)
    commit(writes)
      .catch((err: unknown) => setError(notSaved(err)))
      .finally(() => setSaving(false))
  }

  return (
    <li className="space-y-2 py-3 text-sm">
      <p>
        <span className="font-medium">{party.name}</span>
        <span className="text-muted">
          {' '}
          · {plural(party.seats, 'seat', 'seats')} today · {party.chosen ? 'colour chosen' : 'colour given automatically'}
        </span>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="color"
          aria-label={`Colour of ${party.name}`}
          className="h-9 w-14 cursor-pointer rounded-lg border-2 border-ink bg-surface p-1"
          value={picking ?? party.fill}
          onChange={(e) => setPicking(e.target.value)}
        />
        {SUGGESTED.map(({ name, color }) => (
          <button
            key={color}
            type="button"
            disabled={saving}
            title={name}
            aria-label={`${name} for ${party.name}`}
            aria-pressed={party.chosen && party.fill === color}
            onClick={() => choose(color)}
            className="size-7 cursor-pointer rounded-full border-2 border-ink aria-pressed:ring-2 aria-pressed:ring-ink aria-pressed:ring-offset-2"
            style={{ background: color }}
          />
        ))}
        {changed ? (
          <button type="button" className="btn btn-sm" disabled={saving} onClick={() => choose(picking)}>
            Save<span className="sr-only"> the colour of {party.name}</span>
          </button>
        ) : (
          !party.chosen && (
            <button type="button" className="link" disabled={saving} onClick={() => choose(party.fill)}>
              Keep this one<span className="sr-only"> for {party.name}</span>
            </button>
          )
        )}
        {party.chosen && (
          <button type="button" className="link" disabled={saving} onClick={() => choose(null)}>
            Remove<span className="sr-only"> the colour chosen for {party.name}</span>
          </button>
        )}
      </div>
      {alike.length > 0 && <p className="text-muted">Some readers may not tell this colour from the one for {alike.join(' or ')}.</p>}
      {error && <p className="text-sm text-oppose">{error}</p>}
    </li>
  )
}
