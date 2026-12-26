import type { FileRouteTypes } from '../routeTree.gen.ts'

type Address = FileRouteTypes['to']

// `alsoHolds` names the other routes that belong to a page, each with everything under it.
export type EditorsPage = { to: Address; name: string; about: string; alsoHolds?: Address[] }
export type EditorsGroup = { name: string | null; pages: EditorsPage[] }

// Every page of the editors' area, in the order the sidebar and /editors show them.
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
  {
    name: 'Content',
    pages: [
      { to: '/editors/questions', name: 'Questions', about: 'Questions with their measures and asks, and which are in the news.', alsoHolds: ['/questions/new', '/q/$slug/edit', '/q/$slug/past'] },
      { to: '/editors/bodies', name: 'Rosters', about: 'Each body’s seats, offices, parties and blocs.', alsoHolds: ['/editors/seats/$seatId', '/editors/offices/new', '/editors/offices/$officeId', '/editors/holdings/$holdingId', '/editors/blocs/$blocId'] },
      { to: '/editors/people', name: 'People on file', about: 'Everyone who holds, held or is running for a seat.', alsoHolds: ['/editors/roles/new', '/editors/roles/$roleId'] },
    ],
  },
]

// The page a route belongs to, by the route's full path, such as `/editors/seats/$seatId`.
export const editorsPageOf = (routePath: string): EditorsPage | undefined =>
  EDITORS_GROUPS.flatMap((g) => g.pages).find((page) => [page.to, ...(page.alsoHolds ?? [])].some((held) => `${routePath}/`.startsWith(`${held}/`)))
