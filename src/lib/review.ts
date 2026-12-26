import { createTransaction, type Collection } from '@tanstack/db'
import { db, persist } from './db.ts'
import type { Write } from './review-plan.ts'
import { createReviewSender } from './review-sender.ts'

// One transaction, so everything a plan publishes reaches every reader together
// or not at all. With `optimistic` false, pages show it once the server has it.
export function commit(writes: Write[], { optimistic = true } = {}): Promise<unknown> {
  const tx = createTransaction({ mutationFn: persist })
  tx.mutate(() => {
    for (const w of writes) {
      const collection = db[w.on] as unknown as Collection<Record<string, unknown>, string>
      if (w.type === 'insert') collection.insert(w.row, { optimistic })
      else if (w.type === 'update') collection.update(w.id, { optimistic }, (draft) => void Object.assign(draft, w.changes))
      else collection.delete(w.id, { optimistic })
    }
  })
  return tx.isPersisted.promise
}

// A write is confirmed when its rows stream back. The proposal tables stream only
// while something reads them, so they are read here until then: the editor may have
// left the queue for a page that does not.
async function commitFromQueue(writes: Write[]) {
  const saved = commit(writes)
  const reading = (['proposals', 'proposal_items', 'proposal_notes'] as const).map((name) =>
    (db[name] as unknown as Collection<Record<string, unknown>, string>).subscribeChanges(() => {}, { includeInitialState: true }),
  )
  try {
    await saved
  } finally {
    reading.forEach((r) => r.unsubscribe())
  }
}

export const reviewSender = createReviewSender(commitFromQueue)

// Closing or reloading the tab can cancel a request on its way, and loses the work on a card
// that was not saved, so the browser asks first. A write reported as failed may have been
// saved after all, or another editor may have reviewed the card: then there is nothing to lose.
// A member's readings are their own, so they are still to save after an editor has reviewed the card.
window.addEventListener('beforeunload', (e) => {
  const stillToSave = reviewSender.unsaved().some((c) => 'answers' in c.work || (db.proposals.get(c.proposalId)?.status ?? 'pending') === 'pending')
  if (reviewSender.isWaiting() || stillToSave) e.preventDefault()
})
