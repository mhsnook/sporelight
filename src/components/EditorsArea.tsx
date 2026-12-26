import { Link, useMatches, useParams, useSearch } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'
import { Collapsible } from '@base-ui/react/collapsible'
import { editorsFormOf } from '../lib/editors-forms.ts'
import { EDITORS_PAGES, editorsPageOf, type EditorsPage } from '../lib/editors-pages.ts'
import { scrollToStart } from '../lib/scroll.ts'
import { useTracker } from '../lib/tracker.tsx'
import { BackToStart } from './LayoutParts.tsx'
import { DownIcon } from './bits.tsx'

const CURRENT = 'bg-ink text-paper'

// Every page of the area. `onChoose` runs when one is followed.
function PageLinks({ current, onChoose }: { current: EditorsPage | undefined; onChoose?: () => void }) {
  return (
    <ul>
      {EDITORS_PAGES.map((page) => (
        <li key={page.to}>
          <Link
            to={page.to}
            // The router marks a link as current on every address under it, and has no way to mark one for a page held elsewhere.
            activeOptions={{ exact: true }}
            aria-current={page === current ? 'page' : undefined}
            className={`flex min-h-11 items-center rounded-xl px-3 font-semibold lg:min-h-9 lg:text-[15px] ${page === current ? CURRENT : 'hover:bg-editor-deep'}`}
            onClick={(e) => {
              scrollToStart(e)
              onChoose?.()
            }}
          >
            {page.name}
          </Link>
        </li>
      ))}
    </ul>
  )
}

// On a phone, in place of the sidebar: names the page and opens the same list.
function PhoneBar({ current }: { current: EditorsPage | undefined }) {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} render={<nav aria-label="Editors" />} className="editors-bar">
      <div className="flex items-center gap-2 px-5 py-1 sm:px-8">
        <Link to="/editors" activeOptions={{ exact: true }} className="editor-tag shrink-0">
          Editors
        </Link>
        <Collapsible.Trigger className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 pl-1 text-left font-bold">
          <span className="truncate">
            <span className="sr-only">Every page, now on </span>
            {current?.name}
          </span>
          <DownIcon className={`size-5 shrink-0 ${open ? 'rotate-180' : ''}`} />
        </Collapsible.Trigger>
      </div>
      <Collapsible.Panel className="max-h-[70dvh] overflow-y-auto border-t-2 border-ink bg-editor px-2 py-4 sm:px-5">
        <PageLinks current={current} onChoose={() => setOpen(false)} />
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}

// The editors' pages beside a sidebar that lists them. On a phone the list is /editors itself, and each page under it has a bar.
export function EditorsArea({ children }: { children: ReactNode }) {
  const routePath = useMatches({ select: (matches) => matches.at(-1)?.fullPath ?? '' })
  const isList = routePath === '/editors/'
  const current = editorsPageOf(routePath)
  return (
    <div className="lg:-my-8 lg:-ml-8 lg:grid lg:min-h-[calc(100dvh-10rem)] lg:grid-cols-[232px_minmax(0,1fr)]">
      <nav aria-label="Editors" className="hidden border-r-2 border-ink bg-editor lg:block">
        <div className="sticky top-0 max-h-dvh space-y-5 overflow-y-auto px-3 py-7">
          <Link to="/editors" activeOptions={{ exact: true }} aria-current={isList ? 'page' : undefined} className={`editor-tag ml-2 ${isList ? `${CURRENT} before:bg-paper!` : ''}`}>
            Editors
          </Link>
          <PageLinks current={current} />
        </div>
      </nav>
      {!isList && <PhoneBar current={current} />}
      {/* What is in the pages is laid out by this width, which the sidebar takes from. */}
      <div className="@container min-w-0 lg:py-8 lg:pl-8">
        <BackToStart />
        {children}
      </div>
    </div>
  )
}

// A form for a question, a body or a person. It has no sidebar: editors open it from the public page that shows what it changes, and the bar leads back there.
export function FormFrame({ children }: { children: ReactNode }) {
  const { tracker, isReady } = useTracker()
  const routePath = useMatches({ select: (matches) => matches.at(-1)?.fullPath ?? '' })
  const inSearch = useSearch({ strict: false })
  const inPath = useParams({ strict: false })
  const publicPage = isReady ? editorsFormOf(routePath)?.from(tracker, { ...inSearch, ...inPath }) : undefined
  return (
    <>
      <div className="-mx-5 -mt-8 mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 border-b-2 border-ink bg-editor-deep px-5 py-2 text-sm sm:-mx-8 sm:px-8">
        <Link to="/editors" className="editor-tag">
          Editors
        </Link>
        <span>This page is for editors only.</span>
        {publicPage && (
          <Link to={publicPage.to} params={{ slug: 'slug' in publicPage ? publicPage.slug : '' }} className="link font-semibold">
            Public page: {publicPage.name}
          </Link>
        )}
      </div>
      <div className="@container">
        <BackToStart />
        {children}
      </div>
    </>
  )
}

// The top of a page in the area. `children` are its buttons.
export function EditorsHead({ title, count, about, children }: { title: string; count?: ReactNode; about?: ReactNode; children?: ReactNode }) {
  return (
    <header className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="h-page">
          {title} {count !== undefined && <span className="inline-block text-2xl font-extrabold text-faint">{count}</span>}
        </h1>
        {children}
      </div>
      {about && <p className="max-w-3xl text-muted">{about}</p>}
    </header>
  )
}
