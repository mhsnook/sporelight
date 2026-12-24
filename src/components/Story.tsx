import { today } from '../lib/tracker.tsx'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { FramedQuestion } from '../../shared/framing.ts'
import type { Decider, Position, Proposal, SetPosition, Source } from '../../shared/schema.ts'
import type { Story, WaitingStory } from '../lib/feed.ts'
import { SPECTRUM, STANDING_COLOR, timeAgo, formatDate, hostOf, publishedLine, sourceLabel, standingLabel, standingSentence, titleAfter } from '../lib/position.ts'
import { Token } from './bits.tsx'
import { ArchivedCopy, NewsItem, Note } from './RecordItem.tsx'

// Replies shown before a reader opens the rest of a story.
const FOLDED = 3
const DOTS = 24
// Claims a folded waiting story lists under its source line.
const CLAIM_LINES = 2

// Who put a proposal forward, in the few words the folded line has room for.
const FROM: Record<Proposal['origin'], string> = {
  reader: 'from a reader',
  news_search: 'from the news search',
  partner: 'from a partner',
  model: 'from a model',
}

const ORIGIN: Record<Proposal['origin'], string> = {
  reader: 'Sent in by a reader',
  news_search: 'Found by the news search',
  partner: 'Sent in by a partner',
  model: 'Read from the article by a model',
}

function SourceLink({ source }: { source: Pick<Source, 'title' | 'url'> }) {
  const className = 'block font-serif text-xl leading-snug font-bold sm:text-2xl sm:leading-snug'
  return source.url ? (
    <a href={source.url} target="_blank" rel="noreferrer" className={`${className} underline decoration-2 underline-offset-4 hover:text-accent`}>
      {sourceLabel(source)}{'\u00a0'}↗
    </a>
  ) : (
    <span className={className}>{sourceLabel(source)}</span>
  )
}

// One token per person, from aligned to against, so a story's split reads at a glance.
function Dots({ positions }: { positions: Position[] }) {
  const sorted = [...positions].sort((a, b) => SPECTRUM.indexOf(a) - SPECTRUM.indexOf(b))
  return (
    <span className="flex max-w-48 shrink-0 flex-wrap justify-end gap-1 pt-1" aria-hidden="true">
      {sorted.slice(0, DOTS).map((p, i) => (
        <Token key={i} standing={p} className="size-4" />
      ))}
      {sorted.length > DOTS && <span className="tag self-center text-muted">+{sorted.length - DOTS}</span>}
    </span>
  )
}

function Folded<T>({ items, render }: { items: T[]; render: (item: T) => ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <ol className="divide-y divide-line px-4 sm:px-6">{(open ? items : items.slice(0, FOLDED)).map(render)}</ol>
      {items.length > FOLDED && (
        <button type="button" aria-expanded={open} className="w-full cursor-pointer border-t-2 border-dashed border-line px-4 py-2.5 text-left sm:px-6 text-sm font-bold hover:bg-paper" onClick={() => setOpen(!open)}>
          {open ? 'Show fewer' : `Show ${items.length - FOLDED} more`}
        </button>
      )}
    </>
  )
}

// The source's publish date, the first date on a story, and how long ago that was.
export function Published({ source, className = '' }: { source: Pick<Source, 'published_on' | 'published_on_from'>; className?: string }) {
  const age = timeAgo(source.published_on, today())
  return (
    <span className={className} data-testid="published">
      <span className="font-bold text-ink">{publishedLine(source)}</span>
      {age && (
        <>
          {' · '}
          <span className="rounded-full bg-mixed/40 px-1.5 font-bold text-ink">
            {age}
          </span>
        </>
      )}
    </span>
  )
}

export function StoryCard({ story }: { story: Story }) {
  const people = story.items.length
  return (
    <article className="card overflow-hidden" aria-label={sourceLabel(story.source)}>
      <header className="flex items-start justify-between gap-4 border-b-2 border-ink bg-paper/60 px-4 py-4 sm:px-6">
        <div className="min-w-0 space-y-1.5">
          <SourceLink source={story.source} />
          <p className="text-[13px] text-muted">
            <Published source={story.source} /> · <strong>{hostOf(story.source.url)}</strong> · added {formatDate(story.at)} · {people} {people === 1 ? 'person' : 'people'}
            {story.isDemo && ' · demo data'}
            <ArchivedCopy source={story.source} />
          </p>
        </div>
        {people > 1 && <Dots positions={story.items.map((i) => i.readings[0].reading.alignment)} />}
      </header>
      <Folded
        items={story.items}
        render={(item) => (
          <NewsItem
            key={item.act.id}
            variant="feed"
            decider={item.decider}
            act={item.act}
            words={item.words}
            passage={item.passage}
            tags={
              <>
                {item.act.withdrawn_on && <Note>Withdrawn {formatDate(item.act.withdrawn_on)}</Note>}
                {!item.isNew && <Note>Already on the record</Note>}
              </>
            }
            readings={item.readings.map(({ reading, question, via }) => ({
              key: reading.id,
              alignment: reading.alignment,
              weight: reading.weight,
              question,
              via,
              reviewedBy: { actId: item.act.id, questionId: reading.question_id },
            }))}
          />
        )}
      />
    </article>
  )
}

// Says that a report waiting for review sits across from a position editors
// set. `yours` is for the reader who just sent it.
export function AcrossNotice({ decider, question, set, yours = false }: { decider: Pick<Decider, 'name'>; question: FramedQuestion; set: SetPosition; yours?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-[14px] border-2 border-ink bg-surface px-4 py-3.5 shadow-hard-md">
      <p className="text-[17px] font-extrabold">This report would change the position we recorded for {decider.name}.</p>
      <p className="text-[15px] leading-normal text-muted">
        Their page still shows “{standingSentence(set.alignment, question)}”, set by editors on {formatDate(set.set_at)}, until our editors have a chance to review {yours ? 'your report' : 'it'}.
      </p>
    </div>
  )
}

// Unchecked, so it stays one line until a reader opens it, and then asks them to check it.
// `linked` is for the proposal a link asked for: it starts open and is scrolled to.
export function WaitingStoryCard({ story, linked = false }: { story: WaitingStory; linked?: boolean }) {
  const [open, setOpen] = useState(linked)
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (linked) card.current?.scrollIntoView({ block: 'start' })
  }, [linked])
  const claims = story.items.flatMap(({ decider, claims }) => claims.map((claim) => ({ decider, claim })))
  return (
    <article ref={card} className="scroll-mt-4 rounded-2xl border-2 border-dashed border-ink bg-surface text-sm" aria-label={`Not checked yet: ${story.source ? sourceLabel(story.source) : 'a proposal'}`} data-waiting>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="block w-full cursor-pointer space-y-1 px-4 py-3.5 text-left text-[13px] sm:px-6">
        <span className="flex items-center gap-x-2">
          <span className="tag-pill shrink-0 px-2 py-px text-[11px]">Not checked yet</span>
          <span className="min-w-0 flex-1 truncate text-muted">
            {story.isDemo && 'demo · '}
            {story.source?.url && `${hostOf(story.source.url)} · `}
            {FROM[story.proposal.origin]}
          </span>
          <span className="shrink-0 text-sm font-bold underline decoration-2 underline-offset-[3px]">{open ? 'Hide' : 'Review'}</span>
        </span>
        <span className={`block font-serif text-lg leading-snug font-bold ${open ? '' : 'truncate'}`}>{story.source ? sourceLabel(story.source) : 'A source with no link'}</span>
        {story.source && <Published source={story.source} className="block truncate" />}
        {!open &&
          claims.slice(0, CLAIM_LINES).map(({ decider, claim }) => (
            <span key={claim.item.id} className="flex items-baseline gap-x-1.5">
              <span className="size-2.5 shrink-0 rounded-full border-2 border-dashed" style={{ borderColor: STANDING_COLOR[claim.reading] }} />
              <span className="min-w-0">
                <span className="font-semibold">{decider.name}</span> {standingLabel(claim.reading, claim.question).toLowerCase()}{' '}
                <span className="text-muted">
                  {titleAfter(claim.reading, claim.question)} · without this report: {claim.before === claim.reading && 'also '}
                  {standingLabel(claim.before, claim.question).toLowerCase()}
                </span>
              </span>
            </span>
          ))}
        {!open && claims.length > CLAIM_LINES && <span className="block text-muted">+{claims.length - CLAIM_LINES} more</span>}
      </button>
      {open && (
        <div className="border-t-2 border-dashed border-ink">
          <ol className="divide-y divide-line px-4 sm:px-6">
            {story.items.map(({ key, decider, claims }) => {
              const { claim } = claims[0]
              return (
                <NewsItem
                  key={key}
                  variant="waiting"
                  decider={decider}
                  act={claim}
                  words={claim.quote}
                  passage={claim.passage}
                  readings={claims.map(({ item, claim, question, reading }) => ({ key: item.id, alignment: reading, weight: claim.weight, question }))}
                />
              )
            })}
          </ol>
          {story.items.flatMap(({ key, decider, claims }) =>
            claims.flatMap((c) =>
              c.across
                ? [
                    <div key={`${key}:${c.item.id}`} className="px-4 pb-4 sm:px-6">
                      <AcrossNotice decider={decider} question={c.question} set={c.across} />
                    </div>,
                  ]
                : [],
            ),
          )}
          <div className="space-y-2 border-t-2 border-dashed border-ink rounded-b-[14px] bg-mint px-4 py-4 sm:px-6">
            <p className="font-bold">Can you review this?</p>
            <p>
              {story.source && `${publishedLine(story.source)}. `}
              {ORIGIN[story.proposal.origin]} on {formatDate(story.proposal.created_at)}. No editor has checked it yet. It counts toward positions now, as the reading
              of whoever sent it, marked as not checked. Read the source: are these the words, and do they show what is claimed? If something is wrong or missing, say so in the discussion on that person’s page.
            </p>
            <p className="flex flex-wrap gap-x-4 gap-y-1">
              {story.source?.url && (
                <a href={story.source.url} target="_blank" rel="noreferrer" className="link font-semibold">
                  Read the source ↗
                </a>
              )}
              {story.source && <ArchivedCopy source={story.source} />}
              {story.items.map(({ key, decider, claims }) => (
                <Link key={key} to="/q/$slug/$decider" params={{ slug: claims[0].question.slug, decider: decider.slug }} hash="discussion" className="link">
                  Discuss {decider.name}
                </Link>
              ))}
            </p>
          </div>
        </div>
      )}
    </article>
  )
}
