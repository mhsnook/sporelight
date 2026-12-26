import { createFileRoute } from '@tanstack/react-router'
import { PlannedPage } from '../components/PlannedPage.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/admin/trust')({ component: Trust, head: () => headTitle('Trust') })

function Trust() {
  return (
  <PlannedPage
    title="Trust"
    sections={[
      { id: 'defaults', name: 'Defaults', about: 'The trust factor of each kind of contributor, what publishes a report, and what the settings would do to the reports waiting now.' },
      { id: 'contributors', name: 'Contributors', about: 'Each person, partner and agent, with their factor and any override.' },
    ]}
  />
)
}
