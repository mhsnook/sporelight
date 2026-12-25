import { useId, useRef, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { framedText } from '../../../shared/framing.ts'
import { DIRECTIONS, WEIGHTS, type Direction, type Weight } from '../../../shared/schema.ts'
import { STANDING_BG, STANDING_COLOR, WEIGHT_HINT, WEIGHT_LABEL, stanceLabel } from '../../lib/position.ts'

type Stop<T> = { value: T; label: string }

const THUMB_PX = 26
const FIRST_KEYS = ['ArrowRight', 'ArrowUp', 'PageUp', 'Home', 'Enter', ' ']
const LAST_KEYS = ['ArrowLeft', 'ArrowDown', 'PageDown', 'End']

// Puts each of four labels under its stop: the outer two at the ends, the inner two centred a third of the way in.
const UNDER_STOPS = 'grid-cols-[22fr_22.66fr_10.68fr_22.66fr_22fr] *:text-center [&>:first-child]:text-left [&>:nth-child(3)]:col-start-4 [&>:last-child]:text-right'

// A slider over four named stops, with the chosen one's name in a chip beside the label.
function StopSlider<T extends string>({
  label,
  stops,
  value,
  empty,
  onPick,
  color,
  chipClassName,
  filled = false,
  children,
}: {
  label: string
  // Four of them: the labels are laid out for that many.
  stops: readonly Stop<T>[]
  value: T | null
  // What the chip says while no stop is chosen.
  empty: string
  onPick: (value: T) => void
  // The thumb's colour, and the track's where `filled` colours it up to the thumb.
  color: string
  chipClassName: string
  filled?: boolean
  // What is said under the slider, read out as its description.
  children: ReactNode
}) {
  const id = useId()
  const at = stops.findIndex((s) => s.value === value)
  const isEmpty = at === -1
  const shown = isEmpty ? empty : stops[at].label

  // A range input always holds a number, so an empty slider's is at its first stop and reports no change when that stop
  // is pressed. Some touch browsers report none for any press on the track. Then the stop is read from where the press was.
  const hasMoved = useRef(false)
  function onClick(e: MouseEvent<HTMLInputElement>) {
    if (hasMoved.current) return
    const track = e.currentTarget.getBoundingClientRect()
    const along = (e.clientX - track.left - THUMB_PX / 2) / (track.width - THUMB_PX)
    const pressed = Math.round(Math.min(1, Math.max(0, along)) * (stops.length - 1))
    if (pressed !== at) onPick(stops[pressed].value)
  }
  function onKeyDown(e: KeyboardEvent) {
    if (!isEmpty || e.metaKey || e.ctrlKey || e.altKey || !(FIRST_KEYS.includes(e.key) || LAST_KEYS.includes(e.key))) return
    e.preventDefault()
    onPick(stops[LAST_KEYS.includes(e.key) ? stops.length - 1 : 0].value)
  }

  return (
    <div className="@container">
      <div className="flex min-h-8 items-center justify-between gap-3">
        {/* Not a <label>: a press on one is passed on to the slider, which would pick a stop. */}
        <span id={`${id}-label`} className="text-sm font-bold">
          {label}
        </span>
        <span aria-hidden="true" className={`rounded-full border-2 px-3 py-0.5 text-center text-sm leading-tight font-bold transition-colors duration-150 ${isEmpty ? 'border-line text-muted' : `border-ink ${chipClassName}`}`}>
          {shown}
        </span>
      </div>
      <input
        type="range"
        aria-labelledby={`${id}-label`}
        min={0}
        max={stops.length - 1}
        step={1}
        value={isEmpty ? 0 : at}
        aria-valuetext={shown}
        aria-describedby={`${id}-about`}
        onPointerDown={() => (hasMoved.current = false)}
        onChange={(e) => {
          hasMoved.current = true
          onPick(stops[Number(e.target.value)].value)
        }}
        onClick={onClick}
        onKeyDown={onKeyDown}
        data-empty={isEmpty || undefined}
        className="stop-slider"
        style={{ '--stop-color': color, '--stop-fill': filled && !isEmpty ? `${(at / (stops.length - 1)) * 100}%` : '0%' } as CSSProperties}
      />
      <div className={`grid items-start text-center text-[13px] leading-tight @max-[18rem]:text-[11px] ${UNDER_STOPS}`}>
        {stops.map((s, i) => (
          // The slider is what the keyboard reaches; these are for pressing.
          <button key={s.value} type="button" tabIndex={-1} onClick={() => onPick(s.value)} className={`flex min-h-9 cursor-pointer flex-col self-stretch pb-1 [overflow-wrap:anywhere] ${i === at ? 'font-bold text-ink' : 'text-muted'}`}>
            <span className="w-full">{s.label}</span>
          </button>
        ))}
      </div>
      <div id={`${id}-about`} className="mt-1.5 text-[13px] leading-[1.4] text-muted">
        {children}
      </div>
    </div>
  )
}

export function DirectionSlider({ question, direction, empty = 'Not chosen', onPick }: { question: Parameters<typeof stanceLabel>[1] & Parameters<typeof framedText>[0]; direction: Direction | null; empty?: string; onPick: (direction: Direction) => void }) {
  return (
    <StopSlider
      label="Which way does it point?"
      stops={DIRECTIONS.map((d) => ({ value: d, label: stanceLabel(d, question) }))}
      value={direction}
      empty={empty}
      onPick={onPick}
      color={STANDING_COLOR[direction ?? 'unknown']}
      chipClassName={direction ? STANDING_BG[direction] : ''}
    >
      {framedText(question)}
    </StopSlider>
  )
}

const WEIGHT_STOPS = WEIGHTS.map((value) => ({ value, label: WEIGHT_LABEL[value] }))

export function WeightSlider({ weight, onPick }: { weight: Weight | null; onPick: (weight: Weight) => void }) {
  return (
    <StopSlider label="How much does it count?" stops={WEIGHT_STOPS} value={weight} empty="Not chosen" onPick={onPick} color="var(--color-muted)" chipClassName="bg-muted text-paper" filled>
      {weight ? WEIGHT_HINT[weight] : 'Nothing is filled in. Pick how much it counts.'}
    </StopSlider>
  )
}
