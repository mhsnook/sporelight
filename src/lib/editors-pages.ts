import type { FileRouteTypes } from '../routeTree.gen.ts'

export type Address = FileRouteTypes['to']

export type EditorsPage = { to: Address; name: string; about: string }
export type EditorsGroup = { name: string | null; pages: EditorsPage[] }

// Every page of the editors' area, in the order the sidebar and /editors show them.
// The forms for questions, rosters and people are not among them: `EDITORS_FORMS` in src/lib/editors-forms.ts lists those.
// It decides what is shown and protects nothing: the layout route `_editor` checks the role, and the sync room and the Worker check every read and write.
export const EDITORS_GROUPS: EditorsGroup[] = [
  { name: null, pages: [{ to: '/news/review', name: 'Review queue', about: 'Reports waiting for a decision.' }] },
  {
    name: 'People and partners',
    pages: [{ to: '/editors/accounts', name: 'Accounts', about: 'Who has signed in, their roles, and what each account has posted.' }],
  },
  {
    name: 'Settings',
    pages: [
      { to: '/editors/site', name: 'Site', about: 'Time zone, date style, contact and connections.' },
      { to: '/editors/news-reader', name: 'News reader', about: 'How often it searches, and how strictly it keeps quotes.' },
      { to: '/editors/news-runs', name: 'Search runs', about: 'Every run of the news search.' },
      { to: '/start', name: 'Getting started', about: 'What the site needs before it can follow a question.' },
    ],
  },
]

// Whether a route is this address or under it, both as the router writes them, such as `/editors/seats/$seatId`.
export const isAtOrUnder = (routePath: string, address: Address) => `${routePath}/`.startsWith(`${address}/`)

// The page a route belongs to, by the route's full path.
export const editorsPageOf = (routePath: string): EditorsPage | undefined => EDITORS_GROUPS.flatMap((g) => g.pages).find((page) => isAtOrUnder(routePath, page.to))
