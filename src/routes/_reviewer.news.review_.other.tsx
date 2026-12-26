import { Link, createFileRoute } from '@tanstack/react-router'
import { useMemo } from 'react'
import { CardStack } from '../components/review/CardStack.tsx'
import { Syncing } from '../components/bits.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { useQueue } from '../lib/queue.ts'
import { narrowToUnlisted, validateCardSearch } from '../lib/queue-filter.ts'

export const Route = createFileRoute('/_reviewer/news/review_/other')({ component: OtherReview, head: () => headTitle('Review everything else'), validateSearch: validateCardSearch })

// What waits on no question the review page lists, so none of it is out of reach.
function OtherReview() {
  const queue = useQueue()
  const { tracker, isReady, pending, reviewed, itemsOf } = queue
  const own = useMemo(() => ({ pending: narrowToUnlisted(tracker, pending, itemsOf), reviewed: narrowToUnlisted(tracker, reviewed, itemsOf) }), [tracker, pending, reviewed, itemsOf])
  if (!isReady) return <Syncing />
  return (
    <CardStack
      queue={queue}
      {...own}
      heading={<h1 className="h-card">Everything else</h1>}
      whenDone={
        <div className="card card-lg mt-10 bg-mint px-5 py-7 text-center sm:mt-12 sm:p-12">
          <h2 className="text-2xl font-black sm:text-[32px]">Nothing else is waiting.</h2>
          <p className="mt-2">Proposals on an archived question, or on none, are reviewed here.</p>
          <Link to="/news/review" className="btn mt-5">
            Questions to review
          </Link>
        </div>
      }
    />
  )
}
