import { useMemo, useSyncExternalStore } from 'react'
import { useLiveQuery } from '@tanstack/react-db'
import { usePeople, useSession } from './auth.ts'
import { db } from './db.ts'
import { startOf, type News, type Proposals, type Start } from './start.ts'
import { useTracker } from './tracker.tsx'

// An editor's stages, or undefined until the public rows have arrived. A stage whose own rows are left out is undefined in it.
export function useStart({ news, proposals, asked }: { news?: News; proposals?: Proposals; asked?: string }): Start | undefined {
  const { id } = useSession()
  const { tracker, isReady } = useTracker()
  const people = usePeople()
  const synced = isReady && people.isReady
  return useMemo(
    () => (synced && id ? startOf({ tracker, me: id, people: people.byId.values(), proposals, news, asked }) : undefined),
    [synced, id, tracker, people.byId, proposals, news, asked],
  )
}

// Every proposal, once they have arrived. Only signed-in people are sent them, so what uses this is keyed on `useSyncGeneration`.
export function useProposals(): Proposals | undefined {
  const rows = useLiveQuery((q) => q.from({ row: db.proposals }))
  const items = useLiveQuery((q) => q.from({ row: db.proposal_items }))
  const synced = rows.isReady && items.isReady
  return useMemo(() => (synced ? { rows: rows.data, items: items.data } : undefined), [synced, rows.data, items.data])
}

// Whether this browser leaves the header's link to /start out.
const HIDDEN = 'sporelight.start-link-hidden'
let hidden = false
try {
  hidden = localStorage.getItem(HIDDEN) === 'yes'
} catch {
  // Without storage the link is shown again on the next page load.
}
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener))

export function hideStartLink(hide: boolean) {
  hidden = hide
  try {
    if (hide) localStorage.setItem(HIDDEN, 'yes')
    else localStorage.removeItem(HIDDEN)
  } catch {
    // As above.
  }
  for (const listener of listeners) listener()
}
export const useStartLinkHidden = () => useSyncExternalStore(subscribe, () => hidden)
