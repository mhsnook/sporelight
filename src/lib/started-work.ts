import type { Work } from './review-sender.ts'
import { createTabState, useTabState } from './tab-state.ts'

// What each person has changed on cards they have not sent, by person and proposal.
const startedWork = createTabState<Readonly<Record<string, Work>>>({})
const keyOf = (personId: string, proposalId: string) => `${personId} ${proposalId}`

export const keepStartedWork = (personId: string, proposalId: string, work: Work) => startedWork.set({ ...startedWork.get(), [keyOf(personId, proposalId)]: work })

export function forgetStartedWork(personId: string, proposalId: string) {
  const { [keyOf(personId, proposalId)]: _, ...rest } = startedWork.get()
  startedWork.set(rest)
}

export function useStartedWork(personId: string) {
  const all = useTabState(startedWork)
  return (proposalId: string): Work | undefined => all[keyOf(personId, proposalId)]
}
