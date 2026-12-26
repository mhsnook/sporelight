import { Link, createFileRoute } from '@tanstack/react-router'
import { useTracker } from '../lib/tracker.tsx'
import { Syncing } from '../components/bits.tsx'
import { BodyForm } from '../components/BodyForm.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/editors/bodies/new')({ component: NewBody, head: () => headTitle('New body') })

function NewBody() {
  const { isReady } = useTracker()
  const navigate = Route.useNavigate()
  if (!isReady) return <Syncing />
  return (
    <div className="@container space-y-6">
      <div className="space-y-2">
        <Link to="/editors/bodies" className="link text-sm">
          ← Rosters
        </Link>
        <h1 className="h-page">A new body</h1>
        <p className="text-muted">Once it is added, give it seats, then put people in them and questions to it.</p>
      </div>
      <BodyForm onSaved={(made) => navigate({ to: '/editors/bodies/$slug', params: { slug: made.slug } })} />
    </div>
  )
}
