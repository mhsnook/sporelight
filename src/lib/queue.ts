import { useMemo, useSyncExternalStore } from 'react'
import { useLiveQuery } from '@tanstack/react-db'
import type { Proposal } from '../../shared/schema.ts'
import { useSession } from './auth.ts'
import { groupBy } from './build-tracker.ts'
import { claimOf } from './claims.ts'
import { db } from './db.ts'
import { tallyQueue } from './queue-filter.ts'
import { proposalIsAcross } from './review-form.ts'
import type { Unsaved } from './review-sender.ts'
import { reviewSender } from './review.ts'
import { useTracker } from './tracker.tsx'

// Every proposal on file, sorted into what is waiting and what has been reviewed.
// Only for pages under the editor layout, which renders them for a signed-in editor.
export function useQueue() {
  const { tracker, isReady } = useTracker()
  const personId = useSession().id!
  const proposals = useLiveQuery((q) => q.from({ row: db.proposals }))
  const allItems = useLiveQuery((q) => q.from({ row: db.proposal_items }))
  const allUnsaved = useSyncExternalStore(reviewSender.subscribe, reviewSender.unsaved)

  const itemsByProposal = useMemo(() => {
    const grouped = groupBy(allItems.data, (i) => i.proposal_id)
    for (const items of grouped.values()) items.sort((a, b) => a.sort - b.sort)
    return grouped
  }, [allItems.data])
  const { itemsOf, claimsOf } = useMemo(() => {
    const itemsOf = (proposalId: string) => itemsByProposal.get(proposalId) ?? []
    return { itemsOf, claimsOf: (proposal: Proposal) => itemsOf(proposal.id).map((item) => claimOf(tracker, proposal, item)) }
  }, [itemsByProposal, tracker])
  // Proposals with a claim across from a position editors set. Those are checked first.
  const { pending, reviewed, acrossIds } = useMemo(() => {
    const waiting = proposals.data.filter((p) => p.status === 'pending')
    const acrossIds = new Set(waiting.filter((p) => proposalIsAcross(tracker, claimsOf(p))).map((p) => p.id))
    return {
      acrossIds,
      pending: waiting.sort((a, b) => Number(acrossIds.has(b.id)) - Number(acrossIds.has(a.id)) || a.created_at.localeCompare(b.created_at)),
      reviewed: proposals.data.filter((p) => p.status !== 'pending').sort((a, b) => (b.reviewed_at ?? '').localeCompare(a.reviewed_at ?? '')),
    }
  }, [proposals.data, claimsOf, tracker])
  const tallies = useMemo(() => tallyQueue(tracker, pending, itemsOf, new Date()), [tracker, pending, itemsOf])
  // A failed write is rolled back, which returns its proposal to the queue, unless another editor has reviewed it.
  const { unsaved, reviewedFirst } = useMemo(() => {
    const mine = allUnsaved.filter((c) => c.sentBy === personId)
    const isIn = (rows: Proposal[]) => (c: Unsaved) => rows.some((p) => p.id === c.proposalId)
    return { unsaved: mine.filter(isIn(pending)), reviewedFirst: mine.filter(isIn(reviewed.filter((p) => p.reviewed_by !== personId))) }
  }, [allUnsaved, personId, pending, reviewed])

  return { tracker, personId, isReady: isReady && proposals.isReady && allItems.isReady, pending, reviewed, acrossIds, itemsOf, claimsOf, tallies, allUnsaved, unsaved, reviewedFirst }
}

export type Queue = ReturnType<typeof useQueue>
