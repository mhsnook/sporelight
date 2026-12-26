import { describe, expect, it } from 'vitest'
import type { ProposalItem } from '../../shared/schema.ts'
import { editorsQueue, narrowQueue, narrowToUnlisted, reviewedLately, tallyQueue } from './queue-filter.ts'
import { item, proposal, question, track } from './fixtures.ts'

const NOW = new Date('2026-11-17T12:00:00.000Z')
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString()

const policy = question('policy', { sort: 0 })
const bill = question('bill', { parent_id: 'policy', kind: 'formal_act', sort: 1 })
const markup = question('markup', { parent_id: 'policy', sort: 2 })
const ferry = question('ferry', { sort: 3 })
const harbor = question('harbor', { sort: 4 })
const tracker = track({ questions: [policy, bill, markup, ferry, harbor] })

const byProposal = (items: ProposalItem[]) => (id: string) => items.filter((i) => i.proposal_id === id)

describe('tallyQueue', () => {
  it('counts sub-question items under their top-level question, once per proposal', () => {
    const pending = [proposal('p1', 's'), proposal('p2', 's'), proposal('p3', 's')]
    const items = [
      item('a', 'p1', 'ann', 'policy'),
      item('b', 'p1', 'bob', 'bill'),
      item('c', 'p2', 'ann', 'markup'),
      item('d', 'p3', 'ann', 'ferry'),
    ]
    expect(tallyQueue(tracker, pending, byProposal(items), NOW).map((t) => [t.question.id, t.waiting])).toEqual([
      ['policy', 2],
      ['ferry', 1],
    ])
  })

  it('counts a proposal under each top-level question it has an item on', () => {
    const items = [item('a', 'p1', 'ann', 'bill'), item('b', 'p1', 'ann', 'ferry')]
    expect(tallyQueue(tracker, [proposal('p1', 's')], byProposal(items), NOW).map((t) => [t.question.id, t.waiting])).toEqual([
      ['policy', 1],
      ['ferry', 1],
    ])
  })

  it('counts what arrived in the last day, and breaks a tie in waiting by it', () => {
    const pending = [
      proposal('old-policy', 's', { created_at: hoursAgo(30) }),
      proposal('new-ferry', 's', { created_at: hoursAgo(2) }),
      proposal('edge-ferry', 's', { created_at: hoursAgo(24) }),
      proposal('old-ferry', 's', { created_at: hoursAgo(25) }),
      proposal('older-policy', 's', { created_at: hoursAgo(48) }),
      proposal('old-harbor', 's', { created_at: hoursAgo(26) }),
      proposal('older-harbor', 's', { created_at: hoursAgo(50) }),
    ]
    const items = [
      item('a', 'old-policy', 'ann', 'policy'),
      item('b', 'older-policy', 'ann', 'bill'),
      item('c', 'new-ferry', 'ann', 'ferry'),
      item('d', 'edge-ferry', 'ann', 'ferry'),
      item('e', 'old-ferry', 'ann', 'ferry'),
      item('f', 'old-harbor', 'ann', 'harbor'),
      item('g', 'older-harbor', 'ann', 'harbor'),
    ]
    expect(tallyQueue(tracker, pending, byProposal(items), NOW).map((t) => [t.question.id, t.waiting, t.lastDay])).toEqual([
      ['ferry', 3, 2],
      ['policy', 2, 0],
      ['harbor', 2, 0],
    ])
  })

  it('lists top-level questions in the news with nothing waiting after the busy ones', () => {
    const inNews = track({ questions: [policy, question('quiet', { is_hot: true, sort: 9 }), question('quiet-measure', { parent_id: 'policy', is_hot: true }), ferry] })
    const items = [item('a', 'p1', 'ann', 'ferry')]
    expect(tallyQueue(inNews, [proposal('p1', 's')], byProposal(items), NOW).map((t) => [t.question.id, t.waiting])).toEqual([
      ['ferry', 1],
      ['quiet', 0],
    ])
  })

  it('leaves out items on a question that is archived or not on file, which are what is on no listed question', () => {
    const archived = track({ questions: [ferry, question('old', { archived_at: hoursAgo(1), is_hot: true }), question('old-bill', { parent_id: 'old' })] })
    const pending = ['p-old', 'p-old-bill', 'p-gone', 'p-empty', 'p-both', 'p-ferry'].map((id) => proposal(id, 's'))
    const items = [
      item('a', 'p-old', 'ann', 'old'),
      item('b', 'p-old-bill', 'ann', 'old-bill'),
      item('c', 'p-gone', 'ann', 'gone'),
      item('d', 'p-both', 'ann', 'old'),
      item('e', 'p-both', 'ann', 'ferry'),
      item('f', 'p-ferry', 'ann', 'ferry'),
    ]
    expect(tallyQueue(archived, pending, byProposal(items), NOW).map((t) => [t.question.id, t.waiting])).toEqual([['ferry', 2]])
    expect(narrowToUnlisted(archived, pending, byProposal(items)).map((p) => p.id)).toEqual(['p-old', 'p-old-bill', 'p-gone', 'p-empty'])
    expect(narrowQueue(archived, pending, byProposal(items), 'old').map((p) => p.id)).toEqual(['p-old', 'p-old-bill', 'p-both'])
  })

  it('counts what waits under a closed question, which still takes evidence', () => {
    const closed = track({ questions: [question('shut', { status: 'lapsed', closed_on: '2026-01-01' }), question('shut-bill', { parent_id: 'shut' })] })
    const items = [item('a', 'p1', 'ann', 'shut-bill')]
    expect(tallyQueue(closed, [proposal('p1', 's')], byProposal(items), NOW).map((t) => [t.question.id, t.waiting])).toEqual([['shut', 1]])
    expect(narrowToUnlisted(closed, [proposal('p1', 's')], byProposal(items))).toEqual([])
  })
})

describe('reviewedLately', () => {
  it('counts what this person reviewed in the last seven days', () => {
    const by = (id: string, reviewed_by: string | null, hours: number | null) => proposal(id, 's', { status: 'reviewed', reviewed_by, reviewed_at: hours === null ? null : hoursAgo(hours) })
    const reviewed = [by('today', 'me', 1), by('edge', 'me', 7 * 24), by('older', 'me', 7 * 24 + 1), by('theirs', 'them', 1), by('undated', 'me', null)]
    expect(reviewedLately(reviewed, editorsQueue(reviewed, [], 'me').reviewedAt, NOW).map((p) => p.id)).toEqual(['today', 'edge'])
  })
})

describe('narrowQueue', () => {
  const pending = [proposal('across', 's'), proposal('p-bill', 's'), proposal('p-ferry', 's'), proposal('p-markup', 's')]
  const items = [
    item('a', 'across', 'ann', 'policy'),
    item('b', 'p-bill', 'ann', 'bill'),
    item('c', 'p-ferry', 'ann', 'ferry'),
    item('d', 'p-markup', 'ann', 'markup'),
    item('e', 'p-markup', 'bob', 'ferry'),
  ]

  it('keeps proposals with an item on the question or anything under it, in the order given', () => {
    expect(narrowQueue(tracker, pending, byProposal(items), 'policy').map((p) => p.id)).toEqual(['across', 'p-bill', 'p-markup'])
  })

  it('keeps a proposal on two questions under either one', () => {
    expect(narrowQueue(tracker, pending, byProposal(items), 'ferry').map((p) => p.id)).toEqual(['p-ferry', 'p-markup'])
  })

  it('keeps nothing for a question with nothing waiting', () => {
    expect(narrowQueue(tracker, pending, byProposal(items), 'harbor')).toEqual([])
  })
})
