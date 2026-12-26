import type { Seat } from '../../shared/schema.ts'
import { groupBy, type Tracker } from './build-tracker.ts'
import { byLabel } from './role-form.ts'

// A body's seats by chamber and then by label. With `text`, those that have it in their label, region or chamber,
// or in the name or party of someone who holds or may hold them on the day viewed.
export function seatsFound(tracker: Pick<Tracker, 'seatsByBody' | 'rolesBySeat' | 'deciderById'>, bodyId: string, text = ''): Seat[] {
  const needle = text.trim().toLowerCase()
  const holders = (seat: Seat) => (tracker.rolesBySeat.get(seat.id) ?? []).flatMap((r) => [tracker.deciderById.get(r.decider_id)?.name, r.affiliation])
  return (tracker.seatsByBody.get(bodyId) ?? [])
    .filter((s) => !needle || [s.label, s.region, s.chamber, ...holders(s)].join(' ').toLowerCase().includes(needle))
    .sort((a, b) => (a.chamber ?? '').localeCompare(b.chamber ?? '') || byLabel(a.label, b.label))
}

// The same seats a chamber at a time. A chamber of null holds those in none.
export const byChamber = (seats: Seat[]) => [...groupBy(seats, (s) => s.chamber)].map(([chamber, inChamber]) => ({ chamber, seats: inChamber }))
