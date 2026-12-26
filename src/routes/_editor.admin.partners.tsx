import { createFileRoute } from '@tanstack/react-router'
import { PlannedPage } from '../components/PlannedPage.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/admin/partners')({ component: Partners, head: () => headTitle('Partners') })

function Partners() {
  return (
  <PlannedPage
    title="Partner sites"
    sections={[
      { id: 'connected', name: 'Connected sites', about: 'Each partner site, the questions shared with it, and what flows each way.' },
      { id: 'keys', name: 'Keys', about: 'The key each partner holds for this site, and the one this site holds for them. Either can be revoked.' },
    ]}
  />
)
}
