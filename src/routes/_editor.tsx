import { Link, Outlet, createFileRoute, useLocation } from '@tanstack/react-router'
import type { MouseEvent } from 'react'
import { openSignIn } from '../components/SignIn.tsx'
import { useSession } from '../lib/auth.ts'
import { useSyncGeneration } from '../lib/db.ts'
import { useSetupCheck } from '../lib/setup.ts'

// Every route under this layout is for editors only, whatever its address.
export const Route = createFileRoute('/_editor')({ component: Editor })

function sectionOf(pathname: string, hash: string) {
  if (pathname.startsWith('/news/')) return 'Review'
  if (/^\/admin\/(bodies|seats|offices|holdings)\b/.test(pathname)) return 'Bodies'
  if (/^\/admin\/(people|roles)\b/.test(pathname) || hash === 'people') return 'People'
  if (pathname.startsWith('/admin')) return 'Admin'
}

// The router keeps the scroll position on a click on a link to the address the page is already at.
function scrollToStart(e: MouseEvent<HTMLAnchorElement>) {
  const { href, hash } = e.currentTarget
  if (href !== window.location.href || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  const start = document.getElementById(hash.slice(1)) ?? document.documentElement
  start.scrollIntoView()
}

function EditorNav() {
  const section = useLocation({ select: (l) => sectionOf(l.pathname, l.hash) })
  const linkTo = (name: string) => ({
    className: `flex min-h-9 items-center rounded-full px-2 sm:px-3 ${section === name ? 'bg-ink text-paper' : 'hover:underline'}`,
    'aria-current': section === name ? ('page' as const) : undefined,
    // Without these the router marks both links to /admin as current on every page under it.
    activeOptions: { exact: true, includeHash: true },
    onClick: scrollToStart,
  })
  return (
    <nav aria-label="Editors" className="editor-band">
      <span className="editor-tag mr-2 hidden sm:inline-flex">Editors</span>
      <Link to="/news/review" {...linkTo('Review')}>
        Review
      </Link>
      <Link to="/admin/bodies" {...linkTo('Bodies')}>
        Bodies
      </Link>
      <Link to="/admin" hash="people" {...linkTo('People')}>
        People
      </Link>
      <Link to="/admin" {...linkTo('Admin')}>
        Admin
      </Link>
    </nav>
  )
}

function Editor() {
  const { id, role, isPending } = useSession()
  // These pages read tables only signed-in people are sent, which start over after a reset.
  const generation = useSyncGeneration()
  if (isPending) return null
  if (role === 'editor')
    return (
      <>
        <EditorNav />
        <Outlet key={generation} />
      </>
    )
  return (
    <div className="card mx-auto mt-8 max-w-md space-y-4 p-6">
      <h1 className="text-[28px] font-black">Editors only</h1>
      {id ? (
        <p>This page is for editors. An editor can make you one from the admin page.</p>
      ) : (
        <>
          <p>This page is for editors. Sign in to open it.</p>
          <button type="button" className="btn btn-primary" onClick={() => openSignIn()}>
            Sign in
          </button>
        </>
      )}
      <FirstEditorLink />
    </div>
  )
}

function FirstEditorLink() {
  const { check } = useSetupCheck()
  if (check !== 'needed') return null
  return (
    <p className="text-sm text-faint">
      This site has no editor yet. <Link to="/setup" className="link">Make the first editor</Link>.
    </p>
  )
}
