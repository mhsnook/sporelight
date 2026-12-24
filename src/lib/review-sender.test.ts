import { describe, expect, it } from 'vitest'
import { createReviewSender, type SentCard } from './review-sender.ts'
import type { Write } from './review-plan.ts'

const card = (proposalId: string): SentCard => ({ proposalId, title: `Card ${proposalId}`, sentBy: 'editor', work: { drafts: [], reviewNote: `note on ${proposalId}` } })
const writesFor = (id: string): Write[] => [{ on: 'proposals', type: 'update', id, changes: { status: 'reviewed' } }]

// A commit each test settles by hand, by the id of the proposal it writes.
function heldCommits() {
  const held = new Map<string, { resolve: () => void; reject: (err: Error) => void }>()
  const commit = (writes: Write[]) => new Promise<void>((resolve, reject) => held.set((writes[0] as { id: string }).id, { resolve, reject }))
  return { held, commit }
}

describe('sending a reviewed card', () => {
  it('commits before it returns', () => {
    const { held, commit } = heldCommits()
    const sender = createReviewSender(commit)
    void sender.send(card('a'), writesFor('a'))
    expect([...held.keys()]).toEqual(['a'])
    expect(sender.isWaiting()).toBe(true)
  })

  it('keeps nothing once the write is confirmed', async () => {
    const { held, commit } = heldCommits()
    const sender = createReviewSender(commit)
    const sent = sender.send(card('a'), writesFor('a'))
    held.get('a')!.resolve()
    await sent
    expect(sender.unsaved()).toEqual([])
    expect(sender.isWaiting()).toBe(false)
  })

  it('keeps a card whose commit throws before returning, tells the page, and still sends the next card', async () => {
    const committed: string[] = []
    const sender = createReviewSender((writes) => {
      const { id } = writes[0] as { id: string }
      if (id === 'a') throw new Error('This row is already here.')
      committed.push(id)
      return Promise.resolve()
    })
    let told = 0
    sender.subscribe(() => told++)
    await sender.send(card('a'), writesFor('a'))
    expect(sender.unsaved()).toEqual([{ ...card('a'), reason: 'This row is already here.', failure: 1 }])
    expect(told).toBeGreaterThan(0)
    expect(sender.isWaiting()).toBe(false)

    await sender.send(card('b'), writesFor('b'))
    expect(committed).toEqual(['b'])
    expect(sender.unsaved().map((c) => c.proposalId)).toEqual(['a'])
  })

  it('names each card when several in flight fail, and drops one from the list when it is sent again', async () => {
    const { held, commit } = heldCommits()
    const sender = createReviewSender(commit)
    const sent = [sender.send(card('a'), writesFor('a')), sender.send(card('b'), writesFor('b')), sender.send(card('c'), writesFor('c'))]
    held.get('b')!.reject(new Error('refused'))
    held.get('a')!.reject(new Error('offline'))
    held.get('c')!.resolve()
    await Promise.all(sent)
    expect(sender.unsaved().map((c) => [c.title, c.reason])).toEqual([
      ['Card b', 'refused'],
      ['Card a', 'offline'],
    ])

    const again = sender.send(card('b'), writesFor('b'))
    expect(sender.unsaved().map((c) => c.proposalId)).toEqual(['a'])
    held.get('b')!.resolve()
    await again
    expect(sender.unsaved().map((c) => c.proposalId)).toEqual(['a'])
  })

  it('keeps later changes to a card that was not saved, and none for a card that was', async () => {
    const sender = createReviewSender((writes) => ((writes[0] as { id: string }).id === 'a' ? Promise.reject(new Error('offline')) : Promise.resolve()))
    await sender.send(card('a'), writesFor('a'))
    await sender.send(card('b'), writesFor('b'))
    const changed = { drafts: [], reviewNote: 'changed since' }
    sender.keepWork('a', changed)
    sender.keepWork('b', changed)
    expect(sender.unsaved()).toEqual([{ ...card('a'), work: changed, reason: 'offline', failure: 1 }])
    sender.forget('a')
    expect(sender.unsaved()).toEqual([])
  })
})
