import { describe, expect, it } from 'vitest'
import type { PartyColor } from '../../shared/schema.ts'
import { decider, partyColor, role, seat, track } from './fixtures.ts'
import { PARTY_FILLS, bodyParties, lookalikes, partyColorWrites, partyCounts, partyGroups } from './parties.ts'

// One seat for each affiliation, held from `starts_on`.
const chamber = (held: [affiliation: string | null, starts_on?: string][], day = '2026-11-01') => partyGroups(rowsOf(held), 'body', day)
const rowsOf = (held: [affiliation: string | null, starts_on?: string][], partyColors: PartyColor[] = []) => {
  const ids = held.map((_, i) => `p${i}`)
  return track({
    partyColors,
    deciders: ids.map(decider),
    seats: [...ids.map((id) => seat(id)), seat('elsewhere', { body_id: 'other' })],
    roles: [...held.map(([affiliation, starts_on = null], i) => role(ids[i], ids[i], { affiliation, starts_on })), role('elsewhere', 'p0', { affiliation: 'Highland' })],
  })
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

describe('a colour an editor chose', () => {
  const held: [string][] = [['Tidewater'], ['Tidewater'], ['Tidewater'], ['Highland'], ['Highland'], ['Dockside']]
  const fills = (partyColors: PartyColor[]) => bodyParties(rowsOf(held, partyColors), 'body', '2026-11-01').map((p) => p.fill)

  it('is the party’s on that body, whatever its rank, and leaves the others as they were', () => {
    expect(fills([partyColor('Highland', '#101010'), partyColor('Tidewater', '#202020', 'other')])).toEqual([PARTY_FILLS[0], '#101010', PARTY_FILLS[2]])
  })

  it('moves a party that was given nearly the same colour to one nobody has', () => {
    const near = PARTY_FILLS[0].replace(/.$/, '0')
    const [first, second, third] = fills([partyColor('Highland', near)])
    expect(second).toBe(near)
    expect(third).toBe(PARTY_FILLS[2])
    expect(PARTY_FILLS.slice(1)).toContain(first)
    expect(first).not.toBe(third)
  })

  it('leaves the smallest parties grey, not the largest, when it takes a fixed colour out of use', () => {
    const names = PARTY_FILLS.map((_, i) => `Party ${i}`)
    const rows = rowsOf([...names.map((n): [string] => [n]), ['Party 9']], [partyColor('Party 9', PARTY_FILLS[0])])
    const fills = bodyParties(rows, 'body', '2026-11-01').map((p) => p.fill)
    expect(fills[0]).toBe(PARTY_FILLS[5])
    expect(fills.slice(1, 5)).toEqual(PARTY_FILLS.slice(1, 5))
    expect(PARTY_FILLS).not.toContain(fills[5])
  })

  it('leaves nobody grey while a fixed colour that is only somewhat like a chosen one is unused', () => {
    const names = PARTY_FILLS.map((_, i): [string] => [`Party ${i}`])
    // Red, blue and light blue, which between them are taken for five of the six fixed colours.
    const chosen = [partyColor('Party 0', '#e02b35'), partyColor('Party 1', '#1f5fd0'), partyColor('Party 2', '#4fa8e8')]
    const others = bodyParties(rowsOf(names, chosen), 'body', '2026-11-01').slice(3).map((p) => p.fill)
    expect(new Set(others).size).toBe(3)
    for (const fill of others) expect(PARTY_FILLS).toContain(fill)
  })

  it('takes no fixed colour from the parties on the charts when its own party has never had a seat', () => {
    expect(fills([partyColor('Orchard', PARTY_FILLS[0])]).slice(0, 3)).toEqual(PARTY_FILLS.slice(0, 3))
  })

  it('keeps a fixed colour that some colour-blind readers would take for it from the other parties', () => {
    // With deuteranopia this pink and the third fixed colour look the same.
    const [, , third] = fills([partyColor('Highland', '#ee7fac')])
    expect(third).not.toBe(PARTY_FILLS[2])
  })

  it('is pointed out where it looks like another party’s or the colour of independents', () => {
    const parties = bodyParties(rowsOf(held, [partyColor('Highland', '#101010'), partyColor('Dockside', '#101012')]), 'body', '2026-11-01')
    expect(lookalikes(parties[1], parties)).toEqual(['Dockside', 'Independent'])
    expect(lookalikes(parties[0], parties)).toEqual([])
  })

  it('is listed for a party nobody has a seat for any more, so it can be taken away', () => {
    const parties = bodyParties(rowsOf(held, [partyColor('Orchard', '#101010')]), 'body', '2026-11-01')
    expect(parties.map((p) => [p.name, p.seats, p.chosen])).toEqual([
      ['Tidewater', 3, false],
      ['Highland', 2, false],
      ['Dockside', 1, false],
      ['Orchard', 0, true],
    ])
  })
})

describe('partyColorWrites', () => {
  const stored = [partyColor('Tidewater', '#102030'), partyColor('Tidewater', '#405060', 'other')]

  it('adds, changes or removes the one row for the party on that body', () => {
    expect(partyColorWrites('body', 'Highland', '#ABCDEF', stored)).toEqual([{ on: 'party_colors', type: 'insert', row: partyColor('Highland', '#abcdef') }])
    expect(partyColorWrites('other', 'Tidewater', '#abcdef', stored)).toEqual([{ on: 'party_colors', type: 'update', id: 'other:Tidewater', changes: { color: '#abcdef' } }])
    expect(partyColorWrites('body', 'Tidewater', null, stored)).toEqual([{ on: 'party_colors', type: 'delete', id: 'body:Tidewater' }])
  })

  it('writes nothing when nothing changes, and refuses what is not a colour', () => {
    expect(partyColorWrites('body', 'Tidewater', '#102030', stored)).toEqual([])
    expect(partyColorWrites('body', 'Highland', null, stored)).toEqual([])
    expect(() => partyColorWrites('body', 'Highland', 'red', stored)).toThrow()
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
