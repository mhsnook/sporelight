import { Link, createFileRoute } from '@tanstack/react-router'
import { useTracker } from '../lib/tracker.tsx'
import { Syncing } from '../components/bits.tsx'
import { QuestionCard } from '../components/QuestionCard.tsx'
import { ArchivedQuestions, QuestionTools } from '../components/QuestionTools.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { useIsEditor } from '../lib/auth.ts'

export const Route = createFileRoute('/questions')({ component: Questions, head: () => headTitle('Questions') })

function Questions() {
  const { tracker, isReady } = useTracker()
  const editor = useIsEditor()
  if (!isReady) return <Syncing />
  const bodies = tracker.bodiesInOrder

  return (
    <div className="space-y-12">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="h-page">Questions</h1>
          {editor && (
            <div className="flex flex-wrap gap-2">
              <Link to="/questions/new" className="btn btn-editor">
                Add a question
              </Link>
              <Link to="/editors/bodies/new" className="btn btn-editor">
                Add a body
              </Link>
            </div>
          )}
        </div>
        <p className="text-muted">
          The name of each body leads to its seats and who holds them. There is also a list of{' '}
          <Link to="/people" className="link font-semibold">
            everyone on file
          </Link>
          .
        </p>
        {editor && (
          <p className="text-muted">
            The news is searched for questions marked as in the news.{' '}
            <Link to="/editors/news-reader" className="link font-semibold">
              How the search is set up
            </Link>
          </p>
        )}
      </header>
      {bodies.map((body) => {
        const questions = tracker.questionsIn(body.id)
        return (
          <section key={body.id}>
            <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="text-2xl font-extrabold">
                <Link to="/b/$slug" params={{ slug: body.slug }} className="link">
                  {body.name}
                </Link>
              </h2>
              {body.is_demo && <span className="tag-pill">Demo data, not real</span>}
              <p className="w-full text-muted">{body.description}</p>
            </div>
            <ul className="grid gap-6 md:grid-cols-2">
              {questions.map((question) => (
                <li key={question.id} className="flex flex-col gap-3">
                  <div className="flex-1">
                    <QuestionCard question={question} body={body} />
                  </div>
                  {editor && <QuestionTools question={question} />}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {editor && <ArchivedQuestions />}
    </div>
  )
}
