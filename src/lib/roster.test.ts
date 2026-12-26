import { expect, it } from 'vitest'
import { decider, role, seat, track } from './fixtures.ts'
import { byChamber, seatsFound } from './roster.ts'

const tracker = track({
  seats: [
    seat('Ward 10', { chamber: 'Council' }),
    seat('Ward 9', { chamber: 'Council', region: 'Harbourside' }),
    seat('Clerk'),
    seat('Mayor', { chamber: 'Board' }),
    seat('Elsewhere', { body_id: 'other' }),
  ],
  deciders: [decider('ann'), decider('bob'), decider('cy')],
  roles: [role('Ward 10', 'ann', { affiliation: 'Tide' }), role('Ward 9', 'bob', { ends_on: '2026-01-01' }), role('Mayor', 'cy', { certainty: 'possible' })],
})
const labels = (text?: string) => seatsFound(tracker, 'body', text).map((s) => s.label)

it('gives a body’s own seats, by chamber and then in reading order', () => {
  expect(byChamber(seatsFound(tracker, 'body')).map((c) => [c.chamber, c.seats.map((s) => s.label)])).toEqual([
    [null, ['Clerk']],
    ['Board', ['Mayor']],
    ['Council', ['Ward 9', 'Ward 10']],
  ])
  expect(seatsFound(tracker, 'nobody')).toEqual([])
})

it('finds seats by label, region, chamber, party, and whoever holds or may hold them on the day viewed', () => {
  expect(labels('ward 1')).toEqual(['Ward 10'])
  expect(labels('HARBOUR')).toEqual(['Ward 9'])
  expect(labels('council')).toEqual(['Ward 9', 'Ward 10'])
  expect(labels('tide')).toEqual(['Ward 10'])
  expect(labels('cy')).toEqual(['Mayor'])
  // Bob left the seat before that day.
  expect(labels('bob')).toEqual([])
})
