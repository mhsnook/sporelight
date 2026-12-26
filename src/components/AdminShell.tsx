import { Link, useLocation } from '@tanstack/react-router'
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { adminGroupOf, adminGroups, adminPageOf, type AdminPage } from '../lib/admin-pages.ts'
import { useWaiting } from '../lib/admin-facts.ts'
import { setMock, useMock, type Mock } from '../lib/mock-layout.ts'
import { DownIcon } from './bits.tsx'

export const PlannedTag = () => <span className="tag rounded-full border-2 border-line bg-surface px-2 text-[10px] text-muted">Planned</span>

const Count = ({ children }: { children: ReactNode }) => <span className="rounded-full border-2 border-ink bg-mixed px-1.5 text-xs leading-4 font-bold text-ink tabular-nums">{children}</span>

function PageLink({ page, current, className, children }: { page: AdminPage; current: boolean; className: string; children?: ReactNode }) {
  return (
    <Link to={page.to} className={`${className} ${current ? 'bg-ink text-paper' : 'hover:bg-editor-deep'}`} activeOptions={{ exact: true }} aria-current={current ? 'page' : undefined}>
      <span className="flex-1">{page.name}</span>
      {children}
      {page.planned && <PlannedTag />}
    </Link>
  )
}

function AdminLinks({ current }: { current: AdminPage | undefined }) {
  const waiting = useWaiting()
  return (
    <div className="space-y-4">
      {adminGroups(useMock().content === 'public').map((g) => (
        <section key={g.id} aria-labelledby={`admin-${g.id}`}>
          <h2 id={`admin-${g.id}`} className={g.pages.length === 1 ? 'sr-only' : 'tag px-3 pb-1 text-muted'}>
            {g.name}
          </h2>
          <ul>
            {g.pages.map((p) => (
              <li key={p.to}>
                <PageLink page={p} current={p === current} className="flex min-h-11 items-center gap-2 rounded-xl px-3 font-semibold lg:min-h-9 lg:text-[15px]">
                  {p.to === '/news/review' && !!waiting && <Count>{waiting}</Count>}
                </PageLink>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function SidebarShell({ children }: { children: ReactNode }) {
  const pathname = useLocation({ select: (l) => l.pathname })
  const current = adminPageOf(pathname)
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [pathname])
  const isIndex = pathname === '/admin'
  return (
    <div className="lg:-my-8 lg:-ml-8 lg:grid lg:min-h-[calc(100dvh-10rem)] lg:grid-cols-[232px_minmax(0,1fr)]">
      <nav aria-label="Editors" className="hidden border-r-2 border-ink bg-editor lg:block">
        <div className="sticky top-0 space-y-5 px-3 py-7">
          <Link to="/admin" className={`editor-tag ml-2 ${isIndex ? 'bg-ink text-paper before:bg-paper!' : ''}`} activeOptions={{ exact: true }}>
            Editors
          </Link>
          <AdminLinks current={current} />
        </div>
      </nav>
      {!isIndex && (
        <nav aria-label="Editors" className="sticky top-0 z-20 -mx-5 -mt-8 mb-6 border-b-2 border-ink bg-editor-deep sm:-mx-8 lg:hidden">
          <div className="flex items-center gap-2 px-5 py-1 sm:px-8">
            <Link to="/admin" className="editor-tag shrink-0">
              Editors
            </Link>
            <button type="button" className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 pl-1 text-left font-bold" aria-expanded={open} onClick={() => setOpen(!open)}>
              <span className="truncate">{current?.name}</span>
              <DownIcon className={`size-5 shrink-0 ${open ? 'rotate-180' : ''}`} />
            </button>
          </div>
          {open && (
            <div className="max-h-[70dvh] overflow-y-auto border-t-2 border-ink bg-editor px-2 py-4 sm:px-5">
              <AdminLinks current={current} />
            </div>
          )}
        </nav>
      )}
      <div className="min-w-0 lg:py-8 lg:pl-8">{children}</div>
    </div>
  )
}

// The groups as tabs, and under them the pages of the one being viewed.
function BarShell({ children }: { children: ReactNode }) {
  const pathname = useLocation({ select: (l) => l.pathname })
  const page = adminPageOf(pathname)
  const group = adminGroupOf(page)
  const waiting = useWaiting()
  const groups = adminGroups(useMock().content === 'public')
  return (
    <>
      <nav aria-label="Editors" className="-mx-5 -mt-8 mb-8 border-b-2 border-ink sm:-mx-8">
        <div className="flex items-end gap-0.5 bg-editor-deep px-3 pt-2 sm:gap-2 sm:px-8">
          <Link to="/admin" className="editor-tag mr-2 mb-2.5 hidden sm:inline-flex">
            Editors
          </Link>
          {groups.map((g) => (
            <Link
              key={g.id}
              to={g.pages[0].to}
              className={`flex min-h-11 items-center gap-1.5 rounded-t-xl border-2 border-b-0 px-2 text-sm leading-tight font-bold sm:px-4 sm:text-[15px] ${g === group ? 'border-ink bg-editor' : 'border-transparent hover:underline'}`}
              aria-current={g === group ? 'true' : undefined}
            >
              {g.name}
              {g.id === 'review' && !!waiting && <Count>{waiting}</Count>}
            </Link>
          ))}
        </div>
        {group && group.pages.length > 1 && (
          <div className="flex flex-wrap gap-1 bg-editor px-3 py-1.5 sm:px-8">
            {group.pages.map((p) => (
              <PageLink key={p.to} page={p} current={p === page} className="flex min-h-9 items-center gap-2 rounded-full px-3 text-sm font-semibold" />
            ))}
          </div>
        )}
      </nav>
      {children}
    </>
  )
}

// Above the form for a question or a roster, when those are not among the editors' pages.
function EditingBand({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="editor-band min-h-12">
        <span className="editor-tag">Editing</span>
        <span className="pl-2">Shown to editors only</span>
      </div>
      {children}
    </>
  )
}

const SHELLS: Record<Mock['nav'], ComponentType<{ children: ReactNode }>> = { sidebar: SidebarShell, bar: BarShell }

export function AdminShell({ children }: { children: ReactNode }) {
  const { nav, content } = useMock()
  const group = adminGroupOf(adminPageOf(useLocation({ select: (l) => l.pathname })))
  const Shell = content === 'public' && group?.id === 'content' ? EditingBand : SHELLS[nav]
  return <Shell>{children}</Shell>
}

const CHOICES = [
  { change: { nav: 'sidebar' }, label: 'Sidebar' },
  { change: { nav: 'bar' }, label: 'Bar' },
  { change: { content: 'editors' }, label: 'Content under Editors' },
  { change: { content: 'public' }, label: 'Content public' },
] as const satisfies { change: Partial<Mock>; label: string }[]

// Only in the mock-ups: changes the arrangement and stays on the page.
export function MockSwitch() {
  const mock = useMock()
  return (
    <div data-mock-switch className="fixed right-3 bottom-3 z-40 flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center gap-1 rounded-2xl border-2 border-ink bg-mixed p-1 text-xs font-bold shadow-hard-md">
      <span className="px-2">Mock-up</span>
      {CHOICES.map(({ change, label }) => {
        const chosen = Object.entries(change).every(([key, value]) => mock[key as keyof Mock] === value)
        return (
          <button key={label} type="button" aria-pressed={chosen} className={`min-h-9 cursor-pointer rounded-full px-3 ${chosen ? 'bg-ink text-paper' : ''}`} onClick={() => setMock(change)}>
            {label}
          </button>
        )
      })}
    </div>
  )
}
