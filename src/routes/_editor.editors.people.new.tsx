import { Link, createFileRoute } from '@tanstack/react-router'
import { useTracker } from '../lib/tracker.tsx'
import { Syncing } from '../components/bits.tsx'
import { PersonForm } from '../components/PersonForm.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/editors/people/new')({ component: NewPerson, head: () => headTitle('New person') })

function NewPerson() {
  const { isReady } = useTracker()
  const navigate = Route.useNavigate()
  if (!isReady) return <Syncing />
  return (
    <div className="@container space-y-6">
      <div className="space-y-2">
        <Link to="/editors/people" className="link text-sm">
          ← People on file
        </Link>
        <h1 className="h-page">A new person</h1>
        <p className="text-muted">Once they are added, give them a role on a seat so they appear on the questions put to its body.</p>
      </div>
      <PersonForm onSaved={(made) => navigate({ to: '/editors/people/$slug', params: { slug: made.slug } })} />
    </div>
  )
}
