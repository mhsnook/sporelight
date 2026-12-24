import { useEffect, useState, type MouseEvent } from 'react'

// The router keeps the scroll position on a click on a link to the address the page is already at.
export function scrollToStart(e: MouseEvent<HTMLAnchorElement>) {
  const { href, hash } = e.currentTarget
  if (href !== window.location.href || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  const start = document.getElementById(hash.slice(1)) ?? document.documentElement
  start.scrollIntoView()
}

// Which of a page's sections the reader is in: the last one to have started
// above a line 15% down the window, or the first before any has. Takes the ids
// in page order, in an array that does not change between renders.
export function useCurrentSection<Id extends string>(ids: readonly Id[]): Id {
  const [current, setCurrent] = useState(ids[0])
  useEffect(() => {
    const started = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting) started.add(target.id)
          else started.delete(target.id)
        }
        setCurrent(ids.findLast((id) => started.has(id)) ?? ids[0])
      },
      // The area watched has no top edge, so a section a jump carries straight past the window still counts as started.
      { rootMargin: '1000000px 0px -85% 0px' },
    )
    for (const id of ids) observer.observe(document.getElementById(id)!)
    return () => observer.disconnect()
  }, [ids])
  return current
}
