import { holdsOn, isParty, partyColorSchema, type PartyColor } from '../../shared/schema.ts'
import type { Tracker } from './build-tracker.ts'
import type { Write } from './review-plan.ts'

export type PartyGroup = { name: string; fill: string; rank: number }

// For parties no editor has chosen a colour for, given out in this order. Each is told apart from every other, and from
// the greys below, by readers with protanopia, deuteranopia or tritanopia.
export const PARTY_FILLS = ['#6145d6', '#ee7d2c', '#00cdb1', '#c52688', '#6f6900', '#c09bfc']
const SMALLER_PARTY_FILL = '#979797'
const INDEPENDENT: PartyGroup = { name: 'Independent', fill: '#1b1b1b', rank: 1000 }
const NOT_RECORDED: PartyGroup = { name: 'No party recorded', fill: '#ffffff', rank: 1001 }

export const byParty = (a: PartyGroup, b: PartyGroup) => a.rank - b.rank || a.name.localeCompare(b.name)

type PartyRows = Pick<Tracker, 'everyRoleByDecider' | 'seatById' | 'partyColors'>
export type BodyParty = PartyGroup & { seats: number; chosen: boolean }

// The parties of a body with the voting seats each holds on `day`, most first, then by the seats they are recorded
// against at any time. One with a colour chosen and no seat is last, so its colour can be taken away. Pass today rather
// than the day viewed, so that a party keeps its colour as a reader looks at other days.
export function bodyParties({ everyRoleByDecider, seatById, partyColors }: PartyRows, bodyId: string, day: string): BodyParty[] {
  const chosen = new Map(partyColors.filter((c) => c.body_id === bodyId).map((c) => [c.affiliation, c.color]))
  const seatsOf = new Map([...chosen.keys()].map((name) => [name, { held: new Set<string>(), ever: new Set<string>() }]))
  for (const role of [...everyRoleByDecider.values()].flat()) {
    const seat = seatById.get(role.seat_id)
    if (seat?.body_id !== bodyId || !seat.is_voting || !isParty(role.affiliation)) continue
    const seats = seatsOf.get(role.affiliation) ?? { held: new Set(), ever: new Set() }
    seatsOf.set(role.affiliation, seats)
    seats.ever.add(seat.id)
    if (holdsOn(role, day)) seats.held.add(seat.id)
  }
  const ranked = [...seatsOf].sort(([a, x], [b, y]) => y.held.size - x.held.size || y.ever.size - x.ever.size || a.localeCompare(b))

  // A party keeps the fixed colour of its rank, unless that looks like one an editor chose for another party. It then
  // takes the unused one least like the chosen ones, or else the one the smallest party has, so that the smallest are left grey.
  const onCharts = ranked.flatMap(([name, { ever }]) => (ever.size > 0 ? (chosen.get(name) ?? []) : []))
  const free = PARTY_FILLS.filter((fill) => !onCharts.some((c) => looksLike(c, fill)))
  const nearest = (fill: string) => Math.min(...onCharts.map((c) => distance(linearRgb(c), linearRgb(fill))))
  const lastResort = PARTY_FILLS.filter((fill) => !free.includes(fill) && nearest(fill) >= 0.08).sort((a, b) => nearest(b) - nearest(a))
  const given = new Map(ranked.flatMap(([name], rank) => (!chosen.has(name) && free.includes(PARTY_FILLS[rank]) ? [[name, PARTY_FILLS[rank]] as const] : [])))
  const spare = [...free.filter((fill) => ![...given.values()].includes(fill)), ...lastResort]
  const unchosen = ranked.map(([name]) => name).filter((name) => !chosen.has(name))
  unchosen.forEach((name, at) => {
    if (given.has(name)) return
    const smaller = unchosen.slice(at + 1).findLast((n) => given.has(n))
    const fill = spare.shift() ?? given.get(smaller ?? '')
    if (!fill) return
    if (smaller && given.get(smaller) === fill) given.delete(smaller)
    given.set(name, fill)
  })
  return ranked.map(([name, { held }], rank) => ({ name, rank, seats: held.size, chosen: chosen.has(name), fill: chosen.get(name) ?? given.get(name) ?? SMALLER_PARTY_FILL }))
}

// The other groups on a body's charts that some readers may not tell from this party by colour.
export const lookalikes = (party: BodyParty, parties: readonly BodyParty[]): string[] =>
  [...parties, INDEPENDENT, NOT_RECORDED].filter((other) => other.name !== party.name && looksLike(party.fill, other.fill)).map((other) => other.name)

// Which party group each affiliation in a body falls in.
export function partyGroups(rows: PartyRows, bodyId: string, day: string): (affiliation: string | null) => PartyGroup {
  const groups = new Map(bodyParties(rows, bodyId, day).map((p) => [p.name, p]))
  return (affiliation) => {
    if (!affiliation?.trim()) return NOT_RECORDED
    return isParty(affiliation) ? (groups.get(affiliation) ?? { name: affiliation, fill: SMALLER_PARTY_FILL, rank: groups.size }) : INDEPENDENT
  }
}

// The writes that give a party in a body a colour, or with null take a chosen one away. `color` is #rrggbb.
export function partyColorWrites(bodyId: string, affiliation: string, color: string | null, partyColors: readonly PartyColor[]): Write[] {
  const stored = partyColors.find((c) => c.body_id === bodyId && c.affiliation === affiliation)
  if (color === null) return stored ? [{ on: 'party_colors', type: 'delete', id: stored.id }] : []
  const row = partyColorSchema.parse({ id: `${bodyId}:${affiliation}`, body_id: bodyId, affiliation, color: color.toLowerCase() })
  if (!stored) return [{ on: 'party_colors', type: 'insert', row }]
  return stored.color === row.color ? [] : [{ on: 'party_colors', type: 'update', id: stored.id, changes: { color: row.color } }]
}

// Protanopia, deuteranopia and tritanopia, as Machado, Oliveira and Fernandes (2009) simulate them on linear RGB.
const COLOR_BLINDNESS = [
  [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
]

// Whether two #rrggbb colours are too close to tell two parties apart by, with full colour vision or without:
// their distance in OKLab, where people with full colour vision are asked for more.
function looksLike(a: string, b: string): boolean {
  const [x, y] = [a, b].map(linearRgb)
  const seenBy = (blindness: number[][]) => [x, y].map((rgb) => blindness.map((row) => Math.min(1, Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2]))))
  return distance(x, y) < 0.15 || COLOR_BLINDNESS.map(seenBy).some(([p, q]) => distance(p, q) < 0.08)
}

const linearRgb = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))

function distance(p: number[], q: number[]): number {
  const [x, y] = [p, q].map(oklab)
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

function oklab([r, g, b]: number[]): number[] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}

// The groups the seats fall in with how many each has, largest party of the body first, then independents and seats with no party recorded.
export function partyCounts(groups: PartyGroup[]): { group: PartyGroup; count: number }[] {
  const counts = new Map<string, { group: PartyGroup; count: number }>()
  for (const group of groups) counts.set(group.name, { group, count: (counts.get(group.name)?.count ?? 0) + 1 })
  return [...counts.values()].sort((a, b) => byParty(a.group, b.group))
}
