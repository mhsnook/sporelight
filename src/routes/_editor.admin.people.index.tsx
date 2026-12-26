import { createFileRoute } from '@tanstack/react-router'
import { People } from '../components/AdminSections.tsx'
import { Syncing } from '../components/bits.tsx'
import { useTracker } from '../lib/tracker.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/admin/people/')({ component: PeoplePage, head: () => headTitle('People') })

function PeoplePage() {
  return useTracker().isReady ? <People /> : <Syncing />
}
