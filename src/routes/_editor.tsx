import { Link, Outlet, createFileRoute, retainSearchParams, useLocation } from '@tanstack/react-router'
import { openSignIn } from '../components/SignIn.tsx'
import { useSession } from '../lib/auth.ts'
import { useSyncGeneration } from '../lib/db.ts'
import { scrollToStart } from '../lib/scroll.ts'
import { useSetupCheck } from '../lib/setup.ts'

// Every route under this layout is for editors only, whatever its address.
export const Route = createFileRoute('/_editor')({
  component: Editor,
  // Set by the links on /start, to the slug of the question chosen there or to nothing when there is none.
  // It is kept from one of these pages to the next, so it outlasts saving a form.
  validateSearch: (s: Record<string, unknown>): { start?: string } => ({ start: typeof s.start === 'string' ? s.start : undefined }),
  search: { middlewares: [retainSearchParams(['start'])] },
})

function sectionOf(pathname: string, hash: string) {
  if (/^\/(news|q\/[^/]+\/review)\b/.test(pathname)) return 'Review'
  if (/^\/admin\/(bodies|seats|offices|holdings)\b/.test(pathname)) return 'Bodies'
  if (/^\/admin\/(people|roles)\b/.test(pathname) || hash === 'people') return 'People'
  if (pathname.startsWith('/admin')) return 'Admin'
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

function BackToStart() {
  const { start } = Route.useSearch()
  if (start === undefined) return null
  return (
    <p className="mb-6">
      <Link to="/start" search={{ question: start || undefined }} className="link text-sm font-semibold">
        Back to getting started
      </Link>
    </p>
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
        <BackToStart />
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
