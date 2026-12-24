import { Link } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { framedText, type FramedQuestion } from '../../shared/framing.ts'
import { isOpenOn, takesEvidenceOn } from '../../shared/schema.ts'
import { db } from '../lib/db.ts'
import { nounOf } from '../lib/question-form.ts'
import { today, useDates, useTracker, type KeyPerson, type Tracker } from '../lib/tracker.tsx'
import { CertaintyTag, StandingPill } from './bits.tsx'
import { DayInput } from './DayInput.tsx'
import { Modal } from './Modal.tsx'
import { useIsEditor } from '../lib/auth.ts'

const CLOSED_LABEL = { resolved: 'Resolved', lapsed: 'Lapsed' } as const

export function AskStatus({ ask }: { ask: FramedQuestion }) {
  const { formatDate } = useDates()
  const { tracker } = useTracker()
  const closed = ask.status !== 'open' && !tracker.isOpen(ask)
  if (!closed && tracker.isListed(ask)) return null
  return (
    <span className="rounded border-2 border-dashed border-line px-1.5 py-px text-[11px] font-semibold whitespace-nowrap text-muted">
      {closed ? `${CLOSED_LABEL[ask.status as keyof typeof CLOSED_LABEL]}${ask.closed_on ? ` ${formatDate(ask.closed_on)}` : ''}` : 'Archived'}
    </span>
  )
}

// The people a question turns on, each with what is being asked of them.
export function KeyPeople({ people }: { people: KeyPerson[] }) {
  const { tracker } = useTracker()
  if (people.length === 0) return null
  return (
    <section>
      <h2 className="mb-3 text-lg font-black">Key people</h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2">
        {people.map(({ ask, key, roleLabel, certainty, contender, seat }) => (
          <li key={key}>
            <Link
              to="/q/$slug/$decider"
              params={{ slug: ask.slug, decider: contender.decider.slug }}
              className={`block h-full rounded-xl border-2 border-ink bg-surface p-3 transition-transform hover:-translate-y-0.5 ${tracker.isOpen(ask) && tracker.isListed(ask) ? '' : 'opacity-70'}`}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="leading-snug font-medium">{contender.decider.name}</span>
                <StandingPill standing={contender.standing} question={ask} />
              </span>
              <span className="block text-xs text-muted">
                {roleLabel ?? seat.label}
                {contender.role.affiliation && ` · ${contender.role.affiliation}`}
              </span>
              <span className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                {framedText(ask)}
                <CertaintyTag certainty={certainty} />
                <AskStatus ask={ask} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

// The questions under this one that take evidence today, whatever day is being viewed.
export const takingUnder = (tracker: Tracker, question: FramedQuestion) => tracker.subQuestionsOf(question.id).filter((q) => takesEvidenceOn(q, question, today()))

// How many questions stop taking evidence when the one they are under is closed or archived.
export function StopsUnder({ question, noun, by }: { question: FramedQuestion; noun: string; by: 'closing' | 'archiving' }) {
  const { tracker } = useTracker()
  const count = takingUnder(tracker, question).length
  if (count === 0) return null
  return (
    <p className="rounded-xl border-2 border-dashed border-line bg-paper p-3 text-sm">
      <span className="font-semibold">{count === 1 ? '1 question under this one stops' : `${count} questions under this one stop`} taking evidence{by === 'closing' && ' from the closing date'}.</span>{' '}
      {by === 'closing' ? 'Reopening' : 'Unarchiving'} this {noun} brings {count === 1 ? 'it' : 'them'} back unchanged.
    </p>
  )
}

// Editors only. A question closes when it is met (resolved) or when it stops
// being what anyone is asking for (lapsed).
export function CloseQuestion({ question }: { question: FramedQuestion }) {
  const { tracker } = useTracker()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!useIsEditor()) return null
  const noun = nounOf(question, tracker.isAsk(question))

  const save = (changes: Pick<FramedQuestion, 'status' | 'closed_on' | 'closed_note'>) => {
    setError(null)
    db.questions
      .update(question.id, (q) => void Object.assign(q, changes))
      .isPersisted.promise.then(
        () => setOpen(false),
        (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
      )
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    save({ status: f.get('status') as 'resolved' | 'lapsed', closed_on: f.get('closed_on') as string, closed_note: (f.get('closed_note') as string).trim() || null })
  }

  if (question.status !== 'open') {
    return (
      <span className="flex items-center gap-2">
        <button type="button" className="btn btn-editor" onClick={() => save({ status: 'open', closed_on: null, closed_note: null })}>
          {isOpenOn(question, today()) ? 'Remove the closing date' : `Reopen this ${noun}`}
        </button>
        {error && <span className="text-sm text-oppose">Not saved: {error}</span>}
      </span>
    )
  }

  return (
    <>
      <button type="button" className="btn btn-editor" onClick={() => setOpen(true)}>
        Close this {noun}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Close this ${noun}`} description={framedText(question)}>
        <form onSubmit={onSubmit} className="space-y-4">
          <fieldset className="space-y-2 text-sm">
            <label className="flex items-start gap-2">
              <input type="radio" name="status" value="resolved" defaultChecked className="mt-1" />
              <span>
                <span className="font-medium">Resolved.</span> What was asked has happened, or has been refused for good.
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="status" value="lapsed" className="mt-1" />
              <span>
                <span className="font-medium">Lapsed.</span> This is no longer what is being asked.
              </span>
            </label>
          </fieldset>
          <div>
            <label className="label" htmlFor="closed_on">
              Date
            </label>
            <DayInput id="closed_on" name="closed_on" required defaultValue={today()} />
          </div>
          <div>
            <label className="label" htmlFor="closed_note">
              What happened <span className="font-normal normal-case">(shown to readers)</span>
            </label>
            <input id="closed_note" name="closed_note" maxLength={300} className="field" />
          </div>
          <StopsUnder question={question} noun={noun} by="closing" />
          {error && <p className="text-sm text-oppose">Not saved: {error}</p>}
          <div className="flex gap-2">
            <button className="btn btn-primary">Close the {noun}</button>
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      </Modal>
    </>
  )
}

// A question can be known to close on a day still ahead, as a bill dies when its
// Congress ends. Until then it is open, with the date given.
export function ClosedNote({ question }: { question: FramedQuestion }) {
  const { formatDate } = useDates()
  const { tracker } = useTracker()
  if (question.status === 'open') return null
  if (tracker.isOpen(question)) {
    return (
      <p className="rounded-xl border-2 border-dashed border-line bg-paper p-3 text-sm">
        <span className="font-semibold">Closes {question.closed_on && formatDate(question.closed_on)}.</span> {question.closed_note}
      </p>
    )
  }
  return (
    <p className="rounded-xl border-2 border-dashed border-line bg-paper p-3 text-sm">
      <span className="font-semibold">
        {CLOSED_LABEL[question.status]}
        {question.closed_on && ` ${formatDate(question.closed_on)}`}.
      </span>{' '}
      {question.closed_note ?? (question.status === 'lapsed' ? 'This is no longer being asked.' : '')}
    </p>
  )
}
