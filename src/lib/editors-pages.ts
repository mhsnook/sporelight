import type { FileRouteTypes } from '../routeTree.gen.ts'

export type Address = FileRouteTypes['to']

export type EditorsPage = { to: Address; name: string; about: string }

// Every page of the editors' area, in the order the sidebar and /editors show them. What editors do to questions, rosters and reports is on the public pages and is not listed here.
// The forms for questions, rosters and people are not among them: `EDITORS_FORMS` in src/lib/editors-forms.ts lists those.
// It decides what is shown and protects nothing: the layout route `_editor` checks the role, and the sync room and the Worker check every read and write.
export const EDITORS_PAGES: EditorsPage[] = [
  { to: '/editors/site', name: 'General', about: 'Time zone, date style, contact and connections.' },
  { to: '/editors/accounts', name: 'Accounts', about: 'Who has signed in, their roles, and what each account has posted.' },
  { to: '/editors/trust', name: 'Trust', about: 'Who can change content.' },
  { to: '/editors/news-reader', name: 'News reader', about: 'How often it searches, how strictly it keeps quotes, and its past searches.' },
  { to: '/editors/search', name: 'Advanced search', about: 'Find a question, a roster or a person, and open its page.' },
]

// Whether a route is this address or under it, both as the router writes them, such as `/editors/seats/$seatId`.
export const isAtOrUnder = (routePath: string, address: Address) => `${routePath}/`.startsWith(`${address}/`)

// The page a route belongs to, by the route's full path.
export const editorsPageOf = (routePath: string): EditorsPage | undefined => EDITORS_PAGES.find((page) => isAtOrUnder(routePath, page.to))
