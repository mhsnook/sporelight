import { framedText, type FramedQuestion } from '../../../shared/framing.ts'
import { DIRECTIONS, WEIGHTS, type Direction, type Weight } from '../../../shared/schema.ts'
import { STANDING_BG, STANDING_COLOR, WEIGHT_HINT, WEIGHT_LABEL, stanceLabel } from '../../lib/position.ts'
import { StopSlider } from './StopSlider.tsx'

const WEIGHT_STOPS = WEIGHTS.map((value) => ({ value, label: WEIGHT_LABEL[value] }))

export function DirectionSlider({ question, value, empty = 'Not chosen', onPick }: { question: FramedQuestion; value: Direction | null; empty?: string; onPick: (direction: Direction) => void }) {
  return (
    <StopSlider
      label="Which way does it point?"
      stops={DIRECTIONS.map((d) => ({ value: d, label: stanceLabel(d, question) }))}
      value={value}
      empty={empty}
      onPick={onPick}
      color={STANDING_COLOR[value ?? 'unknown']}
      chipClassName={value ? STANDING_BG[value] : ''}
    >
      {framedText(question)}
    </StopSlider>
  )
}

export function WeightSlider({ value, onPick }: { value: Weight | null; onPick: (weight: Weight) => void }) {
  return (
    <StopSlider label="How much does it count?" stops={WEIGHT_STOPS} value={value} empty="Not chosen" onPick={onPick} color="var(--color-muted)" chipClassName="bg-muted text-paper" filled>
      {value ? WEIGHT_HINT[value] : 'Nothing is filled in. Pick how much it counts.'}
    </StopSlider>
  )
}
