import { describe, expect, it } from 'vitest'
import type { Direction, Weight } from './schema.ts'
import { calculatePosition, footingOf, isAcross, summarize, type Read, type ReviewOf } from './standing.ts'

const now = new Date('2026-11-12T00:00:00Z')
const said = (occurred_on: string) => ({ occurred_on, onRecord: false })
const bound = (occurred_on: string) => ({ occurred_on, onRecord: true })

describe('footingOf', () => {
  it('is unknown with nothing on file', () => {
    expect(footingOf([], now)).toBe('unknown')
  })

  it('treats an act that binds as standing, however old and however alone', () => {
    expect(footingOf([bound('2019-01-01')], now)).toBe('on_record')
    expect(footingOf([said('2026-11-01'), bound('2021-06-01')], now)).toBe('on_record')
  })

  it('calls a single statement sparse even when it is recent', () => {
    expect(footingOf([said('2026-11-01')], now)).toBe('sparse')
  })

  it('calls it stale once the newest statement is over two years old', () => {
    expect(footingOf([said('2023-04-12')], now)).toBe('stale')
    expect(footingOf([said('2023-04-12'), said('2022-01-01')], now)).toBe('stale')
  })

  it('separates fresh from established by the newest statement', () => {
    expect(footingOf([said('2025-01-22'), said('2026-10-02')], now)).toBe('fresh')
    expect(footingOf([said('2025-01-22'), said('2025-07-30')], now)).toBe('established')
  })
})

const read = (weight: Weight, alignment: Direction, occurred_on: string, inForce = true): Read => ({ alignment, weight, occurred_on, inForce })

describe('calculatePosition', () => {
  it('is null with nothing on the record', () => {
    expect(calculatePosition([])).toBeNull()
  })

  it('does not count a commitment that was taken back', () => {
    expect(calculatePosition([read('concrete', 'aligned', '2026-01-01', false)])).toBeNull()
    expect(calculatePosition([read('concrete', 'aligned', '2026-01-01', false), read('clear', 'against', '2025-06-01')])).toBe('against')
  })

  it('takes a concrete act as where they stand, however old', () => {
    expect(calculatePosition([read('concrete', 'against', '2015-03-01')])).toBe('against')
    expect(calculatePosition([read('concrete', 'lean_aligned', '2015-03-01')])).toBe('lean_aligned')
  })

  it('lets the most recent concrete act decide, so a later one supersedes an earlier one', () => {
    expect(calculatePosition([read('concrete', 'aligned', '2020-01-01'), read('concrete', 'against', '2026-01-01')])).toBe('against')
    expect(calculatePosition([read('concrete', 'against', '2020-01-01'), read('concrete', 'aligned', '2026-01-01')])).toBe('aligned')
    expect(calculatePosition([read('concrete', 'aligned', '2020-01-01'), read('concrete', 'lean_aligned', '2026-01-01')])).toBe('lean_aligned')
  })

  it('is mixed for concrete acts on both sides on the same day', () => {
    expect(calculatePosition([read('concrete', 'aligned', '2026-01-01'), read('concrete', 'against', '2026-01-01')])).toBe('mixed')
  })

  it('moves one step toward the middle for a clear statement on another side after the last concrete act', () => {
    expect(calculatePosition([read('concrete', 'aligned', '2026-01-01'), read('clear', 'against', '2026-02-01')])).toBe('lean_aligned')
    expect(calculatePosition([read('concrete', 'against', '2026-01-01'), read('clear', 'aligned', '2026-02-01')])).toBe('lean_against')
    expect(calculatePosition([read('concrete', 'lean_aligned', '2026-01-01'), read('clear', 'against', '2026-02-01')])).toBe('mixed')
    expect(calculatePosition([read('concrete', 'aligned', '2026-01-01'), read('clear', 'mixed', '2026-02-01')])).toBe('lean_aligned')
  })

  it('leaves a concrete act where it is for a clear statement made before it, on the same day or on the same side', () => {
    expect(calculatePosition([read('concrete', 'aligned', '2026-01-01'), read('clear', 'against', '2025-12-01')])).toBe('aligned')
    expect(calculatePosition([read('concrete', 'aligned', '2026-01-01'), read('clear', 'against', '2026-01-01')])).toBe('aligned')
    expect(calculatePosition([read('concrete', 'aligned', '2026-01-01'), read('clear', 'lean_aligned', '2026-02-01')])).toBe('aligned')
  })

  it('measures a clear statement against the last concrete act, not the first', () => {
    const reads = [read('concrete', 'aligned', '2024-01-01'), read('clear', 'against', '2025-01-01'), read('concrete', 'aligned', '2026-01-01')]
    expect(calculatePosition(reads)).toBe('aligned')
  })

  it('goes by the most recent clear statement after a concrete act, not an earlier one', () => {
    const reads = [read('concrete', 'aligned', '2026-01-01'), read('clear', 'against', '2026-02-01'), read('clear', 'aligned', '2026-03-01')]
    expect(calculatePosition(reads)).toBe('aligned')
  })

  it('takes the most recent clear statement when there is no concrete act', () => {
    expect(calculatePosition([read('clear', 'aligned', '2025-01-01'), read('clear', 'against', '2026-01-01')])).toBe('against')
    expect(calculatePosition([read('clear', 'against', '2026-01-01'), read('clear', 'lean_aligned', '2025-01-01')])).toBe('against')
  })

  it('is mixed when clear statements made on the same day point both ways', () => {
    expect(calculatePosition([read('clear', 'aligned', '2026-01-01'), read('clear', 'against', '2026-01-01')])).toBe('mixed')
  })

  it('ignores passing remarks once there is a clear statement or a concrete act', () => {
    expect(calculatePosition([read('clear', 'aligned', '2025-01-01'), read('passing', 'against', '2026-01-01')])).toBe('aligned')
    expect(calculatePosition([read('concrete', 'aligned', '2025-01-01'), read('passing', 'against', '2026-01-01')])).toBe('aligned')
  })

  it('gives only a lean when all there is are passing remarks, going by the most recent', () => {
    expect(calculatePosition([read('passing', 'aligned', '2026-01-01')])).toBe('lean_aligned')
    expect(calculatePosition([read('passing', 'against', '2026-01-01')])).toBe('lean_against')
    expect(calculatePosition([read('passing', 'lean_aligned', '2026-01-01')])).toBe('lean_aligned')
    expect(calculatePosition([read('passing', 'mixed', '2026-01-01')])).toBe('mixed')
    expect(calculatePosition([read('passing', 'aligned', '2025-01-01'), read('passing', 'against', '2026-01-01')])).toBe('lean_against')
  })
})

describe('calculatePosition with what others say of someone', () => {
  it('gives a lean when a presumed reading is all there is', () => {
    expect(calculatePosition([read('presumed', 'against', '2026-01-01')])).toBe('lean_against')
    expect(calculatePosition([read('presumed', 'aligned', '2026-01-01')])).toBe('lean_aligned')
  })

  it('does not count a presumed reading once there is anything of their own, however slight or old', () => {
    expect(calculatePosition([read('presumed', 'against', '2026-06-01'), read('passing', 'aligned', '2020-01-01')])).toBe('lean_aligned')
    expect(calculatePosition([read('presumed', 'against', '2026-06-01'), read('clear', 'aligned', '2020-01-01')])).toBe('aligned')
  })
})

describe('isAcross', () => {
  it('is true for a reading on the other side of a position, lean or not', () => {
    expect(isAcross('aligned', 'against')).toBe(true)
    expect(isAcross('lean_against', 'lean_aligned')).toBe(true)
    expect(isAcross('against', 'aligned')).toBe(true)
  })

  it('is false on the same side, and whenever either one is mixed', () => {
    expect(isAcross('aligned', 'lean_aligned')).toBe(false)
    expect(isAcross('lean_against', 'against')).toBe(false)
    expect(isAcross('mixed', 'against')).toBe(false)
    expect(isAcross('aligned', 'mixed')).toBe(false)
  })
})

const review = (tier: ReviewOf['tier'], alignment: Direction | null, weight: Weight | null = alignment && 'clear'): ReviewOf => ({ tier, alignment, weight })

describe('summarize', () => {
  it('is null with no reviews', () => {
    expect(summarize([])).toBeNull()
  })

  it('takes an editor review over any number of people who disagree', () => {
    const reviews = [review('person', 'aligned'), review('person', 'aligned'), review('editor', 'against', 'passing')]
    expect(summarize(reviews)).toEqual({ alignment: 'against', weight: 'passing', tier: 'editor' })
  })

  it('takes people over an agent, and an agent when it is all there is', () => {
    expect(summarize([review('agent', 'against'), review('person', 'aligned')])).toEqual({ alignment: 'aligned', weight: 'clear', tier: 'person' })
    expect(summarize([review('agent', 'against', 'concrete')])).toEqual({ alignment: 'against', weight: 'concrete', tier: 'agent' })
  })

  it('averages a yes and a no to mixed', () => {
    expect(summarize([review('person', 'aligned'), review('person', 'against')])?.alignment).toBe('mixed')
  })

  it('averages a mixed and a no to probably no', () => {
    expect(summarize([review('person', 'mixed'), review('person', 'against')])?.alignment).toBe('lean_against')
  })

  it('rounds halves toward mixed', () => {
    expect(summarize([review('person', 'aligned'), review('person', 'lean_aligned')])?.alignment).toBe('lean_aligned')
    expect(summarize([review('person', 'lean_aligned'), review('person', 'mixed')])?.alignment).toBe('mixed')
    expect(summarize([review('person', 'aligned'), review('person', 'aligned'), review('person', 'lean_aligned')])?.alignment).toBe('aligned')
  })

  it("says nothing when every review in the tier that counts says the act says nothing, whatever a lower tier says", () => {
    expect(summarize([review('editor', null), review('person', 'aligned'), review('agent', 'aligned', 'concrete')])).toBeNull()
  })

  it('averages only the reviews that give a position when some in the tier say nothing', () => {
    expect(summarize([review('person', null), review('person', 'against')])).toEqual({ alignment: 'against', weight: 'clear', tier: 'person' })
  })

  it('rounds the weight down', () => {
    expect(summarize([review('person', 'aligned', 'concrete'), review('person', 'aligned', 'clear')])?.weight).toBe('clear')
    expect(summarize([review('person', 'aligned', 'clear'), review('person', 'aligned', 'presumed')])?.weight).toBe('passing')
  })


})

describe('calculatePosition over summaries', () => {
  it('moves off what the model guessed once a person reviews the act', () => {
    const guess = summarize([review('agent', 'aligned', 'concrete')])!
    const reviewed = summarize([review('agent', 'aligned', 'concrete'), review('person', 'against', 'clear')])!
    expect(calculatePosition([{ ...guess, occurred_on: '2026-01-01', inForce: true }])).toBe('aligned')
    expect(calculatePosition([{ ...reviewed, occurred_on: '2026-01-01', inForce: true }])).toBe('against')
  })

  it('treats a summary of probably no on a concrete act as where they stand', () => {
    const summary = summarize([review('person', 'mixed', 'concrete'), review('person', 'against', 'concrete')])!
    expect(calculatePosition([{ ...summary, occurred_on: '2026-01-01', inForce: true }])).toBe('lean_against')
  })
})
