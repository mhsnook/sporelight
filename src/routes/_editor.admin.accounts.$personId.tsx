import { Link, createFileRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { EDITORS_ID, type Act, type Decider, type Question } from '../../shared/schema.ts'
import { isLastEditor, usePeople, useSession } from '../lib/auth.ts'
import { sourceLabel } from '../lib/position.ts'
import { useDates } from '../lib/tracker.tsx'
import type { ReviewStanding } from '../lib/posted.ts'
import { answersLabel, notCountedLine, notStandingLine } from '../lib/reviewers.ts'
import { NotFound, Syncing } from '../components/bits.tsx'
import { AccountControls, useAccountDates, usePosted } from '../components/AccountControls.tsx'
import { Columns } from '../components/form.tsx'
import { PageTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/admin/accounts/$personId')({ component: AccountPosts })

function standingText(standing: ReviewStanding) {
  if (standing.counts) return 'Counts toward the reading'
  if (standing.why === 'no_reading') return 'The act shows no reading on this question'
  return notCountedLine(standing.why)
}

// Everything one person or agent has posted in public, each linking to where it shows.
function AccountPosts() {
  const { formatDate } = useDates()
  const { personId } = Route.useParams()
  const { byId, isReady: peopleReady } = usePeople()
  const me = useSession().id
  const { posted, ready } = usePosted(personId)
  const joined = useAccountDates()[personId]?.joined
  const person = byId.get(personId)
  if (!peopleReady) return <Syncing />
  if (!person) return <NotFound what="person" />

  return (
    <div className="space-y-8">
      <PageTitle>{person.display_name ?? 'No name yet'}</PageTitle>
      <div className="space-y-2">
        <Link to="/admin" className="link text-sm">
          ← Admin
        </Link>
        <h1 className="h-page">
          {person.display_name ?? <span className="font-normal text-faint italic">No name yet</span>}
          {person.kind === 'agent' && <span className="tag ml-3 align-middle text-base text-muted">Agent</span>}
        </h1>
        <p className="text-muted">
          {person.role === 'editor' ? 'Editor' : 'Member'}{joined && ` · joined ${formatDate(joined)}`}
          {person.deactivated_at && ` · deactivated ${formatDate(person.deactivated_at)}`}
        </p>
        {person.reviews_stopped_at && <p className="font-semibold">Their reviews and decisions written by {formatDate(person.reviews_stopped_at)} do not count{person.deactivated_at && person.deactivated_at <= person.reviews_stopped_at ? ', nor any of theirs while they stay deactivated' : ''}.</p>}
        {person.id !== EDITORS_ID && person.id !== me && <AccountControls person={person} disabled={isLastEditor(byId.values(), person.id)} />}
      </div>

      {!ready ? (
        <Syncing />
      ) : (
        <Columns
          side={
            <>
              <Posts title="Comments" count={posted.comments.length} empty="No comments.">
                {posted.comments.map(({ comment, decider, question }) => (
                  <li key={comment.id} className="space-y-1 p-4" data-testid="posted-comment">
                    <p className="text-sm text-muted">
                      <Link to="/q/$slug/$decider" params={{ slug: question.slug, decider: decider.slug }} hash="discussion" className="link font-semibold">
                        {decider.name} on {question.short_title}
                      </Link>{' '}
                      · {formatDate(comment.created_at)}
                    </p>
                    <p className="whitespace-pre-wrap">{comment.body}</p>
                  </li>
                ))}
              </Posts>

              <Posts title="Proposals sent in" count={posted.proposals.length} empty="No proposals.">
                {posted.proposals.map(({ proposal, source, claims }) => (
                  <li key={proposal.id} className="space-y-2 p-4" data-testid="posted-proposal">
                    {source && <p className="font-semibold">{source.url ? <a href={source.url} target="_blank" rel="noreferrer" className="link">{sourceLabel(source)} ↗</a> : sourceLabel(source)}</p>}
                    <p className="text-sm text-muted">
                      <Link to="/news" search={{ proposal: proposal.id }} className="link font-semibold">
                        {proposal.status === 'pending' ? 'Waiting for review' : 'Reviewed'}, sent {formatDate(proposal.created_at)}
                      </Link>
                    </p>
                    <ul className="space-y-1 text-sm">
                      {claims.map((c) => (
                        <li key={c.item.id}>
                          <Link to="/q/$slug/$decider" params={{ slug: c.question.slug, decider: c.decider.slug }} className="link">
                            {c.decider.name} on {c.question.short_title}
                          </Link>
                          {c.quote && <span className="text-muted">: “{c.quote}”</span>}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </Posts>
            </>
          }
        >
          <Posts title="Reviews" count={posted.reviews.length} empty="No reviews.">
            {posted.reviews.map(({ review, standing, ...on }) => (
              <PostedOnAct key={review.id} testId="posted-review" {...on} at={review.updated_at}>
                <span className={standing.counts ? 'font-semibold' : 'line-through'}>{answersLabel(review, on.question)}</span>
                <span className="text-muted"> · {standingText(standing)}</span>
              </PostedOnAct>
            ))}
          </Posts>

          {posted.decisions.length > 0 && (
            <Posts title="Decisions as an editor" count={posted.decisions.length} empty="No decisions.">
              {posted.decisions.map(({ decision, notStanding, ...on }) => (
                <PostedOnAct key={decision.id} testId="posted-decision" {...on} at={decision.decided_at}>
                  <span className={notStanding === 'stopped' ? 'line-through' : notStanding ? '' : 'font-semibold'}>{answersLabel(decision, on.question)}</span>
                  <span className="text-muted"> · {notStanding ? notStandingLine(notStanding) : 'Stands'}</span>
                </PostedOnAct>
              ))}
            </Posts>
          )}
        </Columns>
      )}
    </div>
  )
}

// A review or decision in the list: whose act and on which question, when, the act's words, and what it says.
function PostedOnAct({ testId, act, decider, question, at, children }: { testId: string; act: Act; decider: Decider; question: Question; at: string; children: ReactNode }) {
  const { formatDate } = useDates()
  return (
    <li className="space-y-1 p-4" data-testid={testId}>
      <p className="text-sm text-muted">
        <Link to="/q/$slug/$decider" params={{ slug: question.slug, decider: decider.slug }} className="link font-semibold">
          {decider.name} on {question.short_title}
        </Link>{' '}
        · {formatDate(at)}
      </p>
      <p className="line-clamp-3">“{act.body}”</p>
      <p className="text-sm">{children}</p>
    </li>
  )
}

function Posts({ title, count, empty, children }: { title: string; count: number; empty: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-2xl font-extrabold">
        {title} <span className="text-faint">{count}</span>
      </h2>
      {count === 0 ? <p className="text-muted">{empty}</p> : <ul className="card divide-y-2 divide-dashed divide-line overflow-hidden">{children}</ul>}
    </section>
  )
}
