import { Link, createFileRoute } from '@tanstack/react-router'
import { adminGroups } from '../lib/admin-pages.ts'
import { useAdminFacts } from '../lib/admin-facts.ts'
import { useMock } from '../lib/mock-layout.ts'
import { PlannedTag } from '../components/AdminShell.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/admin/')({ component: Editors, head: () => headTitle('Editors') })

// A line for each page with what it is set to now. On a phone this is the editors' menu.
function Editors() {
  const facts = useAdminFacts()
  return (
    <div className="space-y-6">
      <h1 className="h-page">Editors</h1>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        {adminGroups(useMock().content === 'public').map((g) => (
          <section key={g.id} aria-labelledby={`rows-${g.id}`}>
            <h2 id={`rows-${g.id}`} className="mb-2 text-xl font-extrabold">
              {g.name}
            </h2>
            <ul className="card divide-y divide-line overflow-hidden">
              {g.pages.map((p) => (
                <li key={p.to}>
                  <Link to={p.to} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-editor">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 font-bold">
                        {p.name} {p.planned && <PlannedTag />}
                      </span>
                      <span className="block text-sm text-muted">{facts[p.to] ?? p.about}</span>
                    </span>
                    <span aria-hidden className="text-xl font-black">
                      ›
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
