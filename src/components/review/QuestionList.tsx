import { Link, type LinkProps } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { Queue } from '../../lib/queue.ts'
import { narrowToUnlisted, type QuestionTally } from '../../lib/queue-filter.ts'

// Questions to review, each a link to its own cards, then whatever is waiting on none of them.
export function QuestionList({ queue, tallies, label }: { queue: Queue; tallies: QuestionTally[]; label: string }) {
  const { tracker, pending, itemsOf } = queue
  const unlisted = narrowToUnlisted(tracker, pending, itemsOf).length
  return (
    <ul aria-label={label} className="flex flex-col gap-2.5">
      {tallies.map(({ question, waiting, lastDay }) => (
        <Row
          key={question.id}
          to={{ to: '/q/$slug/review', params: { slug: question.slug } }}
          name={question.short_title}
          about={tracker.bodyById.get(question.body_id)?.name}
          waiting={waiting}
          lastDay={lastDay}
        />
      ))}
      {unlisted > 0 && <Row to={{ to: '/news/review/other' }} name="Everything else" about="On an archived question, or on none" waiting={unlisted} />}
    </ul>
  )
}

function Row({ to, name, about, waiting, lastDay = 0 }: { to: LinkProps; name: string; about: ReactNode; waiting: number; lastDay?: number }) {
  return (
    <li>
      <Link {...to} className={`flex items-center justify-between gap-4 rounded-[14px] border-2 bg-surface px-4 py-3.5 hover:shadow-hard-md sm:px-5 ${waiting ? 'border-ink' : 'border-line'}`}>
        <span className="min-w-0">
          <span className="block text-lg leading-tight font-extrabold">{name}</span>
          <span className="mt-0.5 block text-sm text-muted">{about}</span>
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <span className={`block ${waiting ? 'font-extrabold' : 'text-sm text-muted'}`}>{waiting ? `${waiting} waiting` : 'nothing waiting'}</span>
          {lastDay > 0 && <span className="block text-sm text-muted">{lastDay} in the last day</span>}
        </span>
      </Link>
    </li>
  )
}
