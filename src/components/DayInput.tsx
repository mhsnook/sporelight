import { useEffect, useRef, useState } from 'react'
import { useDates } from '../lib/tracker.tsx'

type DayInputProps = {
  id: string
  // Days in and out are YYYY-MM-DD, and '' is no day. Given `value`, the parent holds the day; without it, a form reads it under `name`.
  value?: string
  defaultValue?: string
  // Called with '' while what is typed is not a day, as a native date input's change event is.
  onChange?: (day: string) => void
  name?: string
  max?: string
  required?: boolean
  disabled?: boolean
  // For a line of small text.
  compact?: boolean
}

let pressing = false
window.addEventListener('pointerdown', () => void (pressing = true), true)
for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, () => void (pressing = false), true)

// Showing a problem moves what is below the field. A press on a button there takes focus from the field first, and
// the button must still be under the pointer when the press ends, or it is not a click.
function afterPress(run: () => void) {
  if (!pressing) return run()
  const ended = new AbortController()
  for (const end of ['pointerup', 'pointercancel']) {
    window.addEventListener(end, () => (ended.abort(), setTimeout(run)), { signal: ended.signal })
  }
}

// A day typed in the site's date style, or picked from the browser's own
// calendar. A native date input shows its day in the browser's language, which
// a page cannot change, so here one only opens the calendar.
export function DayInput({ id, value, defaultValue = '', onChange, name, max, required, disabled, compact }: DayInputProps) {
  const { placeholder, formatDigits, parseDay } = useDates()
  const [day, setDay] = useState(value ?? defaultValue)
  // What has been typed and not yet settled into a day, or null to show the day itself.
  const [typed, setTyped] = useState<string | null>(null)
  const [given, setGiven] = useState(value)
  const [editing, setEditing] = useState(false)
  const box = useRef<HTMLInputElement>(null)
  const calendar = useRef<HTMLInputElement>(null)

  // Follow a day the parent changed itself. While someone types, a change to the day just read from the typing is their own.
  if (value !== given) {
    setGiven(value)
    if (value !== undefined && (value !== day || !editing)) {
      setDay(value)
      setTyped(null)
    }
  }

  const problem = typed && !day ? `Not a day. Type it as ${placeholder}.` : max && day > max ? `Choose ${formatDigits(max)} or earlier.` : ''
  useEffect(() => box.current?.setCustomValidity(problem), [problem])

  function take(next: string) {
    if (next === day) return
    setDay(next)
    onChange?.(next)
  }

  function leave() {
    // By the time a press ends, focus may be back in the field.
    afterPress(() => document.activeElement !== box.current && setEditing(false))
    // Text that is not a day stays to be corrected. An emptied box shows the parent's day again if the parent kept it.
    if (typed === null || (typed.trim() && !day)) return
    setTyped(null)
    if (value !== undefined) setDay(value)
  }

  const shownProblem = editing ? '' : problem
  return (
    <span className={compact ? 'inline-block' : 'block'}>
      <span className="relative flex">
        <input
          ref={box}
          id={id}
          type="text"
          autoComplete="off"
          placeholder={placeholder}
          value={typed ?? formatDigits(day)}
          required={required}
          disabled={disabled}
          aria-invalid={shownProblem ? true : undefined}
          aria-describedby={shownProblem ? `${id}-problem` : undefined}
          onFocus={() => setEditing(true)}
          onBlur={leave}
          onChange={(e) => {
            setTyped(e.target.value)
            take(parseDay(e.target.value) ?? '')
          }}
          className={`field ${compact ? 'w-36 py-1 pr-9 text-[13px]' : 'pr-12'}`}
        />
        <input
          ref={calendar}
          type="date"
          tabIndex={-1}
          aria-hidden
          value={day}
          max={max}
          disabled={disabled}
          onChange={(e) => {
            setTyped(null)
            take(e.target.value)
          }}
          className="pointer-events-none absolute inset-0 opacity-0"
        />
        <button
          type="button"
          aria-label="Open the calendar"
          disabled={disabled}
          onClick={() => calendar.current?.showPicker()}
          className={`absolute inset-y-0 right-0 flex cursor-pointer items-center justify-center disabled:cursor-not-allowed disabled:opacity-50 ${compact ? 'w-9' : 'w-12'}`}
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" className="size-5" aria-hidden>
            <path d="M3 5h14v12H3zM3 9h14M7 2.5V6M13 2.5V6" />
          </svg>
        </button>
      </span>
      {/* Text that is not a day is sent as it is, so a form that checks its own fields refuses it instead of saving no day. */}
      {name && <input type="hidden" name={name} value={day || (typed ?? '').trim()} disabled={disabled} />}
      <span id={`${id}-problem`} aria-live="polite" className="mt-1 block text-[13px] font-semibold text-oppose empty:mt-0">
        {shownProblem}
      </span>
    </span>
  )
}
