import { useId, useState, useSyncExternalStore } from 'react'
import type { FramedQuestion } from '../../shared/framing.ts'
import { DIRECTIONS, WEIGHTS, type Act, type Direction, type Review, type Weight } from '../../shared/schema.ts'
import { useSession } from '../lib/auth.ts'
import { db } from '../lib/db.ts'
import { newReview, reviewToConfirm, type Answers } from '../lib/own-review.ts'
import { WEIGHT_HINT, WEIGHT_LABEL, stanceLabel } from '../lib/position.ts'
import { answersLabel } from '../lib/reviewers.ts'
import { useTracker } from '../lib/tracker.tsx'

const sameAnswers = (r: Pick<Review, 'alignment' | 'weight'>, a: Answers) => r.alignment === a.alignment && r.weight === a.weight

// Saving can move the act between the record and the list of acts said to say
// nothing, which remounts this component, so a failed save's message is kept
// here by reviewer, act and question rather than in its state.
const failures = new Map<string, string>()
const listeners = new Set<() => void>()
const setFailure = (key: string, message: string | null) => {
  if (message) failures.set(key, message)
  else failures.delete(key)
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

// A member's own review of an act on a question: confirming the reading
// shown, giving their own answers, or changing or removing what they gave.
// Editors decide in the queue, where publishing also settles the proposal.
export function OwnReview({ act, question }: { act: Act; question: FramedQuestion }) {
  const { tracker } = useTracker()
  const { id: reviewerId, role } = useSession()
  const [editing, setEditing] = useState(false)
  const key = `${reviewerId} ${act.id} ${question.id}`
  const error = useSyncExternalStore(subscribe, () => failures.get(key) ?? null)
  if (!reviewerId || role === 'editor') return null
  const reviews = tracker.reviewsOn(act.id, question.id)
  const mine = reviews.find((r) => r.review.reviewer_id === reviewerId)?.review
  // A review of theirs that the migration to decisions copied is not shown as theirs, but its row is on file and a second one would be refused.
  const onFile = mine ?? tracker.reviewBy(reviewerId, act.id, question.id)
  // Confirm copies the reading shown: an editor's decision where one stands, else a review from the group that counts.
  const decided = tracker.decidedAs(act.id, question.id)
  const reviewToCopy = decided ? null : reviewToConfirm(reviews, reviewerId)
  const toConfirm = decided ?? reviewToCopy
  const on = ` on ${question.short_title}`

  const failed = (err: unknown) => setFailure(key, err instanceof Error ? err.message : String(err))

  function save(answers: Answers, started: Review | null = null) {
    setFailure(key, null)
    const now = new Date().toISOString()
    const write = onFile
      ? db.reviews.update(onFile.id, (r) => void Object.assign(r, answers, { updated_at: now }))
      : db.reviews.insert(newReview(reviewerId!, act.id, question.id, answers, now, crypto.randomUUID(), started))
    setEditing(false)
    write.isPersisted.promise.catch(failed)
  }

  function remove() {
    if (!mine || !window.confirm('Remove your review? The reading shown goes back to what the other reviews say.')) return
    setFailure(key, null)
    db.reviews.delete(mine.id).isPersisted.promise.catch(failed)
  }

  return (
    <div className="mt-3 border-t border-line pt-2 text-sm">
      {editing ? (
        <AnswersForm question={question} start={mine ?? toConfirm} onSave={(answers) => save(answers, !mine && reviewToCopy && sameAnswers(reviewToCopy, answers) ? reviewToCopy : null)} onCancel={() => setEditing(false)} />
      ) : mine ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
          <span>
            Your review{on}: <span className="font-medium text-ink">{answersLabel(mine, question)}</span>
          </span>
          <button type="button" className="link" onClick={() => setEditing(true)}>
            Change
          </button>
          <button type="button" className="link" onClick={remove}>
            Remove
          </button>
        </p>
      ) : (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {toConfirm && toConfirm.alignment && toConfirm.weight && (
            <button type="button" className="btn btn-sm" onClick={() => save({ alignment: toConfirm.alignment!, weight: toConfirm.weight! }, reviewToCopy)}>
              Confirm: {answersLabel(toConfirm, question)}
            </button>
          )}
          <button type="button" className="link" onClick={() => setEditing(true)}>
            Review it yourself{on}
          </button>
        </p>
      )}
      {error && <p className="mt-1 text-xs text-oppose">Not saved: {error}</p>}
    </div>
  )
}

function AnswersForm({ question, start, onSave, onCancel }: { question: FramedQuestion; start: Pick<Review, 'alignment' | 'weight'> | null; onSave: (a: Answers) => void; onCancel: () => void }) {
  const [alignment, setAlignment] = useState<Direction | null>(start?.alignment ?? null)
  const [weight, setWeight] = useState<Weight>(start?.weight ?? 'clear')
  const [saysNothing, setSaysNothing] = useState(start !== null && start.alignment === null)
  const name = useId()
  const ready = saysNothing || alignment !== null
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) onSave(saysNothing || !alignment ? { alignment: null, weight: null } : { alignment, weight })
      }}
    >
      <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <legend className="mb-1 font-medium">What this act shows on {question.short_title}</legend>
        {DIRECTIONS.map((d) => (
          <label key={d} className="flex items-center gap-1">
            <input
              type="radio"
              name={name}
              checked={!saysNothing && alignment === d}
              onChange={() => {
                setSaysNothing(false)
                setAlignment(d)
              }}
            />
            {stanceLabel(d, question)}
          </label>
        ))}
        <label className="flex items-center gap-1">
          <input type="radio" name={name} checked={saysNothing} onChange={() => setSaysNothing(true)} />
          Says nothing on this question
        </label>
      </fieldset>
      {!saysNothing && (
        <label className="flex flex-wrap items-center gap-2">
          How much it counts
          <select className="field w-auto py-1" value={weight} onChange={(e) => setWeight(e.target.value as Weight)}>
            {WEIGHTS.map((w) => (
              <option key={w} value={w}>
                {WEIGHT_LABEL[w]}
              </option>
            ))}
          </select>
        </label>
      )}
      {!saysNothing && <p className="text-xs text-muted">{WEIGHT_HINT[weight]}</p>}
      <div className="flex gap-3">
        <button type="submit" className="btn btn-sm btn-primary" disabled={!ready}>
          Save your review
        </button>
        <button type="button" className="link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
