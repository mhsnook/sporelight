import { createFileRoute } from '@tanstack/react-router'
import { EditorsHead } from '../components/EditorsArea.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { Choice, Section } from '../components/form.tsx'

export const Route = createFileRoute('/_editor/editors/trust')({ component: Trust, head: () => headTitle('Trust') })

// There is one policy, and nothing stores it: it is what the access rules in shared/schema.ts allow.
function Trust() {
  return (
    <div className="max-w-3xl space-y-6">
      <EditorsHead title="Trust" />
      <Section id="content" title="Who can change content">
        <fieldset disabled>
          <legend className="sr-only">Who can change content</legend>
          <Choice name="content" value="editors" defaultChecked>
            <span className="font-semibold">Editors only.</span> Editors add and change questions, rosters, people and seats. Anyone signed in can review what comes in.
          </Choice>
        </fieldset>
        <p className="text-sm text-muted">This is the only choice for now. Others come with trust factors, which are not built yet.</p>
      </Section>
    </div>
  )
}
