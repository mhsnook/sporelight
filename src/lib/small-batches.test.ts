import { expect, it } from 'vitest'
import { OPS_PER_BATCH, inSmallBatches } from './small-batches.ts'

const inserts = (count: number) => Array.from({ length: count }, (_, i) => ({ type: 'insert' as const, value: { id: `r${i}` } }))

it('splits a long batch, keeping every row, its order and the order of the tables', () => {
  const people = inserts(OPS_PER_BATCH * 2 + 3)
  const seats = inserts(1)
  const small = inSmallBatches([
    { channel: 'deciders', ops: people },
    { channel: 'seats', ops: seats },
  ])
  expect(small.map((b) => [b.channel, b.ops.length])).toEqual([
    ['deciders', OPS_PER_BATCH],
    ['deciders', OPS_PER_BATCH],
    ['deciders', 3],
    ['seats', 1],
  ])
  expect(small.slice(0, 3).flatMap((b) => b.ops)).toEqual(people)
})
