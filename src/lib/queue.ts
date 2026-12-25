import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useLiveQuery } from '@tanstack/react-db'
import type { Proposal } from '../../shared/schema.ts'
import { useSession } from './auth.ts'
import { groupBy } from './build-tracker.ts'
import { claimOf } from './claims.ts'
import { db } from './db.ts'
import { askedOf, readingsIn } from './member-review.ts'
import { editorsQueue, membersQueue, tallyQueue } from './queue-filter.ts'
import { proposalIsAcross } from './review-form.ts'
import type { Unsaved } from './review-sender.ts'
import { reviewSender } from './review.ts'
import { useTracker } from './tracker.tsx'

const partition = <T>(rows: T[], test: (row: T) => boolean): [T[], T[]] => [rows.filter(test), rows.filter((r) => !test(r))]

// Every proposal on file, sorted into what is waiting for the person signed in and what has been reviewed.
// Only for pages under a layout that renders them for someone signed in.
export function useQueue() {
  const { tracker, isReady } = useTracker()
  const session = useSession()
  const personId = session.id!
  const isEditor = session.role === 'editor'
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
  const { pending, reviewed, reviewedAt, acrossIds } = useMemo(() => {
    const waiting = proposals.data.filter((p) => p.status === 'pending')
    const acrossIds = new Set(waiting.filter((p) => proposalIsAcross(tracker, claimsOf(p))).map((p) => p.id))
    waiting.sort((a, b) => Number(acrossIds.has(b.id)) - Number(acrossIds.has(a.id)) || a.created_at.localeCompare(b.created_at))
    return { acrossIds, ...(isEditor ? editorsQueue(proposals.data, waiting, personId) : membersQueue(tracker, proposals.data, waiting, itemsOf, personId)) }
  }, [proposals.data, claimsOf, itemsOf, tracker, isEditor, personId])
  const tallies = useMemo(() => tallyQueue(tracker, pending, itemsOf, new Date()), [tracker, pending, itemsOf])
  // A failed write is rolled back, which returns its proposal to the queue, unless another editor has reviewed it.
  const { unsaved, reviewedFirst, notAsked, savedAfterAll } = useMemo(() => {
    // The room's answer can be lost after it has saved a member's readings, which leaves the card on their list.
    const isSaved = ({ proposalId, work }: Unsaved) => {
      if (!('answers' in work)) return false
      const asked = askedOf(tracker, itemsOf(proposalId), personId)
      const { readings, missing } = readingsIn(tracker, asked, work.answers, personId)
      return asked.length > 0 && readings.length === 0 && !missing
    }
    const [savedAfterAll, mine] = partition(allUnsaved.filter((c) => c.sentBy === personId), isSaved)
    const isIn = (rows: Proposal[]) => (c: Unsaved) => rows.some((p) => p.id === c.proposalId)
    const isSettled = isIn(proposals.data.filter((p) => p.status !== 'pending' && p.reviewed_by !== personId))
    // A member can change a reading on a card they are done with, so theirs can be on either list.
    const canSendAgain = isIn(isEditor ? pending : [...pending, ...reviewed])
    const [unsaved, over] = partition(mine, canSendAgain)
    const [reviewedFirst, rest] = partition(over, isSettled)
    // The room refuses a member's reading once its question takes no more, and then the card asks them nothing.
    return { unsaved, reviewedFirst, notAsked: isEditor ? [] : rest, savedAfterAll }
  }, [allUnsaved, personId, isEditor, pending, reviewed, proposals.data, tracker, itemsOf])
  useEffect(() => savedAfterAll.forEach((c) => reviewSender.forget(c.proposalId)), [savedAfterAll])

  return { tracker, personId, isEditor, isReady: isReady && proposals.isReady && allItems.isReady, pending, reviewed, reviewedAt, acrossIds, itemsOf, claimsOf, tallies, allUnsaved, unsaved, reviewedFirst, notAsked }
}

export type Queue = ReturnType<typeof useQueue>
