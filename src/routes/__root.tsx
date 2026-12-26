import { HeadContent, Link, Outlet, createRootRoute, retainSearchParams, useLocation, useMatches } from '@tanstack/react-router'
import { useState } from 'react'
import { TrackerProvider, useDates, useTracker } from '../lib/tracker.tsx'
import { dayIn, isCalendarDay } from '../../shared/schema.ts'
import { scrollToStart } from '../lib/scroll.ts'
import { Logo } from '../components/bits.tsx'
import { AccountMenu } from '../components/AccountMenu.tsx'
import { NameDialog } from '../components/NameDialog.tsx'
import { SignInDialog } from '../components/SignIn.tsx'
import { useSession, wasSignedIn } from '../lib/auth.ts'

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

const SITE_LINK = 'flex min-h-11 items-center rounded-full px-2 hover:text-accent sm:px-3.5 [&.active]:bg-ink [&.active]:text-paper'

// The same links at every width, on a row of their own on a phone. Reviews is there for anyone signed in, and what else depends on who that is is in the account menu.
function Header() {
  const { id, isPending } = useSession()
  // Its place is kept while the session is read, so the other links do not move under the pointer.
  const holdsReviews = !id && isPending && wasSignedIn()
  // Setting up a new site is the whole page, with nothing to navigate to yet.
  const settingUp = useLocation({ select: (l) => l.pathname === '/setup' })
  return (
    <header className="-mx-5 border-b-2 border-ink px-5 sm:-mx-8 sm:px-8">
      <div className="flex flex-wrap items-center gap-x-4 pt-4 pb-2 md:gap-x-8 md:py-5">
        <Link to="/" className="flex min-h-11 items-center gap-2.5 sm:gap-3">
          <Logo />
          <span className="font-display text-xl font-black sm:text-2xl">Sporelight</span>
        </Link>
        {!settingUp && (
          <>
            <nav aria-label="Site" className="order-last -mx-2 mt-1 flex w-full gap-1 text-[15px] font-semibold sm:-mx-3.5 md:order-none md:mx-0 md:mt-0 md:w-auto">
              {(id || holdsReviews) && (
                <Link to="/news/review" className={`${SITE_LINK} ${holdsReviews ? 'invisible' : ''}`}>
                  Reviews
                </Link>
              )}
              <Link to="/questions" className={SITE_LINK}>
                Questions
              </Link>
              <Link to="/news" activeOptions={{ exact: true }} className={SITE_LINK}>
                News
              </Link>
              <Link to="/about" className={SITE_LINK} onClick={scrollToStart}>
                About
              </Link>
            </nav>
            {/* Takes what is left of the row, so a long name is cut short and does not start a row of its own. */}
            <div className="flex min-w-0 flex-1 justify-end">
              <AccountMenu />
            </div>
          </>
        )}
      </div>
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
const TODAYS_PAGES = new Set<string>(['/_reviewer/news/review', '/_reviewer/news/review_/other', '/_reviewer/q/$slug/review', '/start'])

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
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <Link to="/about" className="link" onClick={scrollToStart}>
              About and method
            </Link>
            <Link to="/about" hash="privacy" className="link" onClick={scrollToStart}>
              Privacy
            </Link>
            <Link to="/" hash="how" className="link" onClick={scrollToStart}>
              How it works
            </Link>
            <Link to="/" hash="own" className="link" onClick={scrollToStart}>
              Run your own
            </Link>
          </span>
          <span className="tag">Open source · MIT licence</span>
        </footer>
      </div>
    </TrackerProvider>
  )
}
