import { Link, useNavigate } from '@tanstack/react-router'
import { useId, useMemo, useRef, useState, type MouseEvent } from 'react'
import { POSITIONS } from '../../shared/schema.ts'
import { hemicycleLayout } from '../lib/hemicycle.ts'
import { PLACE_LABEL, reasonLabel, reasonText, tallyText, type LandscapeMember } from '../lib/landscape.ts'
import { SPECTRUM, STANDING_COLOR, type Standing } from '../lib/position.ts'
import { useDates } from '../lib/tracker.tsx'
import { FootingTag, SeatToken, StandingDot } from './bits.tsx'

const UNIT = 100
// A key person in a crowded chart is drawn up to this much larger, and never past this radius, so a small chart keeps its size.
const KEY = { scale: 1.9, radius: 4.5 }
// How far the ring round a key person's dot reaches past it.
const ringOf = (radius: number) => Math.min(radius, 5)
// How near a finger has to land to a key person's dot, in screen pixels.
const TOUCH_REACH = 18

// Every member of a body in one seat chart, placed by `tallyOf`. Nothing here
// is a vote, so unlike `Hemicycle` it has no threshold line and seats that do
// not vote are drawn too.
export function LandscapeChart({ title, members }: { title: string; members: LandscapeMember[] }) {
  const navigate = useNavigate()
  const { formatDate } = useDates()
  const softId = useId()
  const lastPointer = useRef('mouse')
  const [hovered, setHovered] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  const layout = useMemo(() => hemicycleLayout(members.length), [members.length])
  if (members.length === 0) return null

  const r = layout.dotRadius * UNIT
  const keyRadius = Math.max(r, Math.min(r * KEY.scale, KEY.radius))
  const ring = ringOf(keyRadius)
  const edge = UNIT + keyRadius + ring + 1
  const view = { x: -edge, y: -edge, w: edge * 2, h: edge + keyRadius + ring + 1 }
  const dots = members.map((member, i) => ({ member, id: member.row.incumbent.decider.id, x: layout.dots[i].x * UNIT, y: layout.dots[i].y * UNIT, isKey: member.reasons.length > 0 }))
  // Drawn last, so nobody covers a ring.
  const keyDots = dots.filter((d) => d.isKey)
  const shown = dots.find((d) => d.id === (hovered ?? focused ?? pinned))
  const place = (x: number, y: number) => ({ left: (x - view.x) / view.w, top: (y - view.y) / view.h })
  const tip = shown && place(shown.x, shown.y - (shown.isKey ? keyRadius + ring : r))

  function memberAt(e: MouseEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const scale = view.w / box.width
    const at = { x: (e.clientX - box.left) * scale + view.x, y: (e.clientY - box.top) * scale + view.y }
    const nearest = (among: typeof dots, reach: number) =>
      among.map((d) => ({ d, away: Math.hypot(d.x - at.x, d.y - at.y) })).filter((c) => c.away < reach).sort((a, b) => a.away - b.away)[0]?.d
    const keyReach = lastPointer.current === 'touch' ? Math.max(keyRadius + ring, Math.min(TOUCH_REACH * scale, layout.pitch * UNIT * 2)) : keyRadius + ring
    return nearest(keyDots, keyReach) ?? nearest(dots, layout.pitch * UNIT)
  }

  function onClick(e: MouseEvent<SVGSVGElement>) {
    const hit = memberAt(e)
    // A finger can't hover, so the first tap shows who it is and the second opens their page.
    if (!hit || (lastPointer.current === 'touch' && pinned !== hit.id)) return setPinned(hit?.id ?? null)
    navigate({ to: '/p/$slug', params: { slug: hit.member.row.incumbent.decider.slug } })
  }

  const dismiss = () => [setHovered, setFocused, setPinned].forEach((set) => set(null))
  const known = members.filter((m) => m.tally.known > 0).length
  const counts = SPECTRUM.map((s) => `${PLACE_LABEL[s]}: ${members.filter((m) => m.tally.place === s).length}`).join(', ')

  return (
    <div className="relative mx-auto" style={{ maxWidth: Math.min(720, (2.2 * 18) / layout.dotRadius) }} onKeyDown={(e) => e.key === 'Escape' && dismiss()}>
      <svg
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        role="img"
        aria-label={`${title}. ${counts}.`}
        className={`block w-full touch-manipulation overflow-visible ${hovered ? 'cursor-pointer' : ''}`}
        onPointerDown={(e) => (lastPointer.current = e.pointerType)}
        onPointerMove={(e) => e.pointerType !== 'touch' && setHovered(memberAt(e)?.id ?? null)}
        onPointerLeave={() => setHovered(null)}
        onClick={onClick}
      >
        <SoftFills id={softId} />
        {[...dots.filter((d) => !d.isKey), ...keyDots].map((d) => (
          <MemberDot key={d.id} x={d.x} y={d.y} r={d.isKey ? keyRadius * 0.9 : r * 0.9} place={d.member.tally.place} soft={d.member.isThin ? softId : undefined} isKey={d.isKey} isShown={d === shown} />
        ))}
      </svg>
      <p className="pointer-events-none absolute inset-x-0 bottom-[6%] text-center leading-none">
        <span className="block font-display text-2xl font-black sm:text-4xl">{known}</span>
        <span className="text-[11px] text-muted sm:text-xs">of {members.length} on record</span>
      </p>

      {/* The pointer is handled by the chart. These are for the keyboard and for screen readers. */}
      {keyDots.map(({ id, member, x, y }) => {
        const at = place(x, y)
        const { decider } = member.row.incumbent
        return (
          <Link
            key={id}
            to="/p/$slug"
            params={{ slug: decider.slug }}
            aria-label={`${decider.name}. ${PLACE_LABEL[member.tally.place]}. ${member.reasons.map((reason) => `${reasonLabel(reason)}: ${reasonText(reason, formatDate)}`).join(' ')}`}
            className="pointer-events-none absolute aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ left: `${at.left * 100}%`, top: `${at.top * 100}%`, width: `${((keyRadius + ring) * 200) / view.w}%` }}
            onFocus={() => setFocused(id)}
            onBlur={() => setFocused(null)}
          />
        )
      })}

      {shown && tip && (
        <div
          aria-hidden="true"
          data-testid="landscape-detail"
          className="pointer-events-none absolute z-10 w-max max-w-64 rounded-xl border-2 border-ink bg-surface px-3 py-2 text-xs shadow-hard-sm sm:max-w-72"
          // The box slides by the same fraction it is anchored at, so it never leaves the chart.
          style={{ left: `${tip.left * 100}%`, top: `${tip.top * 100}%`, transform: `translate(${-tip.left * 100}%, calc(-100% - 6px))` }}
        >
          <MemberDetail member={shown.member} />
          {!hovered && !focused && <p className="mt-1.5 text-muted">Tap again to open their page</p>}
        </div>
      )}
    </div>
  )
}

function MemberDetail({ member }: { member: LandscapeMember }) {
  const { seat, incumbent } = member.row
  return (
    <>
      <p className="text-sm font-semibold">{incumbent.decider.name}</p>
      <p className="text-muted">
        {seat.label}
        {incumbent.role.affiliation && ` · ${incumbent.role.affiliation}`}
        {!seat.is_voting && ' · non-voting'}
      </p>
      <div className="text-[13px]">
        <Reasons member={member} />
      </div>
      <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <StandingDot standing={member.tally.place} />
        <span className="font-semibold">{PLACE_LABEL[member.tally.place]}</span>
        {member.tally.known > 0 && <FootingTag footing={member.footing} />}
      </p>
      <p className="mt-1 text-muted">{tallyText(member.tally)}.</p>
    </>
  )
}

export function Reasons({ member }: { member: LandscapeMember }) {
  const { formatDate } = useDates()
  return member.reasons.map((reason) => (
    <p key={reason.kind === 'asked' ? reason.ask.id : reason.kind} className="mt-1.5 leading-snug">
      <span className="mr-0.5 inline-block rounded-full border-2 border-ink bg-mixed px-2 text-[11px] font-bold whitespace-nowrap">{reasonLabel(reason)}</span> {reasonText(reason, formatDate)}
    </p>
  ))
}

// A dot whose colour fades out toward its edge, for a record that rests on little.
function SoftFills({ id }: { id: string }) {
  return (
    <defs>
      {POSITIONS.map((position) => (
        <radialGradient key={position} id={`${id}-${position}`}>
          <stop offset="35%" stopColor={STANDING_COLOR[position]} />
          <stop offset="100%" stopColor={STANDING_COLOR[position]} stopOpacity={0.1} />
        </radialGradient>
      ))}
    </defs>
  )
}

function MemberDot({ x, y, r, place, soft, isKey = false, isShown = false }: { x: number; y: number; r: number; place: Standing; soft?: string; isKey?: boolean; isShown?: boolean }) {
  const ring = ringOf(r)
  return (
    <>
      {isKey && <circle cx={x} cy={y} r={r + ring * 0.9} fill="var(--color-mixed)" stroke="var(--color-ink)" strokeWidth={ring * 0.1} />}
      {isKey && <circle cx={x} cy={y} r={r + ring * 0.35} fill="var(--color-surface)" stroke="var(--color-ink)" strokeWidth={ring * 0.3} />}
      {soft ? (
        <circle cx={x} cy={y} r={r} fill={`url(#${soft}-${place})`} stroke="var(--color-ink)" strokeOpacity={isShown ? 1 : 0.35} strokeWidth={r * (isShown ? 0.3 : 0.1)} />
      ) : (
        <SeatToken cx={x} cy={y} r={r} standing={place} stroke={isShown ? 0.3 : 0.12} dashed={!isShown} />
      )}
    </>
  )
}

// One dot on its own, as the chart draws it, for the key beside it.
export function KeyMark({ place, isThin = false, isKey = false }: { place: Standing; isThin?: boolean; isKey?: boolean }) {
  const id = useId()
  return (
    <svg viewBox="-8 -8 16 16" className="size-5 shrink-0" aria-hidden="true">
      {isThin && <SoftFills id={id} />}
      <MemberDot x={0} y={0} r={isKey ? 4 : 6} place={place} soft={isThin ? id : undefined} isKey={isKey} />
    </svg>
  )
}
