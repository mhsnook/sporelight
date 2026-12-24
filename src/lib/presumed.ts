import type { Question } from '../../shared/schema.ts'
import type { Contender, Presumption } from './build-tracker.ts'
import { SPECTRUM, standingLabel, type Standing } from './position.ts'

// Where charts, tallies and lists put someone, and whether that is presumed
// from who speaks for them. Presumed both ways is `unknown` and presumed.
export type Placement = { standing: Standing; presumed: boolean }

export const placementOf = ({ standing, presumed }: Pick<Contender, 'standing' | 'presumed'>): Placement =>
  presumed ? { standing: presumed.position ?? 'unknown', presumed: true } : { standing, presumed: false }

type Labelled = Pick<Question, 'kind' | 'act_label'>

export const presumedLabel = (position: Presumption['position'], question: Labelled) => (position ? `Presumed ${standingLabel(position, question).toLowerCase()}` : 'Presumed both ways')

export const placementLabel = ({ standing, presumed }: Placement, question: Labelled) =>
  presumed ? presumedLabel(standing === 'unknown' ? null : standing, question) : standingLabel(standing, question)

// Left to right across a chart. Presumed places sit on the inner side of the stated ones of the same position.
export const PLACEMENTS: Placement[] = SPECTRUM.flatMap((standing, i) => {
  const stated = { standing, presumed: false }
  const presumed = { standing, presumed: true }
  return i < SPECTRUM.indexOf('unknown') ? [stated, presumed] : [presumed, stated]
})
const orderKey = (p: Placement) => PLACEMENTS.findIndex((other) => other.standing === p.standing && other.presumed === p.presumed)
export const byPlacement = (a: Placement, b: Placement) => orderKey(a) - orderKey(b)

// How many people are in each place that has any, left to right.
export function tally(people: readonly Pick<Contender, 'standing' | 'presumed'>[]): (Placement & { count: number })[] {
  const placed = people.map(placementOf)
  return PLACEMENTS.map((p) => ({ ...p, count: placed.filter((q) => q.standing === p.standing && q.presumed === p.presumed).length })).filter((p) => p.count > 0)
}
export const countIn = (counts: ReturnType<typeof tally>, standing: Standing, presumed: boolean) => counts.find((c) => c.standing === standing && c.presumed === presumed)?.count ?? 0
