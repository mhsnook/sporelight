import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState, type ReactNode } from 'react'
import type { Instance } from '../../shared/instance.ts'
import { readInstance } from '../lib/instance.ts'
import { useTracker } from '../lib/tracker.tsx'
import { SiteDateStyle, SiteTimeZone } from '../components/AdminSections.tsx'
import { PlannedTag } from '../components/AdminShell.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/admin/site')({ component: Site, head: () => headTitle('Site settings') })

function Site() {
  const { isReady } = useTracker()
  const [instance, setInstance] = useState<Instance | null>(null)
  useEffect(() => void readInstance().then(setInstance), [])
  return (
    <div className="max-w-3xl space-y-8">
      <h1 className="h-page">Site settings</h1>
      <section>
        <h2 className="mb-3 flex items-center gap-3 text-2xl font-extrabold">
          Name <PlannedTag />
        </h2>
        <div className="card space-y-3 p-4">
          <p className="text-sm text-muted">What this site is called in its header, its invitations, and to the partners it is connected to.</p>
          <input className="field" aria-label="Name" disabled value="Sporelight" />
        </div>
      </section>
      {isReady && <SiteTimeZone />}
      <SiteDateStyle />
      <section>
        <h2 className="mb-3 text-2xl font-extrabold">Set when the site is deployed</h2>
        <dl className="card divide-y divide-line px-5 py-2">
          <Fact name="Contact form">{instance ? (instance.contact ? 'On: messages go to the mailbox in CONTACT_TO' : 'Off: CONTACT_TO has no mailbox') : 'Not known'}</Fact>
          {instance?.services.map((s) => (
            <Fact key={s.id} name={s.name}>
              {s.purpose}
            </Fact>
          ))}
        </dl>
      </section>
    </div>
  )
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="grid gap-x-4 py-3 sm:grid-cols-[14rem_1fr]">
    <dt className="font-bold">{name}</dt>
    <dd className="text-muted">{children}</dd>
  </div>
)
