import { useMemo } from 'react'
import { useLiveQuery } from '@tanstack/react-db'
import { usePeople, useSession } from './auth.ts'
import { db } from './db.ts'
import { startOf, type News, type Proposals, type Start } from './start.ts'
import { useTracker } from './tracker.tsx'

// An editor's stages, or undefined until every row has arrived. The news reader's is undefined while `news` is left out.
export function useStart({ news, proposals, asked }: { news?: News; proposals: Proposals | undefined; asked?: string }): Start | undefined {
  const { id } = useSession()
  const { tracker, isReady } = useTracker()
  const people = usePeople()
  const synced = isReady && people.isReady
  return useMemo(
    () => (synced && id && proposals ? startOf({ tracker, me: id, people: people.byId.values(), proposals, news, asked }) : undefined),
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
