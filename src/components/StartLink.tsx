import { useEffect, useState } from 'react'
import { Link, useLocation } from '@tanstack/react-router'
import type { NewsReader } from '../../shared/news-run.ts'
import { useSyncGeneration } from '../lib/db.ts'
import { STAGES, type News, type Start } from '../lib/start.ts'
import { useProposals, useStart, useStartLinkHidden } from '../lib/start-rows.ts'
import { today, useTracker } from '../lib/tracker.tsx'
import { useEditorJson } from './NewsSearch.tsx'

type LinkProps = { className: string; onNavigate?: () => void }

const anyToDo = (start: Start | undefined) => start !== undefined && STAGES.some((s) => start.states[s] === 'to_do')

// The header's link to /start, for an editor of a site with a stage still to do. It is on every page, so it asks
// first of the rows every page has, then loads the proposals, and then asks the Worker, stopping at a stage to do.
export function StartLink(props: LinkProps) {
  const generation = useSyncGeneration()
  const hidden = useStartLinkHidden()
  const { tracker } = useTracker()
  const start = useStart({})
  // On another day viewed with `as`, the roster and the open questions are not today's.
  if (hidden || !start || tracker.asOf !== today()) return null
  if (anyToDo(start)) return <ToStart {...props} />
  return start.states.reviews === undefined ? <WhileReviewsToDo key={generation} {...props} /> : <WhileNewsToDo {...props} />
}

function WhileReviewsToDo(props: LinkProps) {
  const proposals = useProposals()
  const start = useStart({ proposals })
  if (!proposals) return null
  return anyToDo(start) ? <ToStart {...props} /> : <WhileNewsToDo {...props} />
}

function WhileNewsToDo(props: LinkProps) {
  const pathname = useLocation({ select: (l) => l.pathname })
  const [news, setNews] = useState<News>()
  const { data } = useEditorJson<NewsReader>(news?.searched ? null : '/api/editor/news-reader', 0, () => false, pathname)
  useEffect(() => {
    if (data) setNews({ searched: data.has_searched, searching: false })
  }, [data])
  return anyToDo(useStart({ news })) ? <ToStart {...props} /> : null
}

function ToStart({ className, onNavigate }: LinkProps) {
  return (
    <Link to="/start" className={`${className} nav-editor bg-editor lg:border-2 lg:border-ink`} onClick={onNavigate}>
      Getting started
    </Link>
  )
}
