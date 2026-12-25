import { Link, Navigate, createFileRoute } from '@tanstack/react-router'
import { useMemo } from 'react'
import type { FramedQuestion } from '../../shared/framing.ts'
import type { Decider, Proposal } from '../../shared/schema.ts'
import { CardStack } from '../components/review/CardStack.tsx'
import { QuestionList } from '../components/review/QuestionList.tsx'
import { EditorOnly } from '../components/EditorOnly.tsx'
import { NotFound, Syncing } from '../components/bits.tsx'
import { PageTitle } from '../components/PageTitle.tsx'
import { plural } from '../lib/position.ts'
import { useQueue, type Queue } from '../lib/queue.ts'
import { LATELY_DAYS, narrowQueue, narrowToUnlisted, reviewedLately, validateCardSearch } from '../lib/queue-filter.ts'

export const Route = createFileRoute('/_reviewer/q/$slug/review')({ component: QuestionReview, validateSearch: validateCardSearch })

function QuestionReview() {
  const { slug } = Route.useParams()
  const queue = useQueue()
  const { tracker, isReady } = queue
  if (!isReady) return <Syncing />
  const question = tracker.questionBySlug.get(slug)
  if (!question) return <NotFound what="question" />
  const root = tracker.rootOf(question)
  // What waits on a sub-question is reviewed with the rest of its question.
  if (root.id !== question.id) return <Navigate to="/q/$slug/review" params={{ slug: root.slug }} search={(prev) => prev} replace />
  return <QuestionCards key={question.id} question={question} queue={queue} />
}

function QuestionCards({ question, queue }: { question: FramedQuestion; queue: Queue }) {
  const { tracker, pending, reviewed, itemsOf } = queue
  const own = useMemo(
    () => ({ pending: narrowQueue(tracker, pending, itemsOf, question.id), reviewed: narrowQueue(tracker, reviewed, itemsOf, question.id) }),
    [tracker, pending, reviewed, itemsOf, question.id],
  )
  return (
    <>
      <PageTitle>{`Review ${question.short_title}`}</PageTitle>
      <CardStack
        queue={queue}
        {...own}
        heading={
          <h1 className="min-w-0">
            <span className="sr-only">Review </span>
            <Link to="/q/$slug" params={{ slug: question.slug }} className="inline-block rounded-[20px] border-2 border-ink bg-mint px-4 py-1.5 text-lg leading-tight font-extrabold hover:shadow-hard-md">
              {question.short_title}
            </Link>
          </h1>
        }
        tools={
          tracker.isListed(question) && (
            <EditorOnly>
              <Link to="/q/$slug/past" params={{ slug: question.slug }} className="link text-sm font-semibold">
                Search past coverage
              </Link>
            </EditorOnly>
          )
        }
        whenDone={<CaughtUp question={question} queue={queue} reviewed={own.reviewed} />}
      />
    </>
  )
}

// How many people's pages the caught-up screen links to.
const PEOPLE_SHOWN = 6

function CaughtUp({ question, queue, reviewed }: { question: FramedQuestion; queue: Queue; reviewed: Proposal[] }) {
  const { tracker, isEditor, reviewedAt, pending, itemsOf, tallies } = queue
  const mine = reviewedLately(reviewed, reviewedAt, new Date())
  // A discussion belongs to one person on one question, so it is offered for the people just reviewed.
  const discussions = new Map<string, { on: FramedQuestion; decider: Decider }>()
  for (const item of mine.flatMap((p) => itemsOf(p.id))) {
    const decider = tracker.deciderById.get(item.decider_id)
    const on = tracker.questionById.get(item.question_id)
    if (decider && on && tracker.rootOf(on).id === question.id && !discussions.has(decider.id)) discussions.set(decider.id, { on, decider })
  }
  const shown = [...discussions.values()].slice(0, PEOPLE_SHOWN)
  const others = tallies.filter((t) => t.waiting > 0 && t.question.id !== question.id)
  const moreWaits = others.length > 0 || narrowToUnlisted(tracker, pending, itemsOf).length > 0
  return (
    <div className="mx-auto mt-10 max-w-3xl space-y-8 sm:mt-12">
      <section className="card card-lg bg-mint px-5 py-7 sm:p-10">
        <h2 className="text-2xl leading-tight font-black sm:text-[32px]">You are caught up on {question.short_title}.</h2>
        {mine.length > 0 && (
          <p className="mt-3 text-[17px]">
            You reviewed {plural(mine.length, 'proposal', 'proposals')} on it in the last {LATELY_DAYS} days.
          </p>
        )}
        <Link to="/q/$slug" params={{ slug: question.slug }} className="btn btn-primary mt-5">
          See the question’s page
        </Link>
        {shown.length > 0 && (
          <div className="mt-5 text-[15px]">
            <h3 className="font-semibold">Discussions of the people in what you reviewed</h3>
            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {shown.map(({ on, decider }) => (
                <li key={decider.id}>
                  <Link to="/q/$slug/$decider" params={{ slug: on.slug, decider: decider.slug }} hash="discussion" className="link">
                    {decider.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <section>
        <h2 className="mb-3 text-xl font-extrabold">{moreWaits ? 'Other questions with proposals waiting' : isEditor ? 'Nothing is waiting on any other question.' : 'Nothing is waiting for you on any other question.'}</h2>
        {moreWaits ? (
          <QuestionList queue={queue} tallies={others} label="Other questions with proposals waiting" />
        ) : (
          <p className="text-muted">
            The news search runs once a day.{' '}
            <Link to="/news/review" className="link font-semibold">
              Questions to review
            </Link>
          </p>
        )}
      </section>
    </div>
  )
}
