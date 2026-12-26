import { Link, createFileRoute } from '@tanstack/react-router'
import { usePageFacts } from '../lib/editors-facts.ts'
import { EDITORS_GROUPS } from '../lib/editors-pages.ts'
import { EditorsHead } from '../components/EditorsArea.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/editors/')({ component: Editors, head: () => headTitle('Editors') })

// Every page of the area, each with what it holds or is set to now, or what it is for until that is known.
function Editors() {
  const facts = usePageFacts()
  return (
    <div className="space-y-6">
      <EditorsHead
        title="Editors"
        about={
          <>
            Questions, bodies and people are changed from the pages everyone reads:{' '}
            <Link to="/questions" className="link font-semibold">
              Questions
            </Link>{' '}
            and{' '}
            <Link to="/people" className="link font-semibold">
              People
            </Link>
            .
          </>
        }
      />
      <div className="max-w-3xl space-y-6">
        {EDITORS_GROUPS.map((group) => (
          <section key={group.name ?? ''} aria-label={group.name ?? 'Review'}>
            {group.name && <h2 className="mb-2 text-xl font-extrabold">{group.name}</h2>}
            <ul className="card divide-y divide-line overflow-hidden">
              {group.pages.map((page) => (
                <li key={page.to}>
                  <Link to={page.to} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-editor">
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{page.name}</span>
                      <span className="block text-sm text-muted">{facts[page.to] ?? page.about}</span>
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
