import { useId, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'

export type Stop<T> = { value: T; label: string }

const FIRST_KEYS = ['ArrowRight', 'ArrowUp', 'Home', 'Enter', ' ']
const LAST_KEYS = ['ArrowLeft', 'ArrowDown', 'End']

// Puts each of four labels under its stop: the outer two at the ends, the inner two centred a third of the way in.
const UNDER_STOPS = 'grid-cols-[22fr_22.66fr_10.68fr_22.66fr_22fr] *:text-center [&>:first-child]:text-left [&>:nth-child(3)]:col-start-4 [&>:last-child]:text-right'

// A slider over four named stops, with the chosen one's name in a chip beside the label.
export function StopSlider<T extends string>({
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

  // A range input always holds a number, so one that shows nothing chosen reports no change when its first stop is pressed.
  const pickFromEmpty = (position: number) => isEmpty && onPick(stops[position].value)
  function onKeyDown(e: KeyboardEvent) {
    if (!isEmpty || !(FIRST_KEYS.includes(e.key) || LAST_KEYS.includes(e.key))) return
    e.preventDefault()
    pickFromEmpty(LAST_KEYS.includes(e.key) ? stops.length - 1 : 0)
  }

  return (
    <div>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-bold">
          {label}
        </label>
        <span aria-hidden="true" className={`rounded-full border-2 px-3 py-0.5 text-center text-sm leading-tight font-bold transition-colors duration-150 ${isEmpty ? 'border-dashed border-faint text-muted' : `border-ink ${chipClassName}`}`}>
          {shown}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={stops.length - 1}
        step={1}
        value={isEmpty ? 0 : at}
        aria-valuetext={shown}
        aria-describedby={`${id}-about`}
        onChange={(e) => onPick(stops[Number(e.target.value)].value)}
        onClick={(e) => pickFromEmpty(Number(e.currentTarget.value))}
        onKeyDown={onKeyDown}
        data-empty={isEmpty || undefined}
        className="stop-slider"
        style={{ '--stop-color': color, '--stop-fill': filled && !isEmpty ? `${(at / (stops.length - 1)) * 100}%` : '0%' } as CSSProperties}
      />
      <div className={`grid items-start text-center text-[13px] leading-tight ${UNDER_STOPS}`}>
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
