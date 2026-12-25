import { Link } from '@tanstack/react-router'
import type { FramedQuestion } from '../../shared/framing.ts'
import type { LatestReport } from '../lib/latest-reports.ts'
import { plural } from '../lib/position.ts'
import { RecordItem } from './RecordItem.tsx'

// The newest reports on a question. `inRow` sets them side by side, for where the list has the page's full width.
export function LatestReports({ question, reports, inRow }: { question: FramedQuestion; reports: LatestReport[]; inRow: boolean }) {
  return (
    <section aria-labelledby="latest-reports">
      <h2 id="latest-reports" className="mb-3 text-lg font-black">
        Latest
      </h2>
      {reports.length === 0 ? (
        <p className="text-muted">No reports yet on anyone with a seat here.</p>
      ) : (
        <ol className={`grid items-start gap-3 wrap-anywhere ${inRow ? 'lg:grid-cols-3' : ''}`}>
          {reports.map(({ entry, decider, others }) => (
            <RecordItem key={entry.act.id} entry={entry} question={question}>
              <p className="mt-2 text-sm">
                <Link to="/q/$slug/$decider" params={{ slug: question.slug, decider: decider.slug }} className="link font-bold">
                  {decider.name}
                </Link>
                {others > 0 && <span className="text-muted"> and {plural(others, 'other person', 'other people')} in the same {entry.reports.length > 1 ? 'sources' : 'source'}</span>}
              </p>
            </RecordItem>
          ))}
        </ol>
      )}
      <p className="mt-3 text-sm">
        <Link to="/news" search={{ question: question.slug }} className="link">
          All the latest on this question
        </Link>
      </p>
    </section>
  )
}
