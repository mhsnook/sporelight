import { describe, expect, it } from 'vitest'
import { EDITORS_ID, NEWS_READER_ID, type Review } from '../../shared/schema.ts'
import type { TrackerData } from './build-tracker.ts'
import { act, decider, decision, item, proposal, question, review, reviewer, role, seat, track } from './fixtures.ts'
import { askedOf, draftFor, planReadings, readingsIn, type AnswerDraft } from './member-review.ts'
import { membersQueue } from './queue-filter.ts'

const agentSaid = (actId: string, questionId: string, alignment: Review['alignment']) => review(actId, questionId, alignment, 'clear', NEWS_READER_ID)
const rows = {
  deciders: [decider('ann'), decider('bob'), decider('dan')],
  seats: [seat('s1'), seat('s2')],
  roles: [role('s1', 'ann'), role('s2', 'bob')],
  questions: [question('policy'), question('bill', { parent_id: 'policy' }), question('old', { archived_at: '2026-01-01T00:00:00.000Z' })],
  acts: [act('a1', 'ann'), act('a2', 'bob'), act('a3', 'dan')],
  reviews: [agentSaid('a1', 'policy', 'aligned'), agentSaid('a2', 'policy', 'against')],
  people: [reviewer(EDITORS_ID), reviewer(NEWS_READER_ID, 'agent'), reviewer('me'), reviewer('cy')],
} satisfies Partial<TrackerData>
const onAnn = item('i1', 'p1', 'ann', 'policy', { act_id: 'a1' })
const onBob = item('i2', 'p1', 'bob', 'policy', { act_id: 'a2' })
const mine = (actId: string, alignment: Review['alignment'], updated_at = '2026-11-10T00:00:00.000Z') => ({ ...review(actId, 'policy', alignment, 'clear', 'me'), updated_at })
const keys = (tracker: ReturnType<typeof track>, items = [onAnn, onBob]) => askedOf(tracker, items, 'me').map((a) => a.key)
const draft = (over: Partial<AnswerDraft>): AnswerDraft => ({ alignment: null, weight: null, saysNothing: false, leftOut: false, ...over })

describe('askedOf', () => {
  it('asks about each act on each question once, and nothing about a lead', () => {
    const lead = item('lead', 'p1', 'bob', 'policy', { act_id: null, excerpt: 'Bob was named.' })
    const onBill = item('i3', 'p1', 'ann', 'bill', { act_id: 'a1' })
    expect(keys(track(rows), [onAnn, onAnn, onBill, lead])).toEqual(['a1 policy', 'a1 bill'])
  })

  it('leaves out what the room would refuse: an archived question, and a person the question is not put to', () => {
    const refused = [item('i4', 'p1', 'ann', 'old', { act_id: 'a1' }), item('i5', 'p1', 'dan', 'policy', { act_id: 'a3' })]
    expect(keys(track(rows), refused)).toEqual([])
    // A review given before the question was archived can still be changed.
    expect(keys(track({ ...rows, reviews: [review('a1', 'old', 'aligned', 'clear', 'me')] }), refused)).toEqual(['a1 old'])
  })

  it('asks about the act one was found to be the same as, and finds the review given on either', () => {
    const marked = { act_id: 'a1', same_as_id: 'a4', marked_by: EDITORS_ID, marked_at: 't' }
    const tracker = track({ ...rows, acts: [...rows.acts, act('a4', 'ann')], sameActs: [marked], reviews: [mine('a1', 'mixed')] })
    // The key does not change, so an answer begun before the mark is kept.
    expect(askedOf(tracker, [onAnn], 'me')).toMatchObject([{ key: 'a1 policy', act: { id: 'a4' }, given: { alignment: 'mixed' }, onFile: { id: mine('a1', 'mixed').id } }])
  })

  it('asks again for a review that was stopped, and changes that row', () => {
    const stopped = rows.people.map((p) => (p.id === 'me' ? { ...p, reviews_stopped_at: '2026-11-12T00:00:00.000Z' } : p))
    const tracker = track({ ...rows, people: stopped, reviews: [mine('a1', 'mixed')] })
    const asked = askedOf(tracker, [onAnn], 'me')
    expect(asked).toMatchObject([{ given: undefined, onFile: { id: mine('a1', 'mixed').id } }])
    const { readings } = readingsIn(tracker, asked, { 'a1 policy': draft({ alignment: 'mixed', weight: 'clear' }) }, 'me')
    expect(planReadings(readings, 'me', 't')).toMatchObject([{ on: 'reviews', type: 'update', id: mine('a1', 'mixed').id }])
  })
})

describe('readingsIn', () => {
  const read = (tracker: ReturnType<typeof track>, drafts: Record<string, AnswerDraft> = {}, items = [onAnn, onBob]) => readingsIn(tracker, askedOf(tracker, items, 'me'), drafts, 'me')

  it('starts from the reading shown, and says which review an unchanged answer confirms', () => {
    const { readings, missing } = read(track(rows), { 'a2 policy': draft({ alignment: 'mixed', weight: 'clear' }) })
    expect(missing).toBeNull()
    expect(readings.map((r) => [r.asked.key, r.answers, r.confirms?.id ?? null])).toEqual([
      ['a1 policy', { alignment: 'aligned', weight: 'clear' }, rows.reviews[0].id],
      ['a2 policy', { alignment: 'mixed', weight: 'clear' }, null],
    ])
  })

  it('starts from an editor’s decision where one stands, also one that the act says nothing', () => {
    const tracker = track({ ...rows, decisions: [decision('a1', 'policy', null)] })
    expect(draftFor(tracker, askedOf(tracker, [onAnn], 'me')[0], 'me')).toMatchObject({ alignment: null, saysNothing: true })
    expect(read(tracker, {}, [onAnn]).readings).toMatchObject([{ answers: { alignment: null, weight: null }, confirms: null }])
  })

  it('names what an answer is missing, and asks nothing of one left out or one that says nothing', () => {
    const tracker = track({ ...rows, reviews: [] })
    const on = (drafts: Partial<AnswerDraft>) => read(tracker, { 'a1 policy': draft(drafts) }, [onAnn])
    expect(on({}).missing).toBe('which way it points')
    expect(on({ alignment: 'aligned' }).missing).toBe('how much it counts')
    expect(on({ leftOut: true })).toEqual({ readings: [], missing: null })
    expect(on({ alignment: 'aligned', saysNothing: true })).toMatchObject({ missing: null, readings: [{ answers: { alignment: null, weight: null } }] })
  })

  it('leaves out an answer already given, until it is changed', () => {
    const tracker = track({ ...rows, reviews: [...rows.reviews, mine('a1', 'against')] })
    expect(read(tracker, {}, [onAnn]).readings).toEqual([])
    expect(read(tracker, { 'a1 policy': draft({ alignment: 'mixed', weight: 'clear' }) }, [onAnn]).readings).toHaveLength(1)
  })
})

describe('planReadings', () => {
  it('writes only the member’s own reviews: a new one for each new answer, and a change to one on file', () => {
    // Migration 0031 copied this one into a decision, so it does not count as theirs, and a second row would be refused.
    const copied = { ...mine('a2', 'against'), id: 'copied' }
    const tracker = track({ ...rows, reviews: [agentSaid('a1', 'policy', 'aligned'), copied], decisions: [{ ...decision('a2', 'policy', 'against', 'clear', 'me', copied.updated_at), id: 'copied' }] })
    const { readings } = readingsIn(tracker, askedOf(tracker, [onAnn, onBob], 'me'), {}, 'me')
    expect(planReadings(readings, 'me', 'now', () => 'new')).toEqual([
      { on: 'reviews', type: 'insert', row: { id: 'new', reviewer_id: 'me', act_id: 'a1', question_id: 'policy', alignment: 'aligned', weight: 'clear', based_on: agentSaid('a1', 'policy', 'aligned').id, created_at: 'now', updated_at: 'now' } },
      { on: 'reviews', type: 'update', id: 'copied', changes: { alignment: 'against', weight: 'clear', updated_at: 'now' } },
    ])
  })
})

describe('membersQueue', () => {
  const two = proposal('p1', 's')
  const one = proposal('p2', 's')
  const own = proposal('p3', 's', { submitted_by: 'me' })
  const settled = proposal('p4', 's', { status: 'reviewed', reviewed_by: 'ed', reviewed_at: '2026-11-11T00:00:00.000Z' })
  const lead = proposal('p5', 's')
  const items = [onAnn, onBob, item('i6', 'p2', 'bob', 'policy', { act_id: 'a2' }), item('i7', 'p3', 'ann', 'policy', { act_id: 'a1' }), item('i8', 'p4', 'ann', 'policy', { act_id: 'a1' }), item('i9', 'p5', 'ann', 'policy', { act_id: null })]
  const sorted = (reviews: Review[]) => {
    const all = [two, one, own, settled, lead]
    const { pending, reviewed, reviewedAt } = membersQueue(track({ ...rows, reviews: [...rows.reviews, ...reviews] }), all, all.filter((p) => p.status === 'pending'), (id) => items.filter((i) => i.proposal_id === id), 'me')
    return { pending: pending.map((p) => p.id), reviewed: reviewed.map((p) => p.id), at: reviewedAt(two) }
  }

  it('holds what still wants an answer from this member, whatever other members said, and no leads', () => {
    expect(sorted([])).toEqual({ pending: ['p1', 'p2', 'p3'], reviewed: [], at: null })
    expect(sorted([review('a2', 'policy', 'mixed', 'clear', 'cy')]).pending).toEqual(['p1', 'p2', 'p3'])
  })

  it('puts a card answered in part last, and moves one answered in full to what they reviewed, but for one they sent in', () => {
    expect(sorted([mine('a1', 'aligned')])).toEqual({ pending: ['p2', 'p1'], reviewed: ['p4'], at: '2026-11-10T00:00:00.000Z' })
    expect(sorted([mine('a1', 'aligned'), mine('a2', 'mixed', '2026-11-12T00:00:00.000Z')])).toEqual({ pending: [], reviewed: ['p1', 'p2', 'p4'], at: '2026-11-12T00:00:00.000Z' })
  })
})
