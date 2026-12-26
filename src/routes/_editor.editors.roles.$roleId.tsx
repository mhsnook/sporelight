import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { inArray, useLiveQuery } from '@tanstack/react-db'
import type { Role } from '../../shared/schema.ts'
import { db } from '../lib/db.ts'
import { endRole, roleDependents, roleInputOf, threadsFor } from '../lib/role-form.ts'
import { commit } from '../lib/review.ts'
import { claimLabel } from '../lib/position.ts'
import { today, useDates, useTracker } from '../lib/tracker.tsx'
import { NotFound, Syncing } from '../components/bits.tsx'
import { DayInput } from '../components/DayInput.tsx'
import { Columns, Section, notSaved } from '../components/form.tsx'
import { RoleForm } from '../components/RoleForm.tsx'
import { PageTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/editors/roles/$roleId')({ component: EditRole })

function EditRole() {
  const { formatDate } = useDates()
  const { roleId } = Route.useParams()
  const { tracker, isReady } = useTracker()
  const [ends, setEnds] = useState(0)
  if (!isReady) return <Syncing />
  const role = tracker.roles.find((r) => r.id === roleId)
  const seat = role && tracker.seatById.get(role.seat_id)
  const decider = role && tracker.deciderById.get(role.decider_id)
  if (!role || !seat || !decider) return <NotFound what="role" />
  const body = tracker.bodyById.get(seat.body_id)
  const question = tracker.questionsIn(seat.body_id)[0]

  return (
    <div className="space-y-6">
      <PageTitle>{`${decider.name} on ${seat.label}`}</PageTitle>
      <div className="space-y-2">
        <Link to="/editors/people/$slug" params={{ slug: decider.slug }} className="link text-sm">
          ← {decider.name}
        </Link>
        <h1 className="h-page">
          {decider.name} on {seat.label}
        </h1>
        <p className="text-muted first-letter:uppercase">
          {claimLabel(role, tracker.asOf, formatDate)} · {body?.name}
        </p>
        {question && body && (
          <p>
            <Link to="/q/$slug" params={{ slug: question.slug }} search={{ body: body.slug, q: seat.label }} className="link">
              {seat.label} on {question.short_title}
            </Link>
          </p>
        )}
      </div>

      <Columns
        side={
          <>
            <EndRole role={role} onEnded={() => setEnds((n) => n + 1)} />
            <DeleteRole role={role} personSlug={decider.slug} />
          </>
        }
      >
        <RoleForm key={ends} seat={seat} person={decider} start={roleInputOf(role)} editing={role} />
      </Columns>
    </div>
  )
}

// `onEnded` resets the role form above, whose end date field would otherwise still show it empty.
function EndRole({ role, onEnded }: { role: Role; onEnded: () => void }) {
  const { formatDate } = useDates()
  const [error, setError] = useState<string | null>(null)
  const save = (ends_on: string) => {
    setError(null)
    commit([endRole(role, ends_on)]).catch((err: unknown) => setError(notSaved(err)))
    onEnded()
  }
  return (
    <Section id="end-role" title="Ending" hint="When they leave the seat, lose a race or stop running. The claim stays on file with its dates, and their record stays theirs.">
      {role.ends_on ? (
        <p className="text-sm">Ends on {formatDate(role.ends_on)}. Clear the end date in the form to undo it.</p>
      ) : (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save(new FormData(e.currentTarget).get('ends_on') as string)
          }}
        >
          <div>
            <label className="label" htmlFor="end-on">
              Ends on
            </label>
            <DayInput id="end-on" name="ends_on" required defaultValue={today()} />
          </div>
          <button className="btn">End the role</button>
        </form>
      )}
      {error && <p className="text-sm text-oppose">{error}</p>}
    </Section>
  )
}

// A role can be deleted only when nothing on file needs it to be found. Otherwise it is ended.
function DeleteRole({ role, personSlug }: { role: Role; personSlug: string }) {
  const { tracker } = useTracker()
  const navigate = Route.useNavigate()
  const [error, setError] = useState<string | null>(null)
  const threads = threadsFor(role, tracker)
  const proposalItems = useLiveQuery((q) => q.from({ row: db.proposal_items }))
  const proposalMentions = useLiveQuery((q) => q.from({ row: db.proposal_mentions }))
  // A body with no questions has no threads to load, and an empty `inArray` names no slice to wait on.
  const comments = useLiveQuery({ query: (q) => (threads.length ? q.from({ c: db.comments }).where(({ c }) => inArray(c.thread_id, threads)) : undefined) })
  const loaded = proposalItems.isReady && proposalMentions.isReady && (threads.length === 0 || comments.isReady)
  const dependents = loaded ? roleDependents(role, tracker, { proposalItems: proposalItems.data, proposalMentions: proposalMentions.data, comments: comments.data ?? [] }) : []

  function remove() {
    if (!window.confirm('Delete this role? It is gone from every page, with no record that it was there.')) return
    setError(null)
    // Not optimistic: the role stays on this page until the server has deleted it.
    db.roles.delete(role.id, { optimistic: false }).isPersisted.promise.then(
      () => navigate({ to: '/editors/people/$slug', params: { slug: personSlug } }),
      (err: unknown) => setError(notSaved(err)),
    )
  }

  return (
    <Section id="delete-role" title="Deleting">
      {!loaded ? (
        <p className="text-sm text-muted">Checking what depends on this role…</p>
      ) : dependents.length > 0 ? (
        <p className="text-sm">
          This role cannot be deleted, since without it their page in this body would be lost along with {dependents.join(', ')}. End it instead.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted">Nothing on file depends on this role, so it can be deleted, as for one entered by mistake.</p>
          <button type="button" className="btn" onClick={remove}>
            Delete this role
          </button>
        </>
      )}
      {error && <p className="text-sm text-oppose">{error}</p>}
    </Section>
  )
}
