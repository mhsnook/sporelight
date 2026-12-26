import { errorText } from './errors.ts'
import type { EntryDraft } from './review-form.ts'
import type { AnswerDraft } from './member-review.ts'
import type { Write } from './review-plan.ts'

// What an editor had on a card. `publishedOn` is the source's publish date as the editor set it, when they did.
// `shownAs` holds, for each act the drafts name, the act it was shown as when the card was opened.
export type DeskWork = { drafts: EntryDraft[]; reviewNote: string; publishedOn?: string | null; shownAs?: Readonly<Record<string, string>> }
// What a member had on a card: the answers they changed, by act and question.
export type ReadingWork = { answers: Readonly<Record<string, AnswerDraft>> }
export type Work = DeskWork | ReadingWork

// A card as it is sent. `title` names it in the message if the write fails.
export type SentCard = { proposalId: string; title: string; sentBy: string; work: Work }
// `failure` numbers failures in the order they came.
export type Unsaved = SentCard & { reason: string; failure: number }

// Sends what finishing a card writes, and keeps each card whose
// write failed. It lives outside the queue page, so a write that fails after
// the reviewer has gone to another page is still there when they come back.
export function createReviewSender(commit: (writes: Write[]) => Promise<unknown>) {
  let unsaved: readonly Unsaved[] = []
  let unconfirmed = 0
  let failures = 0
  const listeners = new Set<() => void>()
  const setUnsaved = (next: readonly Unsaved[]) => {
    unsaved = next
    listeners.forEach((listener) => listener())
  }
  const without = (proposalId: string) => unsaved.filter((c) => c.proposalId !== proposalId)

  // `commit` is called before this function first waits, so the write is on its way when `send` returns.
  async function send(card: SentCard, writes: Write[]) {
    setUnsaved(without(card.proposalId))
    unconfirmed++
    try {
      await commit(writes)
    } catch (err) {
      setUnsaved([...without(card.proposalId), { ...card, reason: errorText(err), failure: ++failures }])
    } finally {
      unconfirmed--
    }
  }

  return {
    send,
    // What has been changed since on a card that was not saved.
    keepWork: (proposalId: string, work: Work) => setUnsaved(unsaved.map((c) => (c.proposalId === proposalId ? { ...c, work } : c))),
    forget: (proposalId: string) => setUnsaved(without(proposalId)),
    // Newest failure last.
    unsaved: () => unsaved,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    isWaiting: () => unconfirmed > 0,
  }
}
