import { describe, expect, it } from 'vitest'
import { buildWaiting } from './feed.ts'
import { decider, incoming, item, onFile, proposal, question, reviewer, source, track } from './fixtures.ts'
import { queueCardLink } from './queue-link.ts'

const linkFor = (over: Parameters<typeof question>[1]) => {
  const sent = proposal('p', 'paper', { submitted_by: 'ana' })
  const row = item('i', 'p', 'ann', 'bill')
  const tracker = track({
    deciders: [decider('ann')],
    questions: [question('policy', over), question('bill', { parent_id: 'policy' })],
    sources: [source('paper')],
    people: [reviewer('ana')],
    ...onFile(incoming(row, sent, { reading: 'aligned' })),
  })
  return queueCardLink(tracker, buildWaiting(tracker, [sent], [row])[0])
}

it('leads to the review page of the top-level question, with the proposal in the address', () => {
  expect(linkFor({})).toEqual({ to: '/q/$slug/review', params: { slug: 'policy' }, search: { proposal: 'p' } })
})

it('leads to the page for everything else when no review page lists the question', () => {
  expect(linkFor({ archived_at: '2026-11-01T00:00:00.000Z' })).toEqual({ to: '/news/review/other', search: { proposal: 'p' } })
})

describe('a proposal on several questions, in a feed narrowed to one', () => {
  const linkFrom = (narrowedTo: string) => {
    const sent = proposal('p', 'paper', { submitted_by: 'ana' })
    const rows = ['old', 'housing', 'transit'].map((q, sort) => item(`on-${q}`, 'p', 'ann', q, { sort }))
    const tracker = track({
      deciders: [decider('ann')],
      questions: [question('old', { archived_at: '2026-11-01T00:00:00.000Z' }), question('housing'), question('transit')],
      sources: [source('paper')],
      people: [reviewer('ana')],
      ...onFile(...rows.map((row) => incoming(row, sent, { reading: 'aligned' }))),
    })
    // The rows come back from the database in no set order.
    return queueCardLink(tracker, buildWaiting(tracker, [sent], [...rows].reverse(), { questionId: narrowedTo })[0])
  }

  it('leads to the page of the question the feed shows', () => {
    expect(linkFrom('transit')).toMatchObject({ params: { slug: 'transit' } })
  })

  it('leads to the first listed one when no page lists the question the feed shows', () => {
    expect(linkFrom('old')).toMatchObject({ params: { slug: 'housing' } })
  })
})
