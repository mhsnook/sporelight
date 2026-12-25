import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { SOURCE_KINDS, isUnreadLead, type Proposal, type ProposalNote, type PublishedOnFrom, type Source } from '../../../shared/schema.ts'
import { hostOf, publishedLine, sourceLabel, timeAgo } from '../../lib/position.ts'
import { today, useDates, useTracker } from '../../lib/tracker.tsx'
import { ArchivedCopy } from '../RecordItem.tsx'

const ORIGIN_LINE: Record<Proposal['origin'], string> = {
  reader: 'Sent in by a reader',
  news_search: 'Found by the news search',
  partner: 'Sent in by a partner',
  model: 'Read by a model',
}

const DATE_FROM: Record<PublishedOnFrom, string> = {
  page: 'from the page',
  search: 'from the search results, which may be when the page last changed',
  editor: 'set by an editor',
}

const SOURCE_KIND_LABEL: Record<(typeof SOURCE_KINDS)[number], string> = {
  article: 'Article',
  press_release: 'Press release',
  official_record: 'Official record',
  transcript: 'Transcript',
  social_post: 'Post',
}

// How the card on top of the stack is moving: resting, leaving once it is
// sent, leaving after a dismissal, or about to rise from the stack.
export type Leaving = 'publishing' | 'dismissing'
type CardPhase = Leaving | 'in' | 'arriving'

const PHASE: Record<CardPhase, string> = {
  in: 'opacity-100 transition-[transform,opacity] duration-500 ease-[cubic-bezier(.2,.7,.2,1)]',
  publishing: '-translate-y-10 scale-[0.98] opacity-0 transition-[transform,opacity] duration-[450ms] ease-in',
  dismissing: '-translate-x-[90px] -rotate-3 opacity-0 transition-[transform,opacity] duration-[450ms] ease-in',
  arriving: 'translate-x-2.5 translate-y-3.5 opacity-0',
}

const SHEET = 'absolute inset-0 rounded-[22px] border-2 border-ink bg-surface'
export const CARD_TAG = 'tag text-faint'
export const CARD_FOOTER = 'sticky bottom-0 z-[3] flex gap-2.5 rounded-b-[20px] border-t-2 border-ink bg-surface px-5 pt-3.5 pb-[18px]'

// The sheet a card is on, over the edges of the ones waiting behind it. `heavy` marks a bigger decision than a routine review.
export function CardFrame({ source, behind, leaving, heavy = false, children }: { source: Source; behind: number; leaving: Leaving | null; heavy?: boolean; children: ReactNode }) {
  const [arrived, setArrived] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setArrived(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  const phase: CardPhase = leaving ?? (arrived ? 'in' : 'arriving')
  return (
    <div className="relative mr-2.5 mb-3.5">
      {behind > 1 && <div className={`${SHEET} translate-x-2.5 translate-y-3.5`} />}
      {behind > 0 && <div className={`${SHEET} translate-x-[5px] translate-y-[7px]`} />}
      <article
        aria-label={sourceLabel(source)}
        data-phase={phase}
        inert={leaving !== null}
        className={`relative rounded-[22px] border-ink bg-surface motion-reduce:transition-none ${heavy ? 'border-[3px] shadow-hard-lg' : 'border-2'} ${PHASE[phase]}`}
      >
        {children}
      </article>
    </div>
  )
}

// The source a card came from and what was said when it was sent in. `isTop` is false under a banner, which has the card's rounded corners.
export function SourceHeader({
  proposal,
  source,
  notes,
  isTop = true,
  dateControl,
  children,
}: {
  proposal: Proposal
  source: Source
  notes: ProposalNote[]
  isTop?: boolean
  dateControl?: ReactNode
  children?: ReactNode
}) {
  const { formatDate } = useDates()
  const { tracker } = useTracker()
  const isReported = useMemo(() => tracker.reports.some((r) => r.source_id === source.id), [tracker, source.id])
  const age = timeAgo(source.published_on, today())
  return (
    <header className={`flex flex-col gap-2 border-b-2 border-ink bg-paper px-5 pt-4 pb-[18px] ${isTop ? 'rounded-t-[20px]' : ''}`}>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <span className="tag rounded-full border-2 border-ink bg-surface px-2.5 py-[3px]">{isReported ? 'Source on the record' : 'New source'}</span>
        <span className="tag text-muted">{[source.kind ? SOURCE_KIND_LABEL[source.kind] : null, hostOf(source.url)].filter(Boolean).join(' · ')}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <p className="text-[17px] font-extrabold" data-testid="published">
          {publishedLine(source, formatDate)}
        </p>
        {age && <span className="rounded-full border-2 border-ink bg-mixed/40 px-2.5 py-[2px] text-sm font-bold">{age}</span>}
        {source.published_on && source.published_on_from && <span className="text-[13px] text-muted">{DATE_FROM[source.published_on_from]}</span>}
        {dateControl}
      </div>
      <h2 className="text-[21px] leading-[1.2] font-extrabold tracking-[-0.01em]">
        {source.url ? (
          <a href={source.url} target="_blank" rel="noreferrer" className="hover:underline">
            {sourceLabel(source)} ↗
          </a>
        ) : (
          sourceLabel(source)
        )}
      </h2>
      <p className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-sm text-muted">
        {source.url && !isUnreadLead(proposal) && (
          <a href={source.url} target="_blank" rel="noreferrer" className="link font-bold text-ink">
            Read the source <span className="hidden sm:inline">[O]</span>
          </a>
        )}
        <ArchivedCopy source={source} />
        <span>
          {ORIGIN_LINE[proposal.origin]} on {formatDate(proposal.created_at)}
        </span>
      </p>
      {notes
        .filter((n) => n.kind === 'submitter' && !n.proposal_item_id)
        .map((n) => (
          <p key={n.id} className="text-sm whitespace-pre-line">
            {proposal.origin === 'reader' ? 'Reader’s note' : 'Note'}: {n.body}
          </p>
        ))}
      {children}
    </header>
  )
}
