import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { useNavigate } from '@tanstack/react-router'
import type { FramedQuestion } from '../../shared/framing.ts'
import { hemicycleLayout, thresholdPath } from '../lib/hemicycle.ts'
import { standingLabel } from '../lib/position.ts'
import { byPlacement, countIn, placementLabel, placementOf, tally } from '../lib/presumed.ts'
import { byParty, partyCounts, type PartyGroup } from '../lib/parties.ts'
import type { HeldSeat } from '../lib/tracker.tsx'
import { FootingTag, PresumedPatterns, SeatToken, StandingDot } from './bits.tsx'

const UNIT = 100
// Room above the outer arc for the threshold line to stand clear of the seats.
const HEADROOM = 7

// Seats take their colour one after another, left to right: this far apart, or closer where there are many.
const SETTLE = { gapMs: 60, spreadMs: 1300 }

export function Hemicycle({
  title,
  rows,
  votingSeats,
  question,
  isLit,
  keyPeople,
  partyOf,
  settles = false,
}: {
  title: string
  rows: HeldSeat[]
  // Every seat that votes, held or not. Only held ones are drawn.
  votingSeats: number
  question: FramedQuestion
  isLit: (row: HeldSeat) => boolean
  // The people whose seats are ringed, by decider id, each with why in a few words.
  keyPeople?: ReadonlyMap<string, string>
  // Given, the seats are coloured and grouped by party in place of standing, with a legend.
  partyOf?: (row: HeldSeat) => PartyGroup
  // Whether the seats take their colours one by one as the chart first shows. Only its value on mounting counts.
  settles?: boolean
}) {
  const navigate = useNavigate()
  const patternId = useId()
  const lastPointer = useRef('mouse')
  const [hovered, setHovered] = useState<string | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  const [settling, setSettling] = useState(settles)

  const seats = useMemo(
    () =>
      rows
        .filter((r) => r.seat.is_voting)
        .sort(
          (a, b) =>
            (partyOf ? byParty(partyOf(a), partyOf(b)) : 0) ||
            byPlacement(placementOf(a.incumbent), placementOf(b.incumbent)) ||
            a.seat.label.localeCompare(b.seat.label, undefined, { numeric: true }),
        ),
    [rows, partyOf],
  )
  const layout = useMemo(() => hemicycleLayout(seats.length), [seats.length])
  const settleMs = Math.min(SETTLE.gapMs * seats.length, SETTLE.spreadMs)
  const settleAfter = (share: number) => (settling ? ({ '--settle-after': `${Math.round(share * settleMs)}ms` } as CSSProperties) : undefined)
  useEffect(() => {
    if (!settling) return
    const settled = setTimeout(() => setSettling(false), settleMs + 1000)
    return () => clearTimeout(settled)
  }, [settling, settleMs])
  if (seats.length === 0) return null

  const nonVoting = rows.length - seats.length
  const unheld = votingSeats - seats.length
  const needed = question.threshold ?? Math.floor(votingSeats / 2) + 1
  // With fewer seats drawn than are needed, any line would show them as enough.
  const canReach = needed <= seats.length
  const counts = tally(seats.map((r) => r.incumbent))
  const alignedSeats = countIn(counts, 'aligned', false)
  const presumedAligned = countIn(counts, 'aligned', true)
  const stripesPresumed = !partyOf && counts.some((c) => c.presumed)
  const parties = partyOf && partyCounts(seats.map(partyOf))
  const r = layout.dotRadius * UNIT
  const edge = UNIT + r
  const view = { x: -edge, y: -edge - HEADROOM, w: edge * 2, h: edge + HEADROOM + r }
  // Where a point in chart units sits inside the SVG's box, as fractions of it.
  const place = (x: number, y: number) => ({ left: (x - view.x) / view.w, top: (y - view.y) / view.h })

  // The line leaves the chart heading outward, then bends straight up to its label.
  const line = thresholdPath(layout, needed).map((p) => ({ x: p.x * UNIT, y: p.y * UNIT }))
  const [lineExit, lineEnd] = line.slice(-2)
  const bend = Math.min(4, (lineEnd.y - view.y) / 2)
  const backOff = bend / Math.hypot(lineEnd.x - lineExit.x, lineEnd.y - lineExit.y)
  const flag = place(canReach ? lineEnd.x : 0, view.y)
  const point = (p: { x: number; y: number }) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`
  const linePath = [
    `M${line.slice(0, -1).map(point).join(' L')}`,
    `L${point({ x: lineEnd.x + (lineExit.x - lineEnd.x) * backOff, y: lineEnd.y + (lineExit.y - lineEnd.y) * backOff })}`,
    `Q${point(lineEnd)} ${point({ x: lineEnd.x, y: lineEnd.y - bend })}`,
    `V${view.y.toFixed(2)}`,
  ].join(' ')

  const ringed = seats.flatMap((row, i) => {
    const why = keyPeople?.get(row.incumbent.decider.id)
    return why === undefined ? [] : [{ row, dot: layout.dots[i], why }]
  })

  const shownIndex = seats.findIndex((s) => s.seat.id === (hovered ?? pinned))
  const shown = seats[shownIndex]
  const tip = shown && place(layout.dots[shownIndex].x * UNIT, layout.dots[shownIndex].y * UNIT - r)

  function seatAt(e: MouseEvent<SVGSVGElement>): HeldSeat | undefined {
    const box = e.currentTarget.getBoundingClientRect()
    const scale = view.w / box.width
    const x = ((e.clientX - box.left) * scale + view.x) / UNIT
    const y = ((e.clientY - box.top) * scale + view.y) / UNIT
    let best: HeldSeat | undefined
    let reach = layout.pitch
    layout.dots.forEach((d, i) => {
      const distance = Math.hypot(d.x - x, d.y - y)
      if (distance < reach) [best, reach] = [seats[i], distance]
    })
    return best
  }

  function onClick(e: MouseEvent<SVGSVGElement>) {
    const hit = seatAt(e)
    // A finger can't hover, so the first tap names the seat and the second opens it.
    if (!hit || (lastPointer.current === 'touch' && pinned !== hit.seat.id)) return setPinned(hit?.seat.id ?? null)
    navigate({ to: '/q/$slug/$decider', params: { slug: question.slug, decider: hit.incumbent.decider.slug } })
  }

  const summary = parties ? `Seats by party. ${parties.map((p) => `${p.group.name}: ${p.count}`).join(', ')}` : counts.map((c) => `${placementLabel(c, question)}: ${c.count}`).join(', ')
  const flagText = `${needed} ${question.threshold ? 'needed' : 'is a majority'}${canReach ? '' : ', more than are held'}`

  const seatsHeld = seats.length === 1 ? 'seat held' : 'seats held'
  const standsFor = question.kind === 'formal_act' ? standingLabel('aligned', question).toLowerCase() : (question[`${question.verb}_label`] ?? question.verb)

  return (
    <figure className="card p-4 sm:p-5">
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-xs text-muted">
          {votingSeats} voting {votingSeats === 1 ? 'seat' : 'seats'}
          {unheld > 0 && ` · ${unheld} vacant or undecided, not drawn`}
          {nonVoting > 0 && ` · ${nonVoting} non-voting not drawn`}
        </p>
      </figcaption>

      <div className="relative mx-auto mt-5" style={{ maxWidth: Math.min(640, (2.2 * 15) / layout.dotRadius) }}>
        {/* Each overlay slides its own anchor by the same fraction it sits at, so it never leaves the chart. */}
        <p
          className="absolute top-0 text-xs font-medium whitespace-nowrap"
          style={{ left: `${flag.left * 100}%`, transform: `translate(${-flag.left * 100}%, -100%)` }}
        >
          <span className="tabular-nums">{needed}</span>
          {flagText.slice(String(needed).length)}
        </p>
        <svg
          viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
          role="img"
          aria-label={`${title}. ${summary}. ${flagText}.`}
          className={`block w-full touch-manipulation overflow-visible ${hovered ? 'cursor-pointer' : ''}`}
          onPointerDown={(e) => (lastPointer.current = e.pointerType)}
          onPointerMove={(e) => e.pointerType !== 'touch' && setHovered(seatAt(e)?.seat.id ?? null)}
          onPointerLeave={() => setHovered(null)}
          onClick={onClick}
        >
          {stripesPresumed && <PresumedPatterns id={patternId} r={r} />}
          {seats.map((row, i) => {
            const { standing, presumed } = placementOf(row.incumbent)
            const active = shown?.seat.id === row.seat.id
            return (
              <g key={row.seat.id} opacity={active || isLit(row) ? 1 : 0.18} className={settling ? 'seat-settles' : undefined} style={settleAfter(i / seats.length)}>
                <SeatToken cx={layout.dots[i].x * UNIT} cy={layout.dots[i].y * UNIT} r={r * 0.9} standing={standing} presumedFill={presumed ? patternId : undefined} solidFill={partyOf?.(row).fill} stroke={active ? 0.3 : 0.12} dashed={!active} />
              </g>
            )
          })}
          {ringed.map(({ row, dot }) => {
            const ring = { cx: dot.x * UNIT, cy: dot.y * UNIT, fill: 'none', opacity: shown?.seat.id === row.seat.id || isLit(row) ? 1 : 0.18, className: settling ? 'ring-settles' : undefined, style: settleAfter(1) }
            return [
              <circle key={`${row.seat.id} gap`} {...ring} r={r * 1.24} stroke="var(--color-surface)" strokeWidth={r * 0.4} />,
              <circle key={`${row.seat.id} ring`} {...ring} r={r * 1.54} stroke="var(--color-ink)" strokeWidth={r * 0.3} data-ring />,
            ]
          })}
          {canReach && <path d={linePath} fill="none" stroke="var(--color-ink)" strokeWidth={0.5} strokeLinejoin="round" strokeLinecap="round" />}
        </svg>
        <p className="pointer-events-none absolute inset-x-0 bottom-0 text-center leading-none">
          <span className="block font-display text-2xl font-black tabular-nums sm:text-4xl">{parties ? seats.length : alignedSeats}</span>
          <span className="text-[11px] text-muted sm:text-xs">{parties ? seatsHeld : standsFor}</span>
          {!parties && presumedAligned > 0 && <span className="block text-[11px] text-muted tabular-nums sm:text-xs">+{presumedAligned} presumed</span>}
        </p>

        {shown && tip && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-10 w-max max-w-56 rounded-xl border-2 border-ink bg-surface px-2.5 py-1.5 text-xs shadow-hard-sm"
            style={{ left: `${tip.left * 100}%`, top: `${tip.top * 100}%`, transform: `translate(${-tip.left * 100}%, calc(-100% - 6px))` }}
          >
            <p className="text-sm font-semibold">{shown.incumbent.decider.name}</p>
            <p className="text-muted">
              {shown.seat.label}
              {shown.incumbent.role.affiliation && ` · ${shown.incumbent.role.affiliation}`}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-1.5">
              <StandingDot {...placementOf(shown.incumbent)} />
              {placementLabel(placementOf(shown.incumbent), question)}
              {shown.incumbent.footing !== 'unknown' && <FootingTag footing={shown.incumbent.footing} />}
            </p>
            {keyPeople?.has(shown.incumbent.decider.id) && <p className="mt-1">Key person: {keyPeople.get(shown.incumbent.decider.id)}</p>}
            {shown.incumbent.presumed && <p className="mt-1 text-muted">From {shown.incumbent.presumed.from.map((f) => `${f.speaker.name}, ${f.group.name}`).join('; ')}</p>}
            {!hovered && <p className="mt-1 text-muted">Tap again to open</p>}
          </div>
        )}
      </div>
      {parties && (
        <ul aria-label={`Parties in ${title}`} className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-sm">
          {parties.map(({ group, count }) => (
            <li key={group.name} className="flex items-center gap-1.5">
              <span className="size-3.5 shrink-0 rounded-full border-2 border-ink" style={{ background: group.fill }} />
              {group.name} <span className="font-semibold tabular-nums">{count}</span>
            </li>
          ))}
        </ul>
      )}
      {ringed.length > 0 && (
        <p className="mt-4 text-center text-xs text-muted">
          {ringed.length === 1 ? 'The ringed seat is a key person: ' : 'The ringed seats are key people: '}
          {ringed.map(({ row, why }) => `${row.incumbent.decider.name} (${why})`).join('; ')}.
        </p>
      )}
      {stripesPresumed && <p className="mt-4 text-center text-xs text-muted">Striped seats are presumed from someone who speaks for the member’s party or bloc. The member has not said so.</p>}
    </figure>
  )
}
