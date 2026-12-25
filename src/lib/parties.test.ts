import { describe, expect, it } from 'vitest'
import { decider, role, seat, track } from './fixtures.ts'
import { PARTY_FILLS, partyCounts, partyGroups } from './parties.ts'

// One seat for each affiliation, held from `starts_on`.
const chamber = (held: [affiliation: string | null, starts_on?: string][], day = '2026-11-01') => {
  const ids = held.map((_, i) => `p${i}`)
  const t = track({
    deciders: ids.map(decider),
    seats: [...ids.map((id) => seat(id)), seat('elsewhere', { body_id: 'other' })],
    roles: [...held.map(([affiliation, starts_on = null], i) => role(ids[i], ids[i], { affiliation, starts_on })), role('elsewhere', 'p0', { affiliation: 'Highland' })],
  })
  return partyGroups(t, 'body', day)
}

describe('partyGroups', () => {
  it('gives the fixed colours out in order of the seats held, and by name where two hold as many', () => {
    const groupOf = chamber([['Highland'], ['Tidewater'], ['Tidewater'], ['Dockside']])
    expect(['Tidewater', 'Dockside', 'Highland'].map((p) => groupOf(p).fill)).toEqual(PARTY_FILLS.slice(0, 3))
  })

  it('ranks by the day given, with a party that holds no seat yet after those that do', () => {
    const seats: [string, string?][] = [['Highland'], ['Tidewater', '2027-01-01'], ['Tidewater', '2027-01-01']]
    expect([chamber(seats)('Highland').rank, chamber(seats)('Tidewater').rank]).toEqual([0, 1])
    expect([chamber(seats, '2027-02-01')('Highland').rank, chamber(seats, '2027-02-01')('Tidewater').rank]).toEqual([1, 0])
  })

  it('keeps names that are not exactly the same apart, and independents and blanks out of the parties', () => {
    const groupOf = chamber([['Tidewater'], ['Tidewater Party'], ['independent'], [' '], [null]])
    const names = ['Tidewater', 'Tidewater Party', 'independent', ' ', null].map((a) => groupOf(a).name)
    expect(names).toEqual(['Tidewater', 'Tidewater Party', 'Independent', 'No party recorded', 'No party recorded'])
    expect(PARTY_FILLS).not.toContain(groupOf('Independent').fill)
  })

  it('gives parties past the last colour one shared grey, never a colour already used', () => {
    const names = Array.from({ length: PARTY_FILLS.length + 2 }, (_, i) => `Party ${i}`)
    const groupOf = chamber(names.map((n) => [n]))
    const fills = names.map((n) => groupOf(n).fill)
    expect(new Set(fills.slice(0, PARTY_FILLS.length)).size).toBe(PARTY_FILLS.length)
    expect(fills.at(-1)).toBe(fills.at(-2))
    expect(PARTY_FILLS).not.toContain(fills.at(-1))
  })
})

describe('partyCounts', () => {
  it('counts each group once, by the body’s order, with independents and unrecorded last', () => {
    const affiliations = [null, 'Independent', 'Highland', 'Tidewater', 'Tidewater', 'Highland', 'Tidewater']
    const counts = partyCounts(affiliations.map(chamber(affiliations.map((a) => [a]))))
    expect(counts.map((c) => [c.group.name, c.count])).toEqual([
      ['Tidewater', 3],
      ['Highland', 2],
      ['Independent', 1],
      ['No party recorded', 1],
    ])
  })
})
