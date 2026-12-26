import { redirect, type ParsedLocation } from '@tanstack/react-router'

// In any letter case, as the router matches them: an address given back unchanged would redirect to itself.
const MOVED: [RegExp, string][] = [
  [/^\/admin(?=\/|$)/i, '/editors'],
  [/^\/news\/reader$/i, '/editors/news-reader'],
  [/^\/news\/runs$/i, '/editors/news-runs'],
]

// Where a page of the editors' area is now, from the address it had before, with its search values and hash.
export function movedAddress(href: string): string {
  const [, before, searchAndHash] = /^([^?#]*?)\/?((?:[?#].*)?)$/.exec(href)!
  const now = MOVED.reduce((path, [from, to]) => path.replace(from, to), before)
  // The people were a section of /admin.
  return (now === '/editors' && searchAndHash.endsWith('#people') ? '/editors/people' : now) + searchAndHash
}

// For the `beforeLoad` of a route left at an old address.
export function redirectToMoved({ location }: { location: ParsedLocation }): never {
  throw redirect({ href: movedAddress(location.href), replace: true })
}
