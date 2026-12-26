// Every page of the editors' area, in the groups the navigation and /admin show them in.
export type AdminPage = { to: string; name: string; about: string; planned?: true; outside?: true }
export type AdminGroup = { id: 'review' | 'accounts' | 'content' | 'settings'; name: string; pages: AdminPage[] }

const GROUPS: AdminGroup[] = [
  {
    id: 'review',
    name: 'Review',
    pages: [{ to: '/news/review', name: 'Review queue', about: 'Reports waiting for a decision.', outside: true }],
  },
  {
    id: 'accounts',
    name: 'People and partners',
    pages: [
      { to: '/admin/accounts', name: 'Accounts', about: 'Who has signed in, their role, invitations, agents and their keys.' },
      { to: '/admin/trust', name: 'Trust', about: 'How far each kind of contributor is trusted, and what publishes a report.', planned: true },
      { to: '/admin/partners', name: 'Partner sites', about: 'Other sites this one is connected to, and the keys each holds.', planned: true },
    ],
  },
  {
    id: 'content',
    name: 'Content',
    pages: [
      { to: '/admin/questions', name: 'Questions', about: 'Questions, their measures and asks, and which are in the news.' },
      { to: '/admin/bodies', name: 'Rosters', about: 'Each body’s seats, offices, parties and their colours, and blocs.' },
      { to: '/admin/people', name: 'People on file', about: 'Everyone who holds, held or is running for a seat.' },
    ],
  },
  {
    id: 'settings',
    name: 'Settings',
    pages: [
      { to: '/admin/site', name: 'Site', about: 'Name, time zone, date style and contact.' },
      { to: '/admin/news-reader', name: 'News reader', about: 'How often it searches, and how strictly it keeps quotes.' },
      { to: '/admin/news-runs', name: 'Search runs', about: 'Every run of the news search.' },
      { to: '/start', name: 'Getting started', about: 'The stages of setting a site up.', outside: true },
    ],
  },
]

export const adminGroups = (contentIsPublic: boolean) => GROUPS.filter((g) => !contentIsPublic || g.id !== 'content')

const CONTENT = [
  [/^\/(questions\/new|q\/[^/]+\/(edit|past))\b/, '/admin/questions'],
  [/^\/admin\/(seats|offices|holdings|blocs)\b/, '/admin/bodies'],
  [/^\/admin\/roles\b/, '/admin/people'],
] as const

// The page an address belongs under, wherever the address is.
export function adminPageOf(pathname: string): AdminPage | undefined {
  const to = CONTENT.find(([pattern]) => pattern.test(pathname))?.[1] ?? pathname
  return GROUPS.flatMap((g) => g.pages).find((p) => to === p.to || to.startsWith(`${p.to}/`))
}
export const adminGroupOf = (page: AdminPage | undefined) => GROUPS.find((g) => page && g.pages.includes(page))
