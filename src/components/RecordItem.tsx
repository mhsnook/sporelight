import { Link } from '@tanstack/react-router'
import { useId, useState, type ReactNode } from 'react'
import type { FramedQuestion } from '../../shared/framing.ts'
import { isWebAddress, type Act, type Decider, type Position, type Source, type Weight } from '../../shared/schema.ts'
import { ArchiveControls } from './ArchiveControls.tsx'
import { ReviewedBy } from './ReviewedBy.tsx'
import { PositionChip } from './bits.tsx'
import { useIsEditor, useSession } from '../lib/auth.ts'
import type { RecordEntry } from '../lib/tracker.tsx'
import { KIND_LABEL, actDate, beforeTitle, formatDate, publishedLine, sourceLabel, stanceLabel, standingLabel } from '../lib/position.ts'

type NewsVariant = 'record' | 'feed' | 'waiting'

// The reading whose reviewers are listed.
type ReviewedReading = { actId: string; questionId: string }

export const NOT_COUNTED = `${actDate(null)} · not counted until dated`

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
  const onRecord = variant === 'record'
  const showsSomething = !!position || readings.length > 0
  const undated = variant === 'waiting' ? null : onRecord && showsSomething ? NOT_COUNTED : actDate(null)
  const [editing, setEditing] = useState(false)
  const panelId = useId()
  const hasEditorPanel = editor && (reports.length > 0 || !!editorControls)
  return (
    <li id={id} className={onRecord ? `scroll-mt-20 rounded-2xl border-2 border-ink bg-surface px-4 py-3.5 sm:px-5 ${checked ? '' : 'border-dashed'}` : 'py-4'}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {!onRecord && decider && (
            <Link to="/p/$slug" params={{ slug: decider.slug }} className="font-display text-xl leading-tight font-extrabold hover:underline">
              {decider.name}
            </Link>
          )}
          <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
            <ActDateAndKind act={act} undated={undated} />
            {tags}
          </div>
        </div>
        {position}
      </div>
      <div className="mt-2.5">
        <ActWords kind={act.kind} words={words} passage={passage} />
      </div>
      {decider && readings.length > 0 && (
        <ul className="mt-2.5 space-y-1.5 text-sm">
          {readings.map(({ key, ...reading }) => (
            <ReadingLine key={key} decider={decider} claimed={variant === 'waiting'} {...reading} />
          ))}
        </ul>
      )}
      {reports.length > 0 && <SourceList reports={reports} />}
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

function ReadingLine({ decider, alignment, question, via, weight, claimed, checked = true, reviewedBy }: Omit<NewsReading, 'key'> & { decider: Pick<Decider, 'slug'>; claimed: boolean }) {
  return (
    <li className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      {claimed && <span className="text-muted">Claimed:</span>}
      <PositionChip standing={alignment} dashed={claimed}>
        {standingLabel(alignment, question)}
      </PositionChip>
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

// `undated` stands where the date would. Null leaves it out.
export function ActDateAndKind({ act, undated }: { act: Pick<Act, 'kind' | 'occurred_on'>; undated: string | null }) {
  return (
    <>
      {act.occurred_on ? (
        <time dateTime={act.occurred_on} className="font-semibold text-ink">
          {formatDate(act.occurred_on)}
        </time>
      ) : (
        undated && <span className="font-semibold text-ink">{undated}</span>
      )}
      {(act.occurred_on || undated) && <span>·</span>}
      <span>{KIND_LABEL[act.kind]}</span>
    </>
  )
}

function SourceList({ reports }: { reports: RecordEntry['reports'] }) {
  const { id, role } = useSession()
  return (
    <ul className="mt-2.5 space-y-1 text-[13px] text-muted">
      {reports.map(({ report, source }) => (
        <li key={report.id}>
          {source.url ? (
            <a href={source.url} target="_blank" rel="noreferrer" className="link font-serif text-base font-semibold text-ink">
              {sourceLabel(source)}{'\u00a0'}↗
            </a>
          ) : (
            <span className="font-serif text-base font-semibold">{sourceLabel(source)}</span>
          )}
          {source.published_on && <span> · {publishedLine(source)}</span>}
          <ArchivedCopy source={source} />
          {/* An editor's are with the entry's other editor controls. */}
          {id !== undefined && role !== 'editor' && <ArchiveControls source={source} />}
        </li>
      ))}
    </ul>
  )
}

export const SMALL_TAG = 'tag-pill px-2 py-px text-[11px] text-ink'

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
