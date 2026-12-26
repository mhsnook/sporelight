import { Link, createFileRoute } from '@tanstack/react-router'
import { framedText } from '../../shared/framing.ts'
import type { Placement } from '../lib/question-form.ts'
import { useTracker } from '../lib/tracker.tsx'
import { NotFound, Syncing } from '../components/bits.tsx'
import { QuestionForm } from '../components/QuestionForm.tsx'
import { headTitle } from '../components/PageTitle.tsx'

// With no search, a new question in a body: the one `in` names by its slug, or
// else the first. `in` is not `body`, which the root route carries along every
// link as the body a question is viewed through. `parent` and `sub` make a
// measure or an ask under a question, and `linkTo` a question linked to another
// as a smaller step or a related issue. Each names the other question by its slug.
type NewSearch = { in?: string; parent?: string; sub?: 'measure' | 'ask'; linkTo?: string }

export const Route = createFileRoute('/_editor/questions/new')({
  component: NewQuestion,
  head: () => headTitle('New question'),
  validateSearch: (s: Record<string, unknown>): NewSearch => ({
    in: typeof s.in === 'string' && s.in ? s.in : undefined,
    parent: typeof s.parent === 'string' && s.parent ? s.parent : undefined,
    sub: s.sub === 'measure' || s.sub === 'ask' ? s.sub : undefined,
    linkTo: typeof s.linkTo === 'string' && s.linkTo ? s.linkTo : undefined,
  }),
})

function NoBodyYet() {
  return (
    <div className="space-y-4">
      <h1 className="h-page">{HEADING.question}</h1>
      <p>A question is put to the body that decides it, such as a council, a legislature or a board. None is on file yet.</p>
      <Link to="/editors/bodies/new" className="btn btn-primary">
        Add a body
      </Link>
    </div>
  )
}

const HEADING = { question: 'A new question', measure: 'A new measure', ask: 'A new ask', step: 'A new linked question' } as const

function NewQuestion() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { tracker, isReady } = useTracker()
  if (!isReady) return <Syncing />

  const parent = search.parent ? tracker.questionBySlug.get(search.parent) : undefined
  const linkTo = search.linkTo ? tracker.questionBySlug.get(search.linkTo) : undefined
  let place: Placement
  if (search.parent) {
    if (!parent || parent.parent_id) return <NotFound what="question to put this under" />
    place = { kind: search.sub ?? 'measure', parent }
  } else if (search.linkTo) {
    if (!linkTo) return <NotFound what="question to link this to" />
    place = { kind: 'step', to: linkTo, relation: 'smaller_step' }
  } else {
    const first = (search.in ? tracker.bodyBySlug.get(search.in) : undefined) ?? tracker.bodiesInOrder[0]
    if (!first) return <NoBodyYet />
    place = { kind: 'question', body_id: first.id }
  }
  const from = parent ?? linkTo

  return (
    <div className="@container space-y-6">
      <div className="space-y-2">
        {from && (
          <Link to="/q/$slug/edit" params={{ slug: from.slug }} className="link text-sm">
            ← {framedText(from)}
          </Link>
        )}
        <h1 className="h-page">{HEADING[place.kind]}</h1>
      </div>
      <QuestionForm
        place={place}
        onSaved={(made) => navigate({ to: '/q/$slug/edit', params: { slug: made.parent_id && parent ? parent.slug : made.slug } })}
      />
    </div>
  )
}
