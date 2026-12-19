import { Link } from '@tanstack/react-router'
import { eq, useLiveQuery } from '@tanstack/react-db'
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import type { ReviewsOnDeactivate, ReviewsOnReactivate } from '../../shared/account-roles.ts'
import type { Person } from '../../shared/schema.ts'
import { authClient } from '../lib/auth.ts'
import { db } from '../lib/db.ts'
import { errorText } from '../lib/errors.ts'
import { formatDate } from '../lib/position.ts'
import { postedBy } from '../lib/posted.ts'
import { useTracker } from '../lib/tracker.tsx'
import { Modal } from './Modal.tsx'

// Everything someone has posted in public, kept live. Comments and proposals are sliced tables, so this loads every row of both.
export function usePosted(personId: string) {
  const { tracker, isReady } = useTracker()
  const comments = useLiveQuery((q) => q.from({ row: db.comments }).where(({ row }) => eq(row.person_id, personId)), [personId])
  const proposals = useLiveQuery((q) => q.from({ row: db.proposals }).where(({ row }) => eq(row.submitted_by, personId)), [personId])
  const items = useLiveQuery((q) => q.from({ row: db.proposal_items }))
  const posted = useMemo(() => postedBy(tracker, personId, comments.data, proposals.data, items.data), [tracker, personId, comments.data, proposals.data, items.data])
  return { posted, ready: isReady && comments.isReady && proposals.isReady && items.isReady }
}

const nameOf = (person: Person) => person.display_name ?? (person.kind === 'agent' ? 'this agent' : 'this person')
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// Deactivate or Reactivate, each asking first what happens to the person's reviews.
export function AccountControls({ person, disabled }: { person: Person; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const deactivated = person.deactivated_at !== null

  async function send(call: () => Promise<{ error: { message?: string } | null }>) {
    setBusy(true)
    setError(null)
    const { error } = await call().catch((err: unknown) => ({ error: { message: errorText(err) } }))
    setBusy(false)
    if (error) return setError(error.message ?? 'Not saved.')
    setOpen(false)
  }
  // `reviews` is not in the client's types. The client sends every field it is given, and the Worker's hook reads this one.
  const deactivate = (reviews: ReviewsOnDeactivate) => {
    const body = { userId: person.id, reviews }
    return send(() => authClient.admin.banUser(body))
  }
  const reactivate = (reviews: ReviewsOnReactivate) => {
    const body = { userId: person.id, reviews }
    return send(() => authClient.admin.unbanUser(body))
  }
  const close = () => {
    setOpen(false)
    setError(null)
  }

  return (
    <>
      {deactivated && person.reviews_stopped_at === null ? (
        <button type="button" className="btn btn-sm" disabled={busy || disabled} onClick={() => void reactivate('leave')}>
          Reactivate
        </button>
      ) : (
        <button type="button" className="btn btn-sm" disabled={busy || disabled} onClick={() => setOpen(true)}>
          {deactivated ? 'Reactivate' : 'Deactivate'}
        </button>
      )}
      {error && !open && (
        <p role="status" className="text-sm text-oppose">
          {error}
        </p>
      )}
      <Modal open={open} onClose={close} title={`${deactivated ? 'Reactivate' : 'Deactivate'} ${nameOf(person)}`}>
        {deactivated ? (
          <ReactivateForm person={person} busy={busy} error={error} onChoose={(r) => void reactivate(r)} onCancel={close} />
        ) : (
          <DeactivateForm person={person} busy={busy} error={error} onChoose={(r) => void deactivate(r)} onCancel={close} />
        )}
      </Modal>
    </>
  )
}

type FormProps<T> = { person: Person; busy: boolean; error: string | null; onChoose: (choice: T) => void; onCancel: () => void }

function DeactivateForm({ person, busy, error, onChoose, onCancel }: FormProps<ReviewsOnDeactivate>) {
  const { posted, ready } = usePosted(person.id)
  const [choice, setChoice] = useState<ReviewsOnDeactivate | null>(null)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (choice) onChoose(choice)
  }
  return (
    <form onSubmit={submit} className="space-y-4 text-sm">
      <p>
        They are signed out and cannot sign in until an editor reactivates them{person.kind === 'agent' ? ', and their key stops working' : ''}. Their comments stay, shown as from a deactivated account, and their
        name is not shown beside their reviews.
      </p>
      <p data-testid="posted-summary">
        {ready
          ? `They have written ${plural(posted.reviews.length, 'review', 'reviews')} and ${plural(posted.comments.length, 'comment', 'comments')}, and sent in ${plural(posted.proposals.length, 'proposal', 'proposals')}.`
          : 'Counting what they have posted…'}{' '}
        <Link to="/admin/people/$personId" params={{ personId: person.id }} className="link">
          See everything they have posted
        </Link>
      </p>
      <fieldset className="space-y-2">
        <legend className="label">Their reviews</legend>
        <Choice name="reviews" value="keep" checked={choice === 'keep'} onChange={setChoice} title="Keep counting">
          Each review still counts toward what its act reads as.
        </Choice>
        <Choice name="reviews" value="stop" checked={choice === 'stop'} onChange={setChoice} title="Stop counting">
          Each review stays on file, struck through, and counts toward nothing.
          {ready && posted.counting > 0 && ` ${plural(posted.counting, 'of them decides', 'of them decide')} what an act reads as now. Those acts are read from the other reviews, or show no reading if there are none.`}
        </Choice>
      </fieldset>
      {error && <p className="text-oppose">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="btn btn-primary" disabled={busy || !choice}>
          Deactivate
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function ReactivateForm({ person, busy, error, onChoose, onCancel }: FormProps<ReviewsOnReactivate>) {
  const { posted, ready } = usePosted(person.id)
  const [choice, setChoice] = useState<ReviewsOnReactivate | null>(null)
  const stoppedOn = formatDate(person.reviews_stopped_at!.slice(0, 10))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (choice) onChoose(choice)
  }
  return (
    <form onSubmit={submit} className="space-y-4 text-sm">
      <p>They can sign in again, and their name shows beside their comments and reviews again.</p>
      <p>
        Their reviews stopped counting when they were deactivated on {stoppedOn}.
        {ready && ` ${plural(posted.reviews.length, 'review of theirs is', 'reviews of theirs are')} on file.`}{' '}
        <Link to="/admin/people/$personId" params={{ personId: person.id }} className="link">
          See everything they have posted
        </Link>
      </p>
      <fieldset className="space-y-2">
        <legend className="label">Their reviews</legend>
        <Choice name="reviews" value="restore" checked={choice === 'restore'} onChange={setChoice} title="Count them again">
          Each review counts toward what its act reads as, as it did before.
        </Choice>
        <Choice name="reviews" value="leave" checked={choice === 'leave'} onChange={setChoice} title="Leave them stopped">
          Reviews written before {stoppedOn} stay struck through. Reviews they write from now on count.
        </Choice>
      </fieldset>
      {error && <p className="text-oppose">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="btn btn-primary" disabled={busy || !choice}>
          Reactivate
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function Choice<T extends string>({ name, value, checked, onChange, title, children }: { name: string; value: T; checked: boolean; onChange: (value: T) => void; title: string; children: ReactNode }) {
  return (
    <label className="flex items-start gap-2">
      <input type="radio" name={name} value={value} checked={checked} onChange={() => onChange(value)} className="mt-1" />
      <span>
        <span className="font-semibold">{title}.</span> {children}
      </span>
    </label>
  )
}
