import { Link } from '@tanstack/react-router'
import { Fragment, useId, useState, type ReactNode } from 'react'
import type { FramedQuestion } from '../../shared/framing.ts'
import { isWebAddress, type Act, type Decider, type Position, type Source, type Weight } from '../../shared/schema.ts'
import { ArchiveControls } from './ArchiveControls.tsx'
import { ReviewedBy } from './ReviewedBy.tsx'
import { PositionChip, Token } from './bits.tsx'
import { useIsEditor, useSession } from '../lib/auth.ts'
import { leadReport, type Sender } from '../lib/build-tracker.ts'
import { foundByLine } from '../lib/reviewers.ts'
import { today, useDates, useTracker, type RecordEntry } from '../lib/tracker.tsx'
import { DATE_NOT_FOUND, KIND_LABEL, beforeTitle, publicationOf, publishedLine, sourceLabel, stanceLabel, standingLabel, timeAgo } from '../lib/position.ts'

type NewsVariant = 'record' | 'feed' | 'waiting'

// The reading whose reviewers are listed.
type ReviewedReading = { actId: string; questionId: string }

export const NOT_COUNTED = `${DATE_NOT_FOUND} · not counted until dated`

// What the act shows on one question. `checked` is false where an unchecked one has to say so on its own line.
export type NewsReading = {
  key: string
  alignment: Position
  weight: Weight | null
  question: FramedQuestion
  via?: FramedQuestion
  checked?: boolean
  reviewedBy?: ReviewedReading
}

// One piece of news about a person: what they said or did, when, and what it shows.
// `record` is a card of its own on a page about that person, so it leaves out their name.
// `feed` and `waiting` are rows inside a story, and what a waiting one shows is a claim.
export function NewsItem({
  variant,
  id,
  decider,
  act,
  words,
  passage = null,
  tags,
  checked = true,
  position,
  readings = [],
  reports = [],
  reviewedBy,
  editorControls,
  children,
}: {
  variant: NewsVariant
  id?: string
  // Needed for `readings`, which link to the person's page on each question.
  decider?: Pick<Decider, 'slug' | 'name'>
  act: Pick<Act, 'kind' | 'occurred_on'>
  words: string
  passage?: string | null
  tags?: ReactNode
  checked?: boolean
  position?: ReactNode
  readings?: NewsReading[]
  reports?: RecordEntry['reports']
  reviewedBy?: ReviewedReading
  editorControls?: ReactNode
  children?: ReactNode
}) {
  const editor = useIsEditor()
  const member = useSession().id !== undefined && !editor
  const { tracker } = useTracker()
  const onRecord = variant === 'record'
  const showsSomething = !!position || readings.length > 0
  const undated = variant === 'waiting' ? null : onRecord && showsSomething ? NOT_COUNTED : DATE_NOT_FOUND
  const [editing, setEditing] = useState(false)
  const panelId = useId()
  // A source with a headline leads the card. Without one the act does.
  const lead = onRecord ? leadReport(act.kind, reports, words) : undefined
  const chips = position ?? <ReadingChips readings={readings} />
  const actLine = (
    <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
      <ActDateAndKind act={act} undated={undated} />
      {tags}
    </div>
  )
  const hasEditorPanel = editor && (reports.length > 0 || !!editorControls)
  return (
    <li id={id} className={onRecord ? `scroll-mt-20 rounded-2xl border-2 bg-surface px-4 py-3.5 sm:px-5 ${checked ? 'border-ink' : 'border-line'}` : 'py-4'}>
      <div className="flow-root">
        {/* An act's own label can be long, so a chip wraps here where it does not elsewhere. */}
        <div className="float-right mb-1 ml-3 flex max-w-1/2 flex-wrap justify-end gap-1 **:whitespace-normal">{chips}</div>
        {lead ? (
          <SourceHead source={lead.source} sender={tracker.senderOf(lead.report.id)} />
        ) : onRecord ? (
          actLine
        ) : (
          decider && (
            <Link to="/p/$slug" params={{ slug: decider.slug }} className="font-display text-xl leading-tight font-extrabold hover:underline">
              {decider.name}
            </Link>
          )
        )}
      </div>
      <div className="mt-2.5 mb-2">
        <ActWords kind={act.kind} words={words} passage={passage ?? lead?.report.passage} />
      </div>
      {(lead || !onRecord) && actLine}
      {decider && readings.length > 0 && (
        <ul className="mt-1.5 space-y-1.5 text-sm">
          {readings.map(({ key, ...reading }) => (
            <ReadingLine key={key} decider={decider} claimed={variant === 'waiting'} {...reading} />
          ))}
        </ul>
      )}
      {member && lead && <ArchiveControls source={lead.source} />}
      <SourceList reports={reports.filter((r) => r !== lead)} also={!!lead} />
      {(reviewedBy || hasEditorPanel) && (
        <div className="mt-3 flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-line pt-2.5">
          {reviewedBy && <ReviewedBy {...reviewedBy} className="min-w-0 flex-1 py-0.5 open:basis-full" />}
          {hasEditorPanel && (
            <button type="button" className="editor-tag ml-auto cursor-pointer" aria-expanded={editing} aria-controls={panelId} onClick={() => setEditing(!editing)}>
              Editors<span className="sr-only">: archive or correct this entry</span>
              <span aria-hidden="true">{editing ? '▴' : '▾'}</span>
            </button>
          )}
        </div>
      )}
      {hasEditorPanel && (
        <EditorPanel id={panelId} open={editing} reports={reports}>
          {editorControls}
        </EditorPanel>
      )}
      {children}
    </li>
  )
}

// Where the readings put the person, at a glance. Each one's own line says it in words, so these are hidden from a screen reader.
function ReadingChips({ readings }: { readings: NewsReading[] }) {
  // Opposite alignments share a label where one question asks about support and the other about opposing.
  const chips = new Map(readings.map((r) => [`${standingLabel(r.alignment, r.question)} ${r.alignment}`, { label: standingLabel(r.alignment, r.question), alignment: r.alignment }]))
  return [...chips].map(([key, { label, alignment }]) => (
    <span key={key} aria-hidden="true">
      <PositionChip standing={alignment}>{label}</PositionChip>
    </span>
  ))
}

function ReadingLine({ decider, alignment, question, via, weight, claimed, checked = true, reviewedBy }: Omit<NewsReading, 'key'> & { decider: Pick<Decider, 'slug'>; claimed: boolean }) {
  return (
    <li className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      {claimed && <span className="text-muted">Claimed:</span>}
      <span className="flex items-center gap-x-1.5 font-semibold">
        {!claimed && <Token standing={alignment} className="size-3" />}
        {standingLabel(alignment, question)}
      </span>
      {beforeTitle(alignment, question) && <span className="text-muted">{beforeTitle(alignment, question)}</span>}
      <Link to="/q/$slug/$decider" params={{ slug: question.slug, decider: decider.slug }} className="link">
        {question.title}
      </Link>
      {via && <span className="text-muted">through {via.short_title}</span>}
      <WeightTag weight={weight} />
      {!checked && <UncheckedTag />}
      {reviewedBy && <ReviewedBy {...reviewedBy} className="ml-1 open:basis-full" />}
    </li>
  )
}

// What an editor can do to an entry. It stays mounted while closed, so closing it keeps what was typed.
function EditorPanel({ id, open, reports, children }: { id: string; open: boolean; reports: RecordEntry['reports']; children?: ReactNode }) {
  return (
    <div id={id} hidden={!open} className="mt-2.5 space-y-3 rounded-xl border-2 border-ink bg-editor/40 px-3.5 py-3">
      {reports.length > 0 && (
        <ul className="space-y-2.5">
          {reports.map(({ report, source }) => (
            <li key={report.id}>
              <p className="text-sm font-semibold">{sourceLabel(source)}</p>
              <ArchiveControls source={source} />
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  )
}

export function RecordItem({ entry, question, editorControls, children }: { entry: RecordEntry; question: FramedQuestion; editorControls?: ReactNode; children?: ReactNode }) {
  const { formatDate } = useDates()
  const { act, reading, via, reports, lapse, checked } = entry
  return (
    <NewsItem
      variant="record"
      id={`act-${act.id}`}
      act={act}
      words={act.body}
      checked={checked}
      tags={
        <>
          {via && via.id !== question.id && <Note>{via.short_title}</Note>}
          <WeightTag weight={reading.weight} />
          {!checked && <UncheckedTag />}
          {lapse === 'withdrawn' && act.withdrawn_on && <Note>Withdrawn {formatDate(act.withdrawn_on)}</Note>}
          {lapse === 'closed' && via && <Note>{via.short_title} has closed</Note>}
        </>
      }
      position={<PositionChip standing={reading.alignment}>{stanceLabel(reading.alignment, question)}</PositionChip>}
      reports={reports}
      reviewedBy={{ actId: act.id, questionId: reading.question_id }}
      editorControls={editorControls}
    >
      {children}
    </NewsItem>
  )
}

export function Note({ children }: { children: ReactNode }) {
  return <span className="rounded bg-paper px-1.5 py-0.5">{children}</span>
}

// Says which date this is, since a source's publish date is often beside it. `undated` stands where the date would, and null leaves it out.
export function ActDateAndKind({ act, undated }: { act: Pick<Act, 'kind' | 'occurred_on'>; undated: string | null }) {
  const { formatDate } = useDates()
  return (
    <span>
      {KIND_LABEL[act.kind]}
      {act.occurred_on ? ' on ' : undated && ' · '}
      <span className="font-semibold text-ink">{act.occurred_on ? <time dateTime={act.occurred_on}>{formatDate(act.occurred_on)}</time> : undated}</span>
    </span>
  )
}

// The source's publish date, the first date on a story, and how long ago that was.
export function Published({ source, className = '' }: { source: Pick<Source, 'published_on' | 'published_on_from'>; className?: string }) {
  const { formatDate } = useDates()
  const age = timeAgo(source.published_on, today())
  return (
    <span className={className} data-testid="published">
      <span className="font-bold text-ink">{publishedLine(source, formatDate)}</span>
      {age && (
        <>
          {' · '}
          <span className="rounded-full bg-mixed/40 px-1.5 font-bold text-ink">{age}</span>
        </>
      )}
    </span>
  )
}

function SourceLink({ source, className }: { source: Source; className: string }) {
  return source.url ? (
    <a href={source.url} target="_blank" rel="noreferrer" className={`font-serif underline decoration-2 underline-offset-4 hover:text-accent ${className}`}>
      {sourceLabel(source)}
      {'\u00a0'}↗
    </a>
  ) : (
    <span className={`font-serif ${className}`}>{sourceLabel(source)}</span>
  )
}

// A source as the top of a card: its headline, then when and where it was published and who found it. `children` add to that line.
export function SourceHead({ source, sender, saysUndated, children }: { source: Source; sender?: Sender; saysUndated?: boolean; children?: ReactNode }) {
  return (
    <>
      <p className="text-xl leading-snug font-bold sm:text-[22px]">
        <SourceLink source={source} className="" />
      </p>
      <p className="mt-1 text-[13px] text-muted">
        <SourceFacts source={source} sender={sender} saysUndated={saysUndated} />
        {children}
        <ArchivedCopy source={source} />
      </p>
    </>
  )
}

// `saysUndated` also says so where there is no publish date.
function SourceFacts({ source, sender, saysUndated = false }: { source: Source; sender?: Sender; saysUndated?: boolean }) {
  const { people } = useTracker()
  const publication = publicationOf(source)
  const facts = [
    (source.published_on || saysUndated) && <Published source={source} />,
    publication && <strong>{publication}</strong>,
    sender && foundByLine(sender, people),
  ].filter(Boolean)
  return facts.map((fact, i) => (
    <Fragment key={i}>
      {i > 0 && ' · '}
      {fact}
    </Fragment>
  ))
}

// The sources under an act. `also` is for those after the one that leads the card.
function SourceList({ reports, also }: { reports: RecordEntry['reports']; also: boolean }) {
  const { id, role } = useSession()
  const { tracker } = useTracker()
  if (reports.length === 0) return null
  return (
    <div className="mt-2.5 text-[13px] text-muted">
      {also && <p className="font-semibold">Also reported in</p>}
      <ul className="space-y-1">
        {reports.map(({ report, source }) => (
          <li key={report.id}>
            <SourceLink source={source} className="text-base font-semibold text-ink" />
            <br />
            <SourceFacts source={source} sender={tracker.senderOf(report.id)} />
            <ArchivedCopy source={source} />
            {/* An editor's are with the entry's other editor controls. */}
            {id !== undefined && role !== 'editor' && <ArchiveControls source={source} />}
          </li>
        ))}
      </ul>
    </div>
  )
}

export const SMALL_TAG = 'rounded-full bg-line/40 px-2 py-0.5 font-mono text-[11px] font-semibold text-ink uppercase'

export function UncheckedTag() {
  return <span className={SMALL_TAG}>Not checked by an editor</span>
}

// Marks a reading that is less than the person saying where they stand: a signal, or someone else's account of them.
export function WeightTag({ weight }: { weight: Weight | null }) {
  if (weight !== 'passing' && weight !== 'presumed') return null
  return (
    <span
      className={SMALL_TAG}
      title={
        weight === 'passing'
          ? 'A remark in passing, or about something next to the question. It tells you something here without putting them on the record.'
          : 'Someone else’s account of where they stand. We have no words or act of their own for this yet.'
      }
    >
      {weight === 'passing' ? 'Signal' : 'Presumed, no quote of their own yet'}
    </span>
  )
}

// The words of an act inside the passage of the source they sit in, or null
// if the passage does not hold them.
export function splitPassage(passage: string | null, words: string): { before: string; mark: string; after: string } | null {
  const at = passage ? passage.indexOf(words) : -1
  return at === -1 ? null : { before: passage!.slice(0, at), mark: words, after: passage!.slice(at + words.length) }
}

export function Marked({ before, mark, after }: { before: string; mark: string; after: string }) {
  return (
    <>
      {before}
      <mark className="bg-mixed box-decoration-clone px-[3px] font-semibold text-ink">{mark}</mark>
      {after}
    </>
  )
}

// With a passage, the words are shown marked in it. Without one, a statement is a quotation.
export function ActWords({ kind, words, passage = null }: { kind: Act['kind']; words: string; passage?: string | null }) {
  const split = splitPassage(passage, words)
  const inPassage = split && (split.before.trim() || split.after.trim())
  if (!inPassage && kind !== 'says') return <p className="text-lg leading-normal font-medium">{words}</p>
  return <blockquote className="border-l-[3px] border-ink pl-3.5 font-serif text-lg leading-normal sm:text-xl sm:leading-normal">{inPassage ? <Marked {...split} /> : `“${words}”`}</blockquote>
}

export function ArchivedCopy({ source }: { source: Pick<Source, 'archive_url'> }) {
  // Editors write this through the sync socket, which checks nothing about it.
  if (!isWebAddress(source.archive_url)) return null
  return (
    <>
      {' '}
      <a href={source.archive_url} target="_blank" rel="noreferrer" className="text-[13px] text-muted underline decoration-dotted underline-offset-2 hover:text-ink">
        archived
      </a>
    </>
  )
}
