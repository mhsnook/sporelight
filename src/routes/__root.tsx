import { HeadContent, Link, Outlet, createRootRoute, retainSearchParams, useLocation, useMatches } from '@tanstack/react-router'
import { useState } from 'react'
import { TrackerProvider, useDates, useTracker } from '../lib/tracker.tsx'
import { dayIn, isCalendarDay } from '../../shared/schema.ts'
import { useIsEditor } from '../lib/auth.ts'
import { scrollToStart } from '../lib/scroll.ts'
import { Logo } from '../components/bits.tsx'
import { NameDialog } from '../components/NameDialog.tsx'
import { StartLink } from '../components/StartLink.tsx'
import { SignIn, SignInDialog } from '../components/SignIn.tsx'

// `as` is the day every body is viewed on, and `body` the one a question put
// to several is viewed through. Both are kept across links, so a reader stays
// in the view they chose until they switch back.
export type SiteSearch = { as?: string; body?: string }

export const Route = createRootRoute({
  component: Root,
  head: () => ({ meta: [{ title: 'Sporelight' }] }),
  validateSearch: (s: Record<string, unknown>): SiteSearch => ({
    as: typeof s.as === 'string' && isCalendarDay(s.as) ? s.as : undefined,
    body: typeof s.body === 'string' && s.body ? s.body : undefined,
  }),
  search: { middlewares: [retainSearchParams(['as', 'body'])] },
})

function NavLinks({ className, onNavigate }: { className: string; onNavigate?: () => void }) {
  const editor = useIsEditor()
  // An editor's two links leave no room for these beside them on a narrower window. The menu has every link.
  const homeSection = `${className} ${editor ? 'lg:max-xl:hidden' : ''}`
  return (
    <>
      <Link to="/questions" className={className} onClick={onNavigate}>
        Questions
      </Link>
      <Link to="/news" activeOptions={{ exact: true }} className={className} onClick={onNavigate}>
        News
      </Link>
      <Link to="/" hash="how" className={homeSection} activeProps={{}} onClick={onNavigate}>
        How it works
      </Link>
      <Link to="/" hash="own" className={homeSection} activeProps={{}} onClick={onNavigate}>
        Run your own
      </Link>
      {editor && (
        <>
          <StartLink className={className} onNavigate={onNavigate} />
          <Link to="/admin" className={`${className} nav-editor bg-editor lg:border-2 lg:border-ink`} onClick={onNavigate}>
            Admin
          </Link>
        </>
      )}
    </>
  )
}

function Header() {
  const [menuOpen, setMenuOpen] = useState(false)
  // Setting up a new site is the whole page, with nothing to navigate to yet.
  const settingUp = useLocation({ select: (l) => l.pathname === '/setup' })
  return (
    <header className="-mx-5 border-b-2 border-ink px-5 sm:-mx-8 sm:px-8">
      <div className="flex items-center justify-between gap-4 py-4 sm:py-6">
        <Link to="/" className="flex items-center gap-2.5 sm:gap-3" onClick={() => setMenuOpen(false)}>
          <Logo />
          <span className="font-display text-xl font-black sm:text-2xl">Sporelight</span>
        </Link>
        {!settingUp && (
          <>
        <nav className="hidden items-center gap-1 text-[15px] font-semibold lg:flex">
          <NavLinks className="rounded-full px-3.5 py-2 hover:text-accent [&.active]:bg-ink [&.active]:text-paper" />
          <SignIn className="rounded-full px-3.5 py-2 hover:text-accent" />
        </nav>
        <button type="button" className="btn px-3 text-sm font-bold shadow-none lg:hidden" aria-expanded={menuOpen} aria-controls="menu" onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? 'Close' : 'Menu'}
        </button>
          </>
        )}
      </div>
      {menuOpen && (
        <nav id="menu" className="flex flex-col pb-3 text-lg font-bold lg:hidden">
          <NavLinks className="flex min-h-11 items-center border-t-2 border-dashed border-line [&.active]:text-accent" onNavigate={() => setMenuOpen(false)} />
          <div className="flex min-h-11 items-center border-t-2 border-dashed border-line">
            <SignIn className="font-bold" />
          </div>
        </nav>
      )}
    </header>
  )
}

// `as` rides along on every link, including to pages with no control for it,
// so the day being viewed is always said here with a way back.
function ViewedDay({ day }: { day: string }) {
  const { formatDate } = useDates()
  const today = dayIn(useTracker().timeZone)
  if (day === today) return null
  return (
    <p role="status" className="-mx-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b-2 border-ink bg-mixed px-5 py-2 text-sm font-semibold sm:-mx-8 sm:px-8">
      <span>
        Viewing {formatDate(day)}. Seats, key roles and closing dates are {day > today ? 'as expected' : 'as they stood'} on that day.
      </span>
      <Link to="." search={(prev) => ({ ...prev, as: undefined })} replace className="link font-bold">
        Back to today
      </Link>
    </p>
  )
}

// Always as of today: what an editor publishes goes on the record now, and the stages of /start are what is to do now.
const TODAYS_PAGES = new Set<string>(['/_editor/news/review', '/_editor/news/review_/other', '/_editor/q/$slug/review', '/start'])

function Root() {
  const { as: asked } = Route.useSearch()
  const isToday = useMatches({ select: (matches) => matches.some((m) => TODAYS_PAGES.has(m.routeId)) })
  const as = isToday ? undefined : asked
  return (
    <TrackerProvider asOf={as}>
      <HeadContent />
      <div className="mx-auto flex min-h-dvh max-w-[1200px] flex-col px-5 sm:px-8">
        <Header />
        <SignInDialog />
        <NameDialog />
        {as && <ViewedDay day={as} />}
        <main className="flex-1 py-8">
          <Outlet />
        </main>
        <footer className="-mx-5 mt-10 flex flex-wrap justify-between gap-2 border-t-2 border-ink px-5 py-5 text-[15px] sm:-mx-8 sm:px-8">
          <span className="flex gap-4">
            <Link to="/about" className="link" onClick={scrollToStart}>
              About and method
            </Link>
            <Link to="/about" hash="privacy" className="link" onClick={scrollToStart}>
              Privacy
            </Link>
          </span>
          <span className="tag">Open source · MIT licence</span>
        </footer>
      </div>
    </TrackerProvider>
  )
}
