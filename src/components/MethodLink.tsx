import { Link, useLocation } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { scrollToStart } from '../lib/scroll.ts'

export type MethodSection = 'what' | 'positions' | 'footing' | 'reviews' | 'waiting' | 'charts' | 'sources' | 'contribute' | 'agents' | 'privacy'

// A link to /about, or to one section of it.
export function MethodLink({ to, title, className = 'link', children }: { to?: MethodSection; title?: string; className?: string; children: ReactNode }) {
  // The review queue holds an editor's unpublished work in memory, so leaving it in the same tab would lose it.
  const keepsWork = useLocation({ select: (l) => l.pathname === '/news/review' })
  return (
    <Link
      to="/about"
      hash={to}
      title={title}
      target={keepsWork ? '_blank' : undefined}
      className={className}
      // Without these the router marks every one of these links as current on /about.
      activeOptions={{ exact: true, includeHash: true }}
      onClick={scrollToStart}
    >
      {children}
    </Link>
  )
}
