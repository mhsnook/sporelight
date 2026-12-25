import { Link } from '@tanstack/react-router'
import { framedText, type FramedQuestion } from '../../shared/framing.ts'
import { stepLabel, stepsUnder } from '../lib/question-steps.ts'
import { useTracker } from '../lib/tracker.tsx'
import { AskStatus } from './Asks.tsx'

// The measures and asks under a question and the questions linked to it, each a card that says which it is.
export function QuestionSteps({ question, bodyId }: { question: FramedQuestion; bodyId: string }) {
  const { tracker } = useTracker()
  const steps = stepsUnder(tracker, question, bodyId)
  if (steps.length === 0) return null
  return (
    <nav aria-labelledby="question-steps">
      <h2 id="question-steps" className="mb-3 text-lg font-black">
        Steps and related questions
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((step) => (
          <li key={step.question.id}>
            <Link to="/q/$slug" params={{ slug: step.question.slug }} className="flex h-full flex-col items-start gap-2 rounded-2xl border-2 border-ink bg-surface px-[18px] py-4 shadow-hard-md transition-transform hover:-translate-y-0.5">
              <span className="text-[17px] leading-tight font-extrabold text-balance">{framedText(step.question)}</span>
              <span className="tag text-muted">{stepLabel(tracker, step, bodyId)}</span>
              <AskStatus ask={step.question} />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
