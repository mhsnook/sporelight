import { useSyncExternalStore } from 'react'
import type { Work } from './review-sender.ts'

// What each editor had on a card they turned away from. It lives outside the
// pages, so it is kept while they go from one question's cards to another's.
let started: Readonly<Record<string, Work>> = {}
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const keyOf = (personId: string, proposalId: string) => `${personId} ${proposalId}`

export function keepStartedWork(personId: string, proposalId: string, work: Work | undefined) {
  const { [keyOf(personId, proposalId)]: _, ...rest } = started
  started = work ? { ...rest, [keyOf(personId, proposalId)]: work } : rest
  listeners.forEach((listener) => listener())
}

export function useStartedWork(personId: string) {
  const all = useSyncExternalStore(subscribe, () => started)
  return (proposalId: string): Work | undefined => all[keyOf(personId, proposalId)]
}
