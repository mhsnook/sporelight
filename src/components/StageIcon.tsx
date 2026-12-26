import type { ReactNode } from 'react'
import type { Stage } from '../lib/start.ts'

const SEATS = [
  [3.6, 17.5, 'var(--color-support)'],
  [6.4, 10.2, 'var(--color-support)'],
  [12, 6.8, 'var(--color-mixed)'],
  [17.6, 10.2, 'var(--color-oppose)'],
  [20.4, 17.5, 'var(--color-oppose)'],
  [9.3, 17.5, 'var(--color-surface)'],
  [14.7, 17.5, 'var(--color-surface)'],
] as const

const DRAWING: Record<Stage, ReactNode> = {
  name: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6" />
    </>
  ),
  question: (
    <g strokeWidth={1.4}>
      {SEATS.map(([cx, cy, fill]) => (
        <circle key={cx} cx={cx} cy={cy} r={2.4} fill={fill} />
      ))}
    </g>
  ),
  roster: (
    <>
      <circle cx="5.5" cy="6" r="2" />
      <circle cx="5.5" cy="12" r="2" />
      <circle cx="5.5" cy="18" r="2" />
      <path d="M11 6h9M11 12h9M11 18h9" />
    </>
  ),
  news: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 8h8M8 12h8M8 16h4" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" />
      <circle cx="17.5" cy="9" r="2.5" />
      <path d="M18 14.5c2 .4 3.2 1.8 3.6 4" />
    </>
  ),
  partners: (
    <>
      <circle cx="5" cy="6" r="2.5" />
      <circle cx="19" cy="6" r="2.5" />
      <circle cx="12" cy="18" r="2.5" />
      <path d="M7.5 6h9M6.3 8.2l4.5 7.6M17.7 8.2l-4.5 7.6" />
    </>
  ),
  reviews: (
    <>
      <path d="M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6z" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>
  ),
}

export function StageIcon({ stage, className }: { stage: Stage; className: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      {DRAWING[stage]}
    </svg>
  )
}
