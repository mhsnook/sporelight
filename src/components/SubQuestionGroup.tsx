import type { ReactNode } from 'react'
import type { Question } from '../../shared/schema.ts'
import { countPhrases } from '../lib/position.ts'
import { useTracker } from '../lib/tracker.tsx'

// The sub-questions listed under a question, in a section that says how many there are and opens.
export function SubQuestionGroup({ question, under, summaryClass, children }: { question: Question; under: Question[]; summaryClass: string; children: ReactNode }) {
  const { tracker } = useTracker()
  if (under.length === 0) return null
  const asks = under.filter(tracker.isAsk).length
  return (
    <details>
      <summary className={`cursor-pointer text-muted hover:text-ink ${summaryClass}`}>
        {countPhrases([
          [under.length - asks, 'measure', 'measures'],
          [asks, 'ask', 'asks'],
        ]).join(', ')}
        <span className="sr-only"> under {question.short_title}</span>
      </summary>
      {children}
    </details>
  )
}
