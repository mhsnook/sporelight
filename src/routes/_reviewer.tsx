import { Outlet, createFileRoute } from '@tanstack/react-router'
import { ClosedPage, EditorFrame, startSearch } from '../components/EditorFrame.tsx'
import { useSession } from '../lib/auth.ts'
import { useSyncGeneration } from '../lib/db.ts'

// The review pages, for anyone signed in. What each page shows and offers follows the session's role.
export const Route = createFileRoute('/_reviewer')({ component: Reviewer, ...startSearch })

function Reviewer() {
  const { id, role, isPending } = useSession()
  // These pages read tables only signed-in people are sent, which start over after a reset.
  const generation = useSyncGeneration()
  if (isPending) return null
  if (!id) {
    return (
      <ClosedPage title="Review queue" offerSignIn>
        This is where reports are reviewed as they come in. Sign in to review them.
      </ClosedPage>
    )
  }
  const page = <Outlet key={generation} />
  return role === 'editor' ? <EditorFrame>{page}</EditorFrame> : page
}
