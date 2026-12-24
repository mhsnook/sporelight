const titled = (name: string) => `${name} · Sporelight`

// For a route's `head`, when its title does not depend on any data.
export const headTitle = (name: string) => ({ meta: [{ title: titled(name) }] })

// For a page named after something in the synced collections, which a route's
// `head` runs too early to read. React puts a new title ahead of those already
// in the document, and the browser shows the first, so this wins over the
// route's own until the page is left.
export function PageTitle({ children }: { children: string }) {
  return <title>{titled(children)}</title>
}
