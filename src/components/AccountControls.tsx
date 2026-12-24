import { Link } from '@tanstack/react-router'
import { eq, inArray, useLiveQuery } from '@tanstack/react-db'
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import type { ReviewsOnDeactivate, ReviewsOnReactivate } from '../../shared/account-roles.ts'
import type { Person } from '../../shared/schema.ts'
import { authClient } from '../lib/auth.ts'
import { db } from '../lib/db.ts'
import { errorText } from '../lib/errors.ts'
import { formatDay, plural } from '../lib/position.ts'
import { postedBy } from '../lib/posted.ts'
import { useTracker } from '../lib/tracker.tsx'
import { Choice } from './form.tsx'
import { Modal } from './Modal.tsx'

// Everything someone has posted in public, kept live. Comments and proposals are sliced by thread and by source, so these load every row of both.
export function usePosted(personId: string) {
  const { tracker, isReady } = useTracker()
  const comments = useLiveQuery((q) => q.from({ row: db.comments }).where(({ row }) => eq(row.person_id, personId)), [personId])
  const proposals = useLiveQuery((q) => q.from({ row: db.proposals }).where(({ row }) => eq(row.submitted_by, personId)), [personId])
  const proposalIds = useMemo(() => proposals.data.map((p) => p.id), [proposals.data])
  // An empty `inArray` names no slice to wait on.
  const items = useLiveQuery({ query: (q) => (proposalIds.length ? q.from({ row: db.proposal_items }).where(({ row }) => inArray(row.proposal_id, proposalIds)) : undefined) })
  const posted = useMemo(() => postedBy(tracker, personId, comments.data, proposals.data, items.data ?? []), [tracker, personId, comments.data, proposals.data, items.data])
  return { posted, ready: isReady && comments.isReady && proposals.isReady && (proposalIds.length === 0 || items.isReady) }
}

const nameOf = (person: Person) => person.display_name ?? (person.kind === 'agent' ? 'this agent' : 'this person')

// Deactivate or Reactivate, each asking first what happens to the person's reviews.
export function AccountControls({ person, disabled }: { person: Person; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const deactivated = person.deactivated_at !== null
  const action = deactivated ? 'Reactivate' : 'Deactivate'

  async function choose(reviews: ReviewsOnDeactivate | ReviewsOnReactivate) {
    // `reviews` is not in the client's types. The client sends every field it is given, and the Worker's hook reads this one.
    const body = { userId: person.id, reviews }
    setBusy(true)
    setError(null)
    const { error } = await (deactivated ? authClient.admin.unbanUser(body) : authClient.admin.banUser(body)).catch((err: unknown) => ({ error: { message: errorText(err) } }))
    setBusy(false)
    if (error) return setError(error.message ?? 'Not saved.')
    setOpen(false)
  }
  const close = () => {
    setOpen(false)
    setError(null)
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-sm"
        disabled={busy || disabled}
        onClick={() => (deactivated && person.reviews_stopped_at === null ? void choose('leave') : setOpen(true))}
      >
        {action}
      </button>
      {error && !open && (
        <p role="status" className="text-sm text-oppose">
          {error}
        </p>
      )}
      <Modal open={open} onClose={close} title={`${action} ${nameOf(person)}`}>
        {deactivated ? <ReactivateForm person={person} busy={busy} error={error} onChoose={choose} onCancel={close} /> : <DeactivateForm person={person} busy={busy} error={error} onChoose={choose} onCancel={close} />}
      </Modal>
    </>
  )
}

type FormProps<T> = { person: Person; busy: boolean; error: string | null; onChoose: (choice: T) => void; onCancel: () => void }

const SeeAll = ({ person }: { person: Person }) => (
  <Link to="/admin/accounts/$personId" params={{ personId: person.id }} className="link">
    See everything they have posted
  </Link>
)

function DeactivateForm({ person, ...form }: FormProps<ReviewsOnDeactivate>) {
  const { posted, ready } = usePosted(person.id)
  return (
    <ReviewsForm
      action="Deactivate"
      {...form}
      intro={
        <>
          <p>
            They are signed out and cannot sign in until an editor reactivates them{person.kind === 'agent' ? ', and their key stops working' : ''}. Their comments stay, shown as from a deactivated account, and
            their name is not shown beside their reviews.
          </p>
          <p data-testid="posted-summary">
            {ready
              ? `They have written ${plural(posted.reviews.length, 'review', 'reviews')} and ${plural(posted.comments.length, 'comment', 'comments')}, and sent in ${plural(posted.proposals.length, 'proposal', 'proposals')}.`
              : 'Counting what they have posted…'}{' '}
            <SeeAll person={person} />
          </p>
        </>
      }
      choices={[
        ['keep', 'Keep counting', 'Each review still counts toward what its act reads as.'],
        [
          'stop',
          'Stop counting',
          `Each review stays on file, struck through, and counts toward nothing.${ready && posted.counting > 0 ? ` ${plural(posted.counting, 'of them decides', 'of them decide')} what an act reads as now. Those acts are read from the other reviews, or show no reading if there are none.` : ''}`,
        ],
      ]}
    />
  )
}

function ReactivateForm({ person, ...form }: FormProps<ReviewsOnReactivate>) {
  const { tracker } = useTracker()
  const reviewCount = tracker.reviews.filter((r) => r.reviewer_id === person.id).length
  const stoppedOn = formatDay(person.reviews_stopped_at!)
  return (
    <ReviewsForm
      action="Reactivate"
      {...form}
      intro={
        <>
          <p>They can sign in again, and their name shows beside their comments and reviews again.</p>
          <p>
            Their reviews stopped counting when they were deactivated on {stoppedOn}. {plural(reviewCount, 'review of theirs is', 'reviews of theirs are')} on file. <SeeAll person={person} />
          </p>
        </>
      }
      choices={[
        ['restore', 'Count them again', 'Each review counts toward what its act reads as, as it did before.'],
        ['leave', 'Leave them stopped', `Reviews written before ${stoppedOn} stay struck through. Reviews they write from now on count.`],
      ]}
    />
  )
}

function ReviewsForm<T extends string>({
  action,
  intro,
  choices,
  busy,
  error,
  onChoose,
  onCancel,
}: Omit<FormProps<T>, 'person'> & { action: string; intro: ReactNode; choices: [T, string, string][] }) {
  const [choice, setChoice] = useState<T | null>(null)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (choice) onChoose(choice)
  }
  return (
    <form onSubmit={submit} className="space-y-4 text-sm">
      {intro}
      <fieldset className="space-y-2">
        <legend className="label">Their reviews</legend>
        {choices.map(([value, title, detail]) => (
          <Choice key={value} name="reviews" value={value} checked={choice === value} onChange={() => setChoice(value)}>
            <span>
              <span className="font-semibold">{title}.</span> {detail}
            </span>
          </Choice>
        ))}
      </fieldset>
      {error && <p className="text-oppose">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="btn btn-primary" disabled={busy || !choice}>
          {action}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
