import { describe, expect, it } from 'vitest'
import { EDITORS_ID, NEWS_READER_ID } from '../../shared/schema.ts'
import { claimOf } from './claims.ts'
import { act, decider, decision, item, proposal, question, report, review, track } from './fixtures.ts'

describe('claimOf', () => {
  const policy = question('policy')
  const sent = proposal('p1', 'article', { origin: 'model', submitted_by: NEWS_READER_ID })
  const cameIn = item('i1', 'p1', 'ann', 'policy', { act_id: 'came-in' })
  const rows = {
    deciders: [decider('ann')],
    questions: [policy],
    acts: [act('came-in', 'ann', { body: 'I am for it.', occurred_on: null }), act('on-record', 'ann')],
    reports: [report('article', 'came-in', { passage: 'Ann said: I am for it.' })],
    reviews: [review('came-in', 'policy', 'aligned', 'clear', NEWS_READER_ID)],
  }

  it("gives the act's facts, its passage in the source and the sender's reading, waiting until an editor decides", () => {
    expect(claimOf(track(rows), sent, cameIn)).toMatchObject({ kind: 'says', occurred_on: null, quote: 'I am for it.', passage: 'Ann said: I am for it.', reading: 'aligned', weight: 'clear', verdict: 'waiting' })
  })

  it("reads an editor's decision on the act it was found to be the same as, and one that it says nothing on the act itself", () => {
    const marked = { act_id: 'came-in', same_as_id: 'on-record', marked_by: EDITORS_ID, marked_at: 't' }
    expect(claimOf(track({ ...rows, sameActs: [marked], decisions: [decision('on-record', 'policy', 'against')] }), { ...sent, status: 'reviewed' }, cameIn).verdict).toBe('published')
    expect(claimOf(track({ ...rows, decisions: [decision('came-in', 'policy', null)] }), { ...sent, status: 'reviewed' }, cameIn).verdict).toBe('turned_down')
  })

  it('keeps the sender’s reading when the sender’s review was copied into a decision', () => {
    const fromEditor = { ...sent, submitted_by: EDITORS_ID }
    const sentReview = review('came-in', 'policy', 'aligned', 'concrete', EDITORS_ID)
    const copied = { ...decision('came-in', 'policy', 'aligned', 'concrete'), id: sentReview.id }
    expect(claimOf(track({ ...rows, reviews: [sentReview], decisions: [copied] }), fromEditor, cameIn)).toMatchObject({ reading: 'aligned', weight: 'concrete', verdict: 'published' })
  })

  it('gives a lead no words and no reading, since its excerpt is nobody’s, turned down once its proposal is reviewed', () => {
    const lead = item('lead', 'p1', 'ann', 'policy', { act_id: null, excerpt: 'Ann was named.' })
    expect(claimOf(track(rows), sent, lead)).toMatchObject({ quote: '', reading: null, verdict: 'waiting' })
    expect(claimOf(track(rows), { ...sent, status: 'reviewed' }, lead).verdict).toBe('turned_down')
  })
})
