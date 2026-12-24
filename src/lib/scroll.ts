import type { MouseEvent } from 'react'

// The router keeps the scroll position on a click on a link to the address the page is already at.
export function scrollToStart(e: MouseEvent<HTMLAnchorElement>) {
  const { href, hash } = e.currentTarget
  if (href !== window.location.href || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  const start = document.getElementById(hash.slice(1)) ?? document.documentElement
  start.scrollIntoView()
}
