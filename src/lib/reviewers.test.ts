import { describe, expect, it } from 'vitest'
import { EDITORS_ID, NEWS_READER_ID, type Decision, type Review } from '../../shared/schema.ts'
import type { Reviewer } from './build-tracker.ts'
import { act, decider, decision, question, report, review, reviewer, source, track } from './fixtures.ts'
import { confirmsLine, deciderOf, foundByLine, notCountedLine, notStandingLine, readingFromLine, reviewedByLine, reviewerOf, type ReviewerPerson } from './reviewers.ts'

const policy = question('policy')
const bill = question('bill', { parent_id: 'policy', kind: 'formal_act', sort: 1 })

const reviewers: Reviewer[] = [reviewer(EDITORS_ID), reviewer('ed'), reviewer('ana'), reviewer('ben'), reviewer('unnamed'), reviewer(NEWS_READER_ID, 'agent')]
const names = new Map<string, ReviewerPerson>(
  [
    [EDITORS_ID, 'Editors'],
    ['ed', 'Edie Okafor'],
    ['ana', 'Ana Ruiz'],
    ['ben', 'Ben Ola'],
    ['unnamed', null],
    [NEWS_READER_ID, 'News reader'],
  ].map(([id, display_name]) => [id!, { id: id!, display_name, deactivated_at: null }]),
)

// A review written at a moment, so the list's order by time can be checked.
const at = (r: Review, minute: number, over: Partial<Review> = {}): Review => {
  const stamp = `2026-11-20T10:${String(minute).padStart(2, '0')}:00.000Z`
  return { ...r, created_at: stamp, updated_at: stamp, ...over }
}

const reviewersOf = (reviews: Review[], actId = 'a', questionId = 'policy', decisions: Decision[] = []) =>
  track({ deciders: [decider('sato')], questions: [policy, bill], acts: [act('a', 'sato')], reviews, decisions, people: reviewers }).reviewersOf(actId, questionId)
const decidedOf = (decisions: Decision[], reviews: Review[] = [], questionId = 'policy') => reviewersOf(reviews, 'a', questionId, decisions)!
const LATER = '2026-11-21T00:00:00.000Z'

describe('who sent a report in', () => {
  const sent = (senderId: string, over: Partial<Parameters<typeof track>[0]> = {}) =>
    track({
      deciders: [decider('sato')],
      questions: [policy],
      sources: [source('paper'), source('wire')],
      acts: [act('a', 'sato')],
      reports: [report('paper', 'a'), report('wire', 'a', { created_at: LATER })],
      reviews: [at(review('a', 'policy', 'aligned', 'clear', 'ben'), 5), review('a', 'policy', 'aligned', 'clear', senderId)],
      people: [...reviewers, reviewer('bot', 'agent')],
      ...over,
    })

  it('is whoever wrote a review at the moment the report was written, not a later reviewer', () => {
    const tracker = sent('ana')
    expect(tracker.senderOf('paper>a')).toEqual({ id: 'ana', tier: 'person' })
    expect(tracker.senderOf('wire>a')).toBeUndefined()
  })

  it('stays with the report when an editor shows its act as another', () => {
    const tracker = sent('ana', { acts: [act('a', 'sato'), act('b', 'sato')], sameActs: [{ act_id: 'a', same_as_id: 'b', marked_by: 'ed', marked_at: LATER }] })
    expect(tracker.shownReports.map((r) => [r.act_id, tracker.senderOf(r.id)?.id])).toContainEqual(['b', 'ana'])
  })

  it('is nobody where the review at that moment is an editor’s from before decisions, or the shared editors’ account’s', () => {
    const copied = sent('ed')
    expect(copied.senderOf('paper>a')?.id).toBe('ed')
    const kept = copied.reviews.find((r) => r.reviewer_id === 'ed')!
    expect(sent('ed', { decisions: [{ ...decision('a', 'policy', 'aligned', 'clear', 'ed', kept.updated_at), id: kept.id }] }).senderOf('paper>a')).toBeUndefined()
    expect(sent(EDITORS_ID).senderOf('paper>a')).toBeUndefined()
  })

  it('is named where they have a name to show', () => {
    const line = (id: string) => foundByLine(sent(id).senderOf('paper>a')!, names)
    expect(line(NEWS_READER_ID)).toBe('found by the news reader')
    expect(line('bot')).toBe('found by an agent')
    expect(line('ana')).toBe('sent in by Ana Ruiz')
    expect(line('unnamed')).toBe('sent in by a member')
    const hidden = new Map(names).set('ana', { id: 'ana', display_name: 'Ana Ruiz', deactivated_at: LATER })
    expect(foundByLine({ id: 'ana', tier: 'person' }, hidden)).toBe('sent in by a member')
  })
})

describe('whose word a reading is', () => {
  it('lists the reviews of one group, all counting, and names the group by how many reviewed', () => {
    const of = reviewersOf([at(review('a', 'policy', 'aligned', 'clear', 'ana'), 1), at(review('a', 'policy', 'lean_aligned', 'clear', 'ben'), 2)])!
    expect(of.from).toBe('person')
    expect(of.rows.map((r) => [r.review.reviewer_id, r.notCounted])).toEqual([
      ['ana', null],
      ['ben', null],
    ])
    expect(reviewedByLine(of)).toBe('Reviewed by 2 members')
    expect(readingFromLine(of)).toBe('No editor has decided this yet, so the reading shown comes from the members’ reviews, averaged.')
  })

  it('lists an editor’s decision first, and every review after it as not counting while the decision stands', () => {
    const of = decidedOf([decision('a', 'policy', 'mixed', 'clear', 'ed')], [at(review('a', 'policy', 'aligned', 'clear', NEWS_READER_ID), 1), at(review('a', 'policy', 'against', 'clear', 'ana'), 2)])
    expect(of.from).toBe('decision')
    expect(of.decisions.map((d) => [d.decision.decided_by, d.notStanding])).toEqual([['ed', null]])
    expect(of.rows.map((r) => [r.review.reviewer_id, r.notCounted])).toEqual([
      ['ana', { why: 'decided' }],
      [NEWS_READER_ID, { why: 'decided' }],
    ])
    expect(reviewedByLine(of)).toBe('Checked by an editor · 2 reviews not counted')
    expect(readingFromLine(of)).toBe('The reading shown is an editor’s decision. It stands over every review.')
    expect(notCountedLine(of.rows[0].notCounted!)).toBe('Does not count while an editor’s decision stands.')
    expect(deciderOf(of.decisions[0], names)).toEqual({ name: 'Edie Okafor', deactivated: false, is: 'decided as an editor' })
  })

  it('says one review is not counted under a decision, and nothing more when there are none', () => {
    expect(reviewedByLine(decidedOf([decision('a', 'policy', 'mixed')], [review('a', 'policy', 'aligned', 'clear', 'ana')]))).toBe('Checked by the editors · 1 review not counted')
    expect(reviewedByLine(decidedOf([decision('a', 'policy', 'mixed', 'clear', 'ed')]))).toBe('Checked by an editor')
  })

  it('lists a decision a later one replaced, and says so', () => {
    const of = decidedOf([decision('a', 'policy', 'aligned', 'clear', 'ed'), decision('a', 'policy', 'against', 'clear', 'ana', LATER)])
    expect(of.decisions.map((d) => [d.decision.decided_by, d.notStanding])).toEqual([
      ['ana', null],
      ['ed', 'replaced'],
    ])
    expect(reviewedByLine(of)).toBe('Checked by an editor')
    expect(notStandingLine(of.decisions[1].notStanding!)).toBe('Replaced by a later decision.')
  })

  it('says a decision came from a sub-question, and that several did when they are averaged', () => {
    const one = decidedOf([decision('a', 'bill', 'aligned', 'concrete', 'ed')])
    expect(one.decisions[0]).toMatchObject({ via: bill, alignment: 'aligned', weight: 'concrete', notStanding: null })
    expect(readingFromLine(one)).toBe('The reading shown is an editor’s decision on bill. It stands over every review.')
    const pledge = question('pledge', { parent_id: 'policy', kind: 'formal_act', sort: 2 })
    const two = track({ deciders: [decider('sato')], questions: [policy, bill, pledge], acts: [act('a', 'sato')], decisions: [decision('a', 'bill', 'aligned', 'concrete', 'ed'), decision('a', 'pledge', 'aligned', 'concrete', 'ana')], people: reviewers }).reviewersOf('a', 'policy')!
    expect(reviewedByLine(two)).toBe('Checked by 2 editors')
    expect(readingFromLine(two)).toBe('The reading shown comes from editors’ decisions on 2 sub-questions, averaged.')
  })

  it('says a decision made on a sub-question gives way to one made on the question', () => {
    const of = decidedOf([decision('a', 'bill', 'aligned', 'concrete', 'ed'), decision('a', 'policy', 'against', 'clear', 'ana')])
    expect(of.decisions.map((d) => [d.via?.id, d.notStanding])).toEqual([
      [undefined, null],
      ['bill', 'decided_here'],
    ])
    expect(notStandingLine('decided_here')).toBe('Made on a sub-question. A decision made on this question stands over it.')
  })

  it("says an agent's review is outranked by members when a member has reviewed the act", () => {
    const of = reviewersOf([review('a', 'policy', 'aligned', 'clear', NEWS_READER_ID), review('a', 'policy', 'against', 'clear', 'ana')])!
    expect(notCountedLine(of.rows[1].notCounted!)).toBe('Does not count while members have reviewed it.')
  })

  it('names the editors’ shared account and the news reader by who they are when theirs is the only word', () => {
    const editorsOnly = decidedOf([decision('a', 'policy', 'aligned')])
    expect(reviewedByLine(editorsOnly)).toBe('Checked by the editors')
    expect(readingFromLine(editorsOnly)).toBe('The reading shown is the editors’ decision. It stands over every review.')
    expect(deciderOf(editorsOnly.decisions[0], names).is).toBe('the editors’ shared account, from before each signed in by name')
    const agentOnly = reviewersOf([review('a', 'policy', 'aligned', 'clear', NEWS_READER_ID)])!
    expect(reviewedByLine(agentOnly)).toBe('Reviewed by the news reader')
    expect(readingFromLine(agentOnly)).toBe('No editor has decided this and no member has reviewed it yet, so the reading shown comes from the news reader’s review.')
  })

  it('shows a decision by someone with no row on file as an unknown editor’s', () => {
    expect(deciderOf(decidedOf([decision('a', 'policy', 'aligned', 'clear', 'nobody-on-file')]).decisions[0], names)).toEqual({ name: 'Unknown editor', deactivated: false, is: 'decided as an editor' })
  })

  it('points a review made by confirming another at the review it confirmed', () => {
    const readers = at(review('a', 'policy', 'aligned', 'clear', NEWS_READER_ID), 1)
    const confirmed = at(review('a', 'policy', 'aligned', 'clear', 'ana'), 2, { based_on: readers.id })
    const of = reviewersOf([readers, confirmed])!
    const ana = of.rows.find((r) => r.review.reviewer_id === 'ana')!
    expect(ana.confirms).toEqual({ id: readers.id, review: readers })
    expect(confirmsLine(ana.confirms!, names)).toBe('Made by confirming News reader’s review.')
    expect(of.rows.find((r) => r.review.reviewer_id === NEWS_READER_ID)!.confirms).toBeNull()
  })

  it('says so when the review a confirmation was made from has been removed', () => {
    const of = reviewersOf([{ ...review('a', 'policy', 'aligned', 'clear', 'ana'), based_on: 'gone' }])!
    expect(of.rows[0].confirms).toEqual({ id: 'gone', review: undefined })
    expect(confirmsLine(of.rows[0].confirms!, names)).toBe('Made by confirming a review that has since been removed.')
  })

  it('counts a reviewer with no row on file with the agents, and shows them as unknown', () => {
    const of = reviewersOf([review('a', 'policy', 'against', 'clear', 'nobody-on-file'), review('a', 'policy', 'aligned', 'clear', 'ana')])!
    const unknown = of.rows.find((r) => r.review.reviewer_id === 'nobody-on-file')!
    expect(unknown.tier).toBe('agent')
    expect(unknown.notCounted).toEqual({ why: 'outranked' })
    expect(reviewerOf(unknown, names)).toEqual({ name: 'Unknown reviewer', deactivated: false, is: null })
  })

  it('shows a reviewer with no display name without one, and never anything but the display name', () => {
    const of = reviewersOf([review('a', 'policy', 'aligned', 'clear', 'unnamed'), review('a', 'policy', 'aligned', 'clear', 'ana')])!
    // Same moment, so they are listed by review id.
    expect(of.rows.map((r) => reviewerOf(r, names))).toEqual([
      { name: 'Ana Ruiz', deactivated: false, is: 'member' },
      { name: null, deactivated: false, is: 'member' },
    ])
    const confirming = reviewersOf([{ ...review('a', 'policy', 'aligned', 'clear', 'unnamed'), id: 'by-unnamed' }, { ...review('a', 'policy', 'aligned', 'clear', 'ana'), based_on: 'by-unnamed' }])!
    expect(confirmsLine(confirming.rows.find((r) => r.confirms)!.confirms!, names)).toBe('Made by confirming the review of someone with no name yet.')
  })

  it('lists a review given on a sub-question that counts on its parent, with what it counts as there', () => {
    const of = reviewersOf([review('a', 'bill', 'aligned', 'concrete', 'ana')])!
    expect(of.rows).toHaveLength(1)
    expect(of.rows[0]).toMatchObject({ via: bill, alignment: 'aligned', weight: 'concrete', notCounted: null })
    expect(reviewersOf([review('a', 'bill', 'aligned', 'concrete', 'ana')], 'a', 'bill')!.rows[0].via).toBeUndefined()
  })

  it('names one reviewer once when their support on two sub-questions both count on the parent', () => {
    const tracker = track({
      deciders: [decider('sato')],
      questions: [policy, bill, question('pledge', { parent_id: 'policy', kind: 'formal_act', sort: 2 })],
      acts: [act('a', 'sato')],
      reviews: [review('a', 'bill', 'aligned', 'concrete', 'ana'), review('a', 'pledge', 'aligned', 'concrete', 'ana')],
      people: reviewers,
    })
    const of = tracker.reviewersOf('a', 'policy')!
    expect(of.rows.map((r) => r.via?.id)).toEqual(['bill', 'pledge'])
    expect(reviewedByLine(of)).toBe('Reviewed by a member')
    expect(readingFromLine(of)).toBe('No editor has decided this yet, so the reading shown comes from a member’s reviews, averaged.')
  })

  it('leaves out of the average a review in the counting group that says the act says nothing, and says why', () => {
    const of = reviewersOf([review('a', 'policy', 'aligned', 'clear', 'ana'), review('a', 'policy', null, null, 'ben')])!
    expect(of.rows.map((r) => [r.review.reviewer_id, r.notCounted])).toEqual([
      ['ana', null],
      ['ben', { why: 'said_nothing' }],
    ])
    expect(reviewedByLine(of)).toBe('Reviewed by a member · 1 more not counted')
  })

  it('has nothing to list when the act has no reading on the question', () => {
    expect(reviewersOf([review('a', 'policy', 'aligned', 'clear', 'ana')], 'a', 'policy', [decision('a', 'policy', null, null, 'ed')])).toBeUndefined()
    expect(reviewersOf([review('a', 'policy', null, null, 'ana'), review('a', 'policy', 'aligned', 'clear', NEWS_READER_ID)])).toBeUndefined()
    expect(reviewersOf([])).toBeUndefined()
  })

  it('lists the reviews of an act shown as another under the act it is shown as', () => {
    const tracker = track({
      deciders: [decider('sato')],
      questions: [policy],
      acts: [act('a', 'sato'), act('a-again', 'sato')],
      reviews: [review('a-again', 'policy', 'aligned', 'clear', 'ana')],
      sameActs: [{ act_id: 'a-again', same_as_id: 'a', marked_by: 'ed', marked_at: '2026-11-20T00:00:00.000Z' }],
      people: reviewers,
    })
    expect(tracker.reviewersOf('a', 'policy')!.rows.map((r) => r.review.reviewer_id)).toEqual(['ana'])
    expect(tracker.reviewersOf('a-again', 'policy')).toEqual(tracker.reviewersOf('a', 'policy'))
  })

  describe('a review or decision whose author was deactivated', () => {
    const DEACTIVATED = '2026-11-20T12:00:00.000Z'
    const stopped = [...reviewers.filter((r) => r.id !== 'ben'), reviewer('ben', 'person', { deactivated_at: DEACTIVATED, reviews_stopped_at: DEACTIVATED })]
    const people = new Map(names).set('ben', { id: 'ben', display_name: 'Ben Ola', deactivated_at: DEACTIVATED })
    const listOf = (reviews: Review[], who = stopped, decisions: Decision[] = []) => track({ deciders: [decider('sato')], questions: [policy, bill], acts: [act('a', 'sato')], reviews, decisions, people: who }).reviewersOf('a', 'policy')!

    it('lists a stopped review as not counted, says why, and shows the account without its name', () => {
      const of = listOf([at(review('a', 'policy', 'aligned', 'clear', 'ana'), 1), at(review('a', 'policy', 'against', 'concrete', 'ben'), 2)])
      expect(of.rows.map((r) => [r.review.reviewer_id, r.notCounted])).toEqual([
        ['ana', null],
        ['ben', { why: 'stopped' }],
      ])
      expect(reviewedByLine(of)).toBe('Reviewed by a member · 1 more not counted')
      expect(notCountedLine(of.rows[1].notCounted!)).toBe('Stopped counting when an editor deactivated this account.')
      expect(reviewerOf(of.rows[1], people)).toEqual({ name: null, deactivated: true, is: 'member' })
    })

    it('does not say a stopped review’s group has not reviewed the act', () => {
      const of = listOf([at(review('a', 'policy', 'aligned', 'clear', NEWS_READER_ID), 1), at(review('a', 'policy', 'against', 'concrete', 'ben'), 2)])
      expect(of.from).toBe('agent')
      expect(readingFromLine(of)).toBe('No editor’s decision or member’s review counts here, so the reading shown comes from the news reader’s review.')
    })

    it('lists a stopped decision as stopped, and does not say no editor has decided', () => {
      const stoppedEditor = [...stopped.filter((r) => r.id !== 'ed'), reviewer('ed', 'person', { deactivated_at: DEACTIVATED, reviews_stopped_at: DEACTIVATED })]
      const fromMembers = listOf([at(review('a', 'policy', 'aligned', 'clear', 'ana'), 1)], stoppedEditor, [decision('a', 'policy', 'against', 'concrete', 'ed', '2026-11-20T10:02:00.000Z')])
      expect(fromMembers.from).toBe('person')
      expect(fromMembers.decisions.map((d) => d.notStanding)).toEqual(['stopped'])
      expect(readingFromLine(fromMembers)).toBe('No editor’s decision counts here, so the reading shown comes from a member’s review.')
      expect(notStandingLine('stopped')).toBe('Stopped counting when an editor deactivated this account.')
      const hidden = new Map(names).set('ed', { id: 'ed', display_name: 'Edie Okafor', deactivated_at: DEACTIVATED })
      expect(deciderOf(fromMembers.decisions[0], hidden)).toEqual({ name: null, deactivated: true, is: 'decided as an editor' })
      const fromAgent = listOf([at(review('a', 'policy', 'aligned', 'clear', NEWS_READER_ID), 1)], stoppedEditor, [decision('a', 'policy', 'against', 'concrete', 'ed', '2026-11-20T10:02:00.000Z')])
      expect(readingFromLine(fromAgent)).toBe('No editor’s decision or member’s review counts here, so the reading shown comes from the news reader’s review.')
    })

    it('hides the name of a deactivated reviewer whose reviews still count, and never the editors’ retired shared account', () => {
      const stillCounting = [...reviewers.filter((r) => r.id !== 'ben'), reviewer('ben', 'person', { deactivated_at: DEACTIVATED })]
      const of = listOf([at(review('a', 'policy', 'against', 'concrete', 'ben'), 2)], stillCounting)
      expect(of.rows[0].notCounted).toBeNull()
      expect(reviewerOf(of.rows[0], people)).toEqual({ name: null, deactivated: true, is: 'member' })
      const retired = new Map(people).set(EDITORS_ID, { id: EDITORS_ID, display_name: 'Editors', deactivated_at: '2026-11-26T00:00:00.000Z' })
      expect(deciderOf(listOf([], stopped, [decision('a', 'policy', 'aligned')]).decisions[0], retired).name).toBe('Editors')
    })

    it('does not name a deactivated account whose review another confirmed', () => {
      const of = listOf([{ ...at(review('a', 'policy', 'aligned', 'clear', 'ben'), 1), id: 'by-ben' }, { ...at(review('a', 'policy', 'aligned', 'clear', 'ana'), 2), based_on: 'by-ben' }])
      expect(confirmsLine(of.rows.find((r) => r.confirms)!.confirms!, people)).toBe('Made by confirming the review of a deactivated account.')
    })
  })
})
