import { stanceOf } from '../../shared/framing.ts'
import type { Contender, Presumption } from './build-tracker.ts'
import { SPECTRUM, isLean, standingLabel, type Labelled, type Standing } from './position.ts'

// Where charts, tallies and lists put someone, and whether that is presumed
// from who speaks for them. Presumed both ways is `unknown` and presumed.
export type Placement = { standing: Standing; presumed: boolean }

export const placementOf = ({ standing, presumed }: Pick<Contender, 'standing' | 'presumed'>): Placement =>
  presumed ? { standing: presumed.alignment ?? 'unknown', presumed: true } : { standing, presumed: false }

// "Presumed to support", "Presumed to probably oppose", "Presumed mixed". Nobody is presumed to have done a formal act.
export const presumedLabel = (alignment: Presumption['alignment'], question: Pick<Labelled, 'verb'>) =>
  alignment === null ? 'Presumed both ways' : alignment === 'mixed' ? 'Presumed mixed' : `Presumed to ${isLean(alignment) ? 'probably ' : ''}${stanceOf(alignment, question.verb)}`

export const placementLabel = ({ standing, presumed }: Placement, question: Labelled) =>
  presumed ? presumedLabel(standing === 'unknown' ? null : standing, question) : standingLabel(standing, question)

// Left to right across a chart. Presumed places sit on the inner side of the stated ones with the same standing.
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
