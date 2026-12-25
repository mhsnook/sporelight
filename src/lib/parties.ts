import { holdsOn, isParty } from '../../shared/schema.ts'
import type { Tracker } from './tracker.tsx'

export type PartyGroup = { name: string; fill: string; rank: number }

// Given out in this order. Each is told apart from every other, and from the greys below, by readers with protanopia,
// deuteranopia or tritanopia. None is the green or red of a standing, or a blue that a reader may know as some party's own.
export const PARTY_FILLS = ['#6145d6', '#ee7d2c', '#00cdb1', '#c52688', '#6f6900', '#c09bfc']
const SMALLER_PARTY_FILL = '#979797'
const INDEPENDENT: PartyGroup = { name: 'Independent', fill: 'var(--color-ink)', rank: 1000 }
const NOT_RECORDED: PartyGroup = { name: 'No party recorded', fill: 'var(--color-surface)', rank: 1001 }

export const byParty = (a: PartyGroup, b: PartyGroup) => a.rank - b.rank || a.name.localeCompare(b.name)

// Which party group each affiliation in a body falls in. Parties rank by the seats they hold on `day`, then by the
// seats they are recorded against at any time. Pass today rather than the day viewed, so that a party keeps its colour
// as a reader looks at other days.
export function partyGroups(tracker: Pick<Tracker, 'everyRoleByDecider' | 'seatById'>, bodyId: string, day: string): (affiliation: string | null) => PartyGroup {
  const seatsOf = new Map<string, { held: Set<string>; ever: Set<string> }>()
  for (const role of [...tracker.everyRoleByDecider.values()].flat()) {
    const seat = tracker.seatById.get(role.seat_id)
    if (seat?.body_id !== bodyId || !seat.is_voting || !isParty(role.affiliation)) continue
    const seats = seatsOf.get(role.affiliation) ?? { held: new Set(), ever: new Set() }
    seatsOf.set(role.affiliation, seats)
    seats.ever.add(seat.id)
    if (holdsOn(role, day)) seats.held.add(seat.id)
  }
  const ranked = [...seatsOf].sort(([a, x], [b, y]) => y.held.size - x.held.size || y.ever.size - x.ever.size || a.localeCompare(b))
  const groups = new Map(ranked.map(([name], rank): [string, PartyGroup] => [name, { name, fill: PARTY_FILLS[rank] ?? SMALLER_PARTY_FILL, rank }]))
  return (affiliation) => {
    if (!affiliation?.trim()) return NOT_RECORDED
    return isParty(affiliation) ? (groups.get(affiliation) ?? { name: affiliation, fill: SMALLER_PARTY_FILL, rank: groups.size }) : INDEPENDENT
  }
}

// The groups the seats fall in with how many each has, largest party of the body first, then independents and seats with no party recorded.
export function partyCounts(groups: PartyGroup[]): { group: PartyGroup; count: number }[] {
  const counts = new Map<string, { group: PartyGroup; count: number }>()
  for (const group of groups) counts.set(group.name, { group, count: (counts.get(group.name)?.count ?? 0) + 1 })
  return [...counts.values()].sort((a, b) => byParty(a.group, b.group))
}
