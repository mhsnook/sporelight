import { Outlet, createFileRoute } from '@tanstack/react-router'
import { ClosedPage, startSearch } from '../components/LayoutParts.tsx'
import { EditorsArea } from '../components/EditorsArea.tsx'
import { useSession } from '../lib/auth.ts'
import { useSyncGeneration } from '../lib/db.ts'

// Every route under this layout is for editors only, whatever its address.
export const Route = createFileRoute('/_editor')({ component: Editor, ...startSearch })

function Editor() {
  const { id, role, isPending } = useSession()
  // These pages and the count in the sidebar read tables only signed-in people are sent, which start over after a reset.
  const generation = useSyncGeneration()
  if (isPending) return null
  if (role !== 'editor') {
    return (
      <ClosedPage title="Editors only" offerSignIn={!id}>
        This page is for editors. {id ? 'An editor can make you one from the Editors area.' : 'Sign in to open it.'}
      </ClosedPage>
    )
  }
  return (
    <EditorsArea key={generation}>
      <Outlet />
    </EditorsArea>
  )
}
