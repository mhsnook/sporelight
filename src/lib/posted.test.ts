import { describe, expect, it } from 'vitest'
import { EDITORS_ID, NEWS_READER_ID, pairId, type Comment, type Review } from '../../shared/schema.ts'
import { act, decider, decision, item, proposal, question, review, reviewer, source, track } from './fixtures.ts'
import { postedBy } from './posted.ts'

const STOPPED = '2026-11-20T12:00:00.000Z'
const at = (r: Review, time: string): Review => ({ ...r, created_at: time, updated_at: time })
const comment = (id: string, personId: string, createdAt: string): Comment => ({ id, thread_id: pairId('policy', 'ann'), person_id: personId, body: id, created_at: createdAt })

describe('postedBy', () => {
  const people = (mia = reviewer('mia')) => [reviewer(EDITORS_ID), reviewer(NEWS_READER_ID, 'agent'), mia]
  const reviews = [
    at(review('counted', 'policy', 'aligned', 'clear', 'mia'), '2026-11-18T09:00:00.000Z'),
    at(review('decided', 'policy', 'aligned', 'clear', 'mia'), '2026-11-17T09:00:00.000Z'),
    at(review('alone', 'policy', 'against', 'clear', 'mia'), '2026-11-16T09:00:00.000Z'),
  ]
  const trackerFor = (mia = reviewer('mia')) =>
    track({ deciders: [decider('ann')], questions: [question('policy')], acts: [act('counted', 'ann'), act('decided', 'ann'), act('alone', 'ann')], sources: [source('s')], reviews, decisions: [decision('decided', 'policy', 'against')], people: people(mia) })

  it('lists their reviews newest first, each with whether it counts and why not', () => {
    const posted = postedBy(trackerFor(), 'mia', [], [], [])
    expect(posted.reviews.map((r) => [r.act.id, r.standing])).toEqual([
      ['counted', { counts: true }],
      ['decided', { counts: false, why: { why: 'decided' } }],
      ['alone', { counts: true }],
    ])
    expect(posted.counting).toBe(2)
  })

  it('lists the decisions they made as an editor, newest first, each with whether it stands, and counts the ones that do', () => {
    const first = decision('decided', 'policy', 'aligned', 'clear', 'mia', '2026-11-10T09:00:00.000Z')
    const second = decision('decided', 'policy', 'against', 'clear', 'mia', '2026-11-12T09:00:00.000Z')
    const elsewhere = decision('alone', 'policy', null, null, 'mia', '2026-11-11T09:00:00.000Z')
    const rows = { deciders: [decider('ann')], questions: [question('policy')], acts: [act('decided', 'ann'), act('alone', 'ann')], decisions: [first, second, elsewhere, decision('alone', 'policy', 'mixed', 'clear', EDITORS_ID, '2026-11-01T09:00:00.000Z')] }
    const posted = postedBy(track({ ...rows, people: people() }), 'mia', [], [], [])
    expect(posted.decisions.map((d) => [d.act.id, d.decision.alignment, d.notStanding])).toEqual([
      ['decided', 'against', null],
      ['alone', null, null],
      ['decided', 'aligned', 'replaced'],
    ])
    expect(posted.counting).toBe(2)
    const stopped = postedBy(track({ ...rows, people: people(reviewer('mia', 'person', { deactivated_at: STOPPED, reviews_stopped_at: STOPPED })) }), 'mia', [], [], [])
    expect(stopped.decisions.map((d) => d.notStanding)).toEqual(['stopped', 'stopped', 'stopped'])
    expect(stopped.counting).toBe(0)
  })

  it('says a review is stopped even when it was the only one on its act, which then has no reading', () => {
    const posted = postedBy(trackerFor(reviewer('mia', 'person', { deactivated_at: STOPPED, reviews_stopped_at: STOPPED })), 'mia', [], [], [])
    expect(posted.reviews.map((r) => [r.act.id, r.standing])).toEqual([
      ['counted', { counts: false, why: { why: 'stopped' } }],
      ['decided', { counts: false, why: { why: 'stopped' } }],
      ['alone', { counts: false, why: { why: 'stopped' } }],
    ])
    expect(posted.counting).toBe(0)
  })

  it('places each comment on its person and question, and each proposal with its claims in order', () => {
    const sent = proposal('p', 's', { submitted_by: 'mia' })
    const posted = postedBy(trackerFor(), 'mia', [comment('older', 'mia', '2026-11-01T00:00:00.000Z'), comment('newer', 'mia', '2026-11-02T00:00:00.000Z')], [sent], [
      item('second', 'p', 'ann', 'policy', { sort: 1 }),
      item('first', 'p', 'ann', 'policy', { sort: 0 }),
      item('elsewhere', 'other', 'ann', 'policy'),
    ])
    expect(posted.comments.map((c) => [c.comment.id, c.decider.id, c.question.id])).toEqual([
      ['newer', 'ann', 'policy'],
      ['older', 'ann', 'policy'],
    ])
    expect(posted.proposals[0].source?.id).toBe('s')
    expect(posted.proposals[0].claims.map((c) => c.item.id)).toEqual(['first', 'second'])
  })
})
