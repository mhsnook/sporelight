import { redirect, type ParsedLocation } from '@tanstack/react-router'

// In any letter case, as the router matches them: an address given back unchanged would redirect to itself.
// Each is tried on what the ones before it gave, so an address that moved twice is followed to where it is now.
const MOVED: [RegExp, string][] = [
  [/^\/admin(?=\/|$)/i, '/editors'],
  [/^\/news\/reader$/i, '/editors/news-reader'],
  [/^\/(news\/|editors\/news-)runs$/i, '/editors/news-reader?tab=past-searches'],
  [/^\/editors\/(questions|bodies)$/i, '/questions'],
  [/^\/editors\/people$/i, '/people'],
]

// The people were a section of /admin, and the offices held at large one of the list of bodies.
const MOVED_SECTIONS = /^(\/admin.*#people|\/(admin|editors)\/bodies.*#at-large)$/i

// Where a page is now, from the address it had before, with its search values and hash.
export function movedAddress(href: string): string {
  const [, before, searchAndHash] = /^([^?#]*?)\/?((?:[?#].*)?)$/.exec(href)!
  const now = MOVED.reduce((path, [from, to]) => path.replace(from, to), before)
  const page = MOVED_SECTIONS.test(href) && (now === '/editors' || now === '/questions') ? '/people' : now
  return page + (page.includes('?') ? searchAndHash.replace(/^\?/, '&') : searchAndHash)
}

// For the `beforeLoad` of a route left at an old address.
export function redirectToMoved({ location }: { location: ParsedLocation }): never {
  throw redirect({ href: movedAddress(location.href), replace: true })
}
