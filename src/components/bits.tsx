import type { ReactNode } from 'react'
import { POSITIONS, type Certainty, type Role, type Seat } from '../../shared/schema.ts'
import { FOOTING_HINT, FOOTING_LABEL, type Footing } from '../../shared/standing.ts'
import { STANDING_BG, STANDING_COLOR, claimLabel, standingLabel, type Labelled, type Standing } from '../lib/position.ts'
import { placementLabel, presumedLabel, type tally } from '../lib/presumed.ts'
import type { Presumption } from '../lib/tracker.tsx'
import { useDates } from '../lib/tracker.tsx'

export function Logo() {
  return (
    <span className="flex gap-1 rounded-full border-2 border-ink bg-surface px-[5px] py-1 shadow-hard-sm" aria-hidden="true">
      <span className="size-3 rounded-full bg-support" />
      <span className="size-3 rounded-full bg-mixed" />
      <span className="size-3 rounded-full bg-oppose" />
    </span>
  )
}

// The fill of a presumed position: its colour in stripes, so it is never mistaken for a stated one.
export const hatched = (standing: Standing) =>
  standing === 'unknown' ? undefined : { background: `repeating-linear-gradient(135deg, ${STANDING_COLOR[standing]} 0 2px, var(--color-surface) 2px 4.5px)` }

// "No record yet" is drawn as an empty ring, `dashed` in a seat chart and its key, and a presumed position as a striped one.
export function Token({ standing, presumed = false, dashed = false, className = 'size-5' }: { standing: Standing; presumed?: boolean; dashed?: boolean; className?: string }) {
  return (
    <span
      className={`inline-block shrink-0 rounded-full border-2 border-ink ${standing === 'unknown' ? `bg-surface ${dashed ? 'border-dashed' : ''}` : presumed ? '' : STANDING_BG[standing]} ${className}`}
      style={presumed ? hatched(standing) : undefined}
    />
  )
}

// The same token inside an SVG seat chart. `stroke` is a fraction of the radius.
// `presumedFill` is the id of the `PresumedPatterns` to fill a presumed one with. `solidFill` is a colour to fill the seat with whatever its standing.
export function SeatToken({ cx, cy, r, standing, presumedFill, solidFill, stroke = 0.12, dashed = true }: { cx: number; cy: number; r: number; standing: Standing; presumedFill?: string; solidFill?: string; stroke?: number; dashed?: boolean }) {
  const hollow = solidFill === undefined && standing === 'unknown'
  const unsaid = hollow || (solidFill === undefined && presumedFill !== undefined)
  return (
    <>
      {!unsaid && <circle cx={cx} cy={cy + r * 0.24} r={r} fill="var(--color-ink)" stroke="var(--color-ink)" strokeWidth={r * stroke} />}
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill={solidFill ?? (hollow ? 'none' : presumedFill ? `url(#${presumedFill}-${standing})` : STANDING_COLOR[standing])}
        stroke="var(--color-ink)"
        strokeWidth={r * stroke}
        strokeDasharray={hollow && dashed ? `${r * 0.32} ${r * 0.22}` : undefined}
      />
    </>
  )
}

// The stripes `SeatToken` fills a presumed seat with, scaled to a seat of radius `r`.
export function PresumedPatterns({ id, r }: { id: string; r: number }) {
  const step = r * 0.6
  return (
    <defs>
      {POSITIONS.map((position) => (
        <pattern key={position} id={`${id}-${position}`} width={step} height={step} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width={step} height={step} fill="var(--color-surface)" />
          <rect width={step * 0.45} height={step} fill={STANDING_COLOR[position]} />
        </pattern>
      ))}
    </defs>
  )
}

export function Star({ className = 'size-5 text-[10px]' }: { className?: string }) {
  return <span className={`grid shrink-0 place-items-center rounded-full border-2 border-ink bg-mixed leading-none ${className}`}>★</span>
}

// A position in words, beside its token.
export function PositionChip({ standing, presumed = false, children }: { standing: Standing; presumed?: boolean; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-ink bg-surface py-0.5 pr-2.5 pl-1 text-xs font-bold text-ink">
      <Token standing={standing} presumed={presumed} className="size-3.5" />
      {children}
    </span>
  )
}

export function StandingPill({ standing, presumed, question }: { standing: Standing; presumed?: Presumption; question: Labelled }) {
  return (
    <PositionChip standing={presumed?.alignment ?? standing} presumed={presumed !== undefined}>
      {presumed ? presumedLabel(presumed.alignment, question) : standingLabel(standing, question)}
    </PositionChip>
  )
}

// A seat chart's key.
export function StandingDot({ standing, presumed }: { standing: Standing; presumed?: boolean }) {
  return <Token standing={standing} presumed={presumed} dashed className="size-3.5" />
}

const FOOTING_STYLE: Record<Footing, string> = {
  unknown: 'border-line text-faint',
  on_record: 'border-ink text-ink',
  fresh: 'border-ink bg-lean-support text-ink',
  established: 'border-line text-muted',
  sparse: 'border-faint text-ink',
  stale: 'border-line text-faint italic',
}

export function FootingTag({ footing }: { footing: Footing }) {
  return (
    <span title={FOOTING_HINT[footing]} className={`rounded-full border-2 px-2 py-px text-[11px] font-semibold whitespace-nowrap ${FOOTING_STYLE[footing]}`}>
      {FOOTING_LABEL[footing]}
    </span>
  )
}

// A bordered bar filled `done` of `total` of the way. `className` sizes it; `fillClassName` colours the fill.
export function ProgressBar({ label, done, total, className, fillClassName = 'bg-support' }: { label: string; done: number; total: number; className: string; fillClassName?: string }) {
  return (
    <div className={`overflow-hidden rounded-full border-2 border-ink bg-surface ${className}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
      <div className={`h-full transition-[width] duration-[400ms] ${fillClassName}`} style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
    </div>
  )
}

export function TallyBar({ counts, question }: { counts: ReturnType<typeof tally>; question: Labelled }) {
  const summary = counts.map((c) => `${placementLabel(c, question)} ${c.count}`).join(' · ')
  return (
    <div>
      <div className="flex h-4 w-full overflow-hidden rounded-full border-2 border-ink bg-surface" aria-hidden="true">
        {counts.map((c) => (
          <div
            key={`${c.standing} ${c.presumed}`}
            className={`border-l-2 border-ink first:border-l-0 ${c.standing === 'unknown' ? 'bg-surface' : c.presumed ? '' : STANDING_BG[c.standing]}`}
            style={{ flex: c.count, ...(c.presumed && hatched(c.standing)) }}
          />
        ))}
      </div>
      <p className="mt-2.5 text-sm font-semibold tabular-nums">{summary}</p>
    </div>
  )
}

export function Syncing() {
  return <p className="animate-pulse py-16 text-center text-muted">Syncing the record…</p>
}

export function NotFound({ what }: { what: string }) {
  return <p className="py-16 text-center text-muted">No {what} here.</p>
}

// Marks a seat or office whose holder on the day viewed is not settled.
export function CertaintyTag({ certainty }: { certainty: Certainty }) {
  if (certainty === 'certain') return null
  return (
    <span
      className="rounded border-2 border-line px-1.5 py-px text-[11px] font-semibold whitespace-nowrap text-muted"
      title={certainty === 'likely' ? 'Expected, not yet settled.' : 'One of those who may yet hold it.'}
    >
      {certainty === 'likely' ? 'Likely' : 'Possible'}
    </span>
  )
}

// A seat and someone's claim on it on a day, leaving out the plain "holds the seat".
export function SeatLine({ role, seat, day }: { role: Role; seat: Seat; day: string }) {
  const { formatDate } = useDates()
  const claim = claimLabel(role, day, formatDate)
  return (
    <>
      {seat.label}
      {seat.chamber && `, ${seat.chamber}`}
      {role.affiliation && ` · ${role.affiliation}`}
      {seat.next_election_on && ` · next election ${formatDate(seat.next_election_on)}`}
      {claim !== 'holds the seat' && ` · ${claim}`}
    </>
  )
}

export function SearchIcon({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden className={className}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </svg>
  )
}

export function FilterIcon({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d="M3 5h18l-7 8.5V20l-4-2v-4.5Z" />
    </svg>
  )
}

// Marks a box as a list to choose from.
export function DownIcon({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}

export function UpDownIcon({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d="m7 9 5-5 5 5M7 15l5 5 5-5" />
    </svg>
  )
}
