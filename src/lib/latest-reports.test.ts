import { describe, expect, it } from 'vitest'
import { act, decider, decision, question, report, role, seat, source, track } from './fixtures.ts'
import { latestReports } from './latest-reports.ts'

const latest = (acts: { id: string; by: string; on: string | null; in: string[] }[], limit = 3) => {
  const ferry = question('ferry')
  const people = ['ana', 'ben', 'cy']
  const t = track({
    questions: [ferry],
    deciders: [...people, 'gone'].map(decider),
    seats: people.map((id) => seat(`seat-${id}`)),
    // Ana holds one seat and is due to take another.
    roles: [...people.map((id) => role(`seat-${id}`, id)), role('seat-ben', 'ana', { starts_on: '2027-01-01' }), role('seat-cy', 'gone', { ends_on: '2020-01-01' })],
    sources: ['paper', 'radio', 'letter'].map((id) => source(id)),
    acts: acts.map((a) => act(a.id, a.by, { occurred_on: a.on })),
    reports: acts.flatMap((a) => a.in.map((s) => report(s, a.id))),
    decisions: acts.map((a) => decision(a.id, 'ferry', 'aligned')),
  })
  return latestReports(t.board(ferry), limit).map((r) => [r.entry.act.id, r.decider.id, r.others])
}

describe('latestReports', () => {
  it('lists the newest act of each source, newest first, and one with no date last', () => {
    expect(
      latest([
        { id: 'undated', by: 'cy', on: null, in: ['letter'] },
        { id: 'old', by: 'ana', on: '2026-01-01', in: ['paper'] },
        { id: 'new', by: 'ben', on: '2026-03-01', in: ['radio'] },
      ]),
    ).toEqual([
      ['new', 'ben', 0],
      ['old', 'ana', 0],
      ['undated', 'cy', 0],
    ])
  })

  it('gives a source many people are in one place, and counts each of the others once', () => {
    expect(
      latest([
        { id: 'a1', by: 'ana', on: '2026-03-01', in: ['letter'] },
        { id: 'b1', by: 'ben', on: '2026-02-01', in: ['letter'] },
        { id: 'b2', by: 'ben', on: '2026-01-01', in: ['letter'] },
        { id: 'a2', by: 'ana', on: '2026-01-01', in: ['letter'] },
      ]),
    ).toEqual([['a1', 'ana', 1]])
  })

  it('counts an act as in a source it is also reported in, whichever comes first', () => {
    expect(
      latest([
        { id: 'a', by: 'ana', on: '2026-03-01', in: ['paper', 'letter'] },
        { id: 'b', by: 'ben', on: '2026-02-01', in: ['letter', 'radio'] },
      ]),
    ).toEqual([['a', 'ana', 1]])
  })

  it('counts someone in the sources of two reports under both', () => {
    expect(
      latest([
        { id: 'a', by: 'ana', on: '2026-03-01', in: ['paper'] },
        { id: 'b', by: 'ben', on: '2026-02-01', in: ['radio'] },
        { id: 'c', by: 'cy', on: '2026-01-01', in: ['paper', 'radio'] },
      ]),
    ).toEqual([
      ['a', 'ana', 1],
      ['b', 'ben', 1],
    ])
  })

  it('stops at the limit and leaves out people with no claim on a seat now or to come', () => {
    const acts = [
      { id: 'g', by: 'gone', on: '2026-06-01', in: ['paper'] },
      { id: 'b', by: 'ben', on: '2026-05-01', in: ['radio'] },
      { id: 'c', by: 'cy', on: '2026-04-01', in: ['letter'] },
    ]
    expect(latest(acts, 1)).toEqual([['b', 'ben', 0]])
  })
})
