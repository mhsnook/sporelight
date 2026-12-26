import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { FramedQuestion } from '../../shared/framing.ts'
import type { Decider, Position, Proposal, SetPosition } from '../../shared/schema.ts'
import { useSession } from '../lib/auth.ts'
import type { Story, WaitingStory } from '../lib/feed.ts'
import { SPECTRUM, publishedLine, sourceLabel, standingAfterName, standingSentence, titleAfter } from '../lib/position.ts'
import { askedOf, progressOn } from '../lib/member-review.ts'
import { queueCardLink } from '../lib/queue-link.ts'
import { useDates, useTracker } from '../lib/tracker.tsx'
import { Token } from './bits.tsx'
import { ArchivedCopy, NewsItem, Note, SMALL_TAG, SourceHead } from './RecordItem.tsx'

// The review queue takes it from here.
export { Published } from './RecordItem.tsx'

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
        <button type="button" aria-expanded={open} className="w-full cursor-pointer border-t border-line px-4 py-2.5 text-left sm:px-6 text-sm font-bold hover:bg-paper" onClick={() => setOpen(!open)}>
          {open ? 'Show fewer' : `Show ${items.length - FOLDED} more`}
        </button>
      )}
    </>
  )
}

export function StoryCard({ story }: { story: Story }) {
  const { formatDate } = useDates()
  const people = story.items.length
  return (
    <article className="card overflow-hidden" aria-label={sourceLabel(story.source)}>
      <header className="flex items-start justify-between gap-4 border-b-2 border-ink bg-paper/60 px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <SourceHead source={story.source} sender={story.sender} saysUndated>
            {' · '}added {formatDate(story.at)} · {people} {people === 1 ? 'person' : 'people'}
            {story.isDemo && ' · demo data'}
          </SourceHead>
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
  const { formatDate } = useDates()
  return (
    <div className="flex flex-col gap-1.5 rounded-[14px] border-2 border-ink bg-surface px-4 py-3.5 shadow-hard-md">
      <p className="text-[17px] font-extrabold">This report would change the position we recorded for {decider.name}.</p>
      <p className="text-[15px] leading-normal text-muted">
        Their page still shows “{standingSentence(set.alignment, question)}”, set by editors on {formatDate(set.set_at)}, until our editors have a chance to review {yours ? 'your report' : 'it'}.
      </p>
    </div>
  )
}

// Unchecked, so it keeps to its source and claims until a reader opens it, and then asks them to check it.
// `linked` is for the proposal a link asked for: it starts open and is scrolled to.
export function WaitingStoryCard({ story, linked = false }: { story: WaitingStory; linked?: boolean }) {
  const { formatDate } = useDates()
  const [open, setOpen] = useState(linked)
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (linked) card.current?.scrollIntoView({ block: 'start' })
  }, [linked])
  const { id, role } = useSession()
  const { tracker } = useTracker()
  const hasCard = role === 'editor' || (id !== undefined && progressOn(askedOf(tracker, story.proposed, id)).left > 0)
  const title = story.source ? sourceLabel(story.source) : 'a proposal'
  const undated = story.items.filter(({ claims }) => claims[0].claim.occurred_on === null).length
  const countsNow =
    undated === story.items.length
      ? 'It is on the record, marked as not checked, and does not count toward positions until it has a date.'
      : `It counts toward positions now, as the reading of whoever sent it, marked as not checked.${undated > 0 ? ' What has no date does not count until it has one.' : ''}`
  const claims = story.items.flatMap(({ decider, claims }) => claims.map((claim) => ({ decider, claim })))
  return (
    <article ref={card} className="scroll-mt-4 rounded-2xl border-2 border-line bg-surface text-sm" aria-label={`Not checked yet: ${title}`} data-waiting>
      <div className="px-4 py-3.5 sm:px-6">
        <div className="flow-root">
          <div className="float-right mb-1 ml-3 flex flex-col items-center gap-2 sm:flex-row-reverse sm:gap-4">
            {hasCard && (
              <Link {...queueCardLink(tracker, story)} className="btn btn-sm">
                Review<span className="sr-only"> {title}</span>
              </Link>
            )}
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={hasCard ? 'link cursor-pointer font-semibold' : 'btn btn-sm'}>
              {open ? 'Hide' : hasCard ? 'Details' : 'Review'}
            </button>
          </div>
          {story.source ? (
            <SourceHead source={story.source} saysUndated>
              {' · '}
              {FROM[story.proposal.origin]}
              {story.isDemo && ' · demo data'}
            </SourceHead>
          ) : (
            <>
              <p className="text-xl leading-snug font-bold sm:text-[22px]">A source with no link</p>
              <p className="mt-1 text-[13px] text-muted">{FROM[story.proposal.origin]}</p>
            </>
          )}
        </div>
        <p className="mt-2">
          <span className={SMALL_TAG}>Not checked yet</span>
        </p>
        {!open && (
          <ul className="mt-2 space-y-1 text-[13px]">
            {claims.slice(0, CLAIM_LINES).map(({ decider, claim }) => (
              <li key={claim.item.id} className="flex items-baseline gap-x-1.5">
                <Token standing={claim.reading} className="mt-[3px] size-3 self-start" />
                <span className="min-w-0">
                  <span className="font-semibold">{decider.name}</span> {standingAfterName(claim.reading, claim.question)}{' '}
                  <span className="text-muted">
                    {titleAfter(claim.reading, claim.question)} · without this report: {claim.before === claim.reading && 'also '}
                    {standingAfterName(claim.before, claim.question)}
                  </span>
                </span>
              </li>
            ))}
            {claims.length > CLAIM_LINES && <li className="text-muted">+{claims.length - CLAIM_LINES} more</li>}
          </ul>
        )}
      </div>
      {open && (
        <div className="border-t border-line">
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
          <div className="space-y-2 border-t border-line rounded-b-[14px] bg-mint px-4 py-4 sm:px-6">
            <p className="font-bold">Can you review this?</p>
            <p>
              {story.source && `${publishedLine(story.source, formatDate)}. `}
              {ORIGIN[story.proposal.origin]} on {formatDate(story.proposal.created_at)}. No editor has checked it yet. {countsNow} Read the source: are these the words, and do they show what is claimed? If something is wrong or missing, say so in the discussion on that person’s page.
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
