import { describe, expect, it } from 'vitest'
import { datesIn } from '../../shared/dates.ts'
import { claimLabel, claimTag, spanOf } from './position.ts'
import { EDITORS_ID, type Act, type Decision, type Direction, type Question, type Review, type SameAct, type Weight } from '../../shared/schema.ts'
import { asShown, leadReport, readingsFrom, reviewerTiers, stoppedWork, type PutTo, type RecordEntry, type Reviewer } from './build-tracker.ts'
import { reviewToConfirm } from './own-review.ts'
import { act, decider, decision, holder, link, office, question, review, reviewer, relation, report, role, seat, setPosition, source, track } from './fixtures.ts'

const { formatDate } = datesIn('month_first')

const policy = question('policy')
const bill = question('bill', { parent_id: 'policy', kind: 'formal_act', sort: 1 })

describe("a decider's record on a question", () => {
  const tracker = track({
      deciders: [decider('ann'), decider('bob')],
      questions: [policy, bill],
      sources: [source('release'), source('paper'), source('wire')],
      acts: [
        act('speech', 'ann', { occurred_on: '2026-02-11', primary_source_id: 'release' }),
        act('signed', 'ann', { kind: 'commits', occurred_on: '2026-01-05' }),
        act('hedge', 'ann', { occurred_on: '2026-03-01' }),
        act('bob-speech', 'bob', { occurred_on: '2026-02-12' }),
      ],
      reports: [
        report('paper', 'speech', { created_at: '2026-02-12T00:00:00.000Z' }),
        report('wire', 'speech', { created_at: '2026-02-13T00:00:00.000Z' }),
        report('release', 'speech', { created_at: '2026-02-14T00:00:00.000Z' }),
        report('paper', 'signed'),
        report('paper', 'hedge'),
        report('wire', 'bob-speech'),
      ],
      reviews: [
        review('speech', 'policy', 'aligned'),
        review('signed', 'bill', 'aligned'),
        review('hedge', 'bill', 'mixed'),
        review('bob-speech', 'policy', 'against'),
      ],
    })

  it('is the readings on that question for that decider, newest act first', () => {
    expect(tracker.recordFor(policy, 'ann').map((e) => e.act.id)).toEqual(['speech', 'signed'])
    expect(tracker.recordFor(policy, 'bob').map((e) => [e.act.id, e.reading.alignment])).toEqual([['bob-speech', 'against']])
  })

  it('lists one act once however many sources report it, the record of the act itself first', () => {
    const [speech] = tracker.recordFor(policy, 'ann')
    expect(speech.reports.map((r) => r.source.id)).toEqual(['release', 'paper', 'wire'])
  })

  it('shows a reading on a sub-question on the parent only when it was written there too', () => {
    expect(tracker.recordFor(bill, 'ann').map((e) => e.act.id)).toEqual(['hedge', 'signed'])
    const signed = tracker.recordFor(policy, 'ann').find((e) => e.act.id === 'signed')
    expect(signed?.via?.id).toBe('bill')
    expect(tracker.recordFor(policy, 'ann').some((e) => e.act.id === 'hedge')).toBe(false)
  })

  it('lets one act read differently on two questions', () => {
    const both = track({
        deciders: [decider('ann')],
        questions: [policy, question('markup', { parent_id: 'policy' })],
        acts: [act('advance', 'ann')],
        reviews: [review('advance', 'markup', 'aligned'), review('advance', 'policy', 'against')],
      })
    expect(both.recordFor(both.questionById.get('markup')!, 'ann')[0].reading.alignment).toBe('aligned')
    expect(both.recordFor(policy, 'ann')[0].reading.alignment).toBe('against')
  })

  it('takes footing from the acts on the record', () => {
    const tracked = track({
        deciders: [decider('ann')],
        seats: [seat('s1')],
        roles: [role('s1', 'ann')],
        questions: [policy, bill],
        acts: [act('signed', 'ann', { kind: 'commits' })],
        reviews: [review('signed', 'bill', 'aligned', 'concrete')],
      })
    const [row] = tracked.board(bill)
    expect(row.incumbent).toMatchObject({ standing: 'aligned', footing: 'on_record' })
    expect(tracked.board(policy)[0].incumbent).toMatchObject({ standing: 'aligned', footing: 'on_record' })
  })
})

describe('asks', () => {
  const markup = question('markup', { parent_id: 'policy', sort: 5 })
  const hearing = question('hearing', { parent_id: 'policy', sort: 4, status: 'lapsed', closed_on: '2026-03-01' })
  const tracker = track({
      deciders: [decider('ann'), decider('bob'), decider('cy')],
      seats: [seat('s1'), seat('s2'), seat('s3')],
      roles: [role('s1', 'ann'), role('s2', 'bob'), role('s3', 'cy', { starts_on: '2027-05-04', certainty: 'possible', contest: 'general' })],
      questions: [policy, bill, markup, hearing],
      questionDeciders: [link('markup', 'bob', 'Chair'), link('hearing', 'ann', 'Vice chair')],
      acts: [act('bob-on-markup', 'bob')],
      reviews: [review('bob-on-markup', 'markup', 'lean_aligned')],
    })

  it('keeps asks apart from the measures put to everyone', () => {
    expect(tracker.measuresOf.get('policy')?.map((q) => q.id)).toEqual(['bill'])
    expect(tracker.asksOf.get('policy')?.map((q) => q.id)).toEqual(['markup', 'hearing'])
  })

  it('names the people each ask is put to, open asks first', () => {
    expect(tracker.keyPeople(policy).map((k) => [k.ask.id, k.contender.decider.id, k.roleLabel, k.contender.standing])).toEqual([
      ['markup', 'bob', 'Chair', 'lean_aligned'],
      ['hearing', 'ann', 'Vice chair', 'unknown'],
    ])
    expect(tracker.asksFor(policy, 'ann').map((k) => k.ask.id)).toEqual(['hearing'])
  })

  it('puts only the named people on the board of an ask', () => {
    expect(tracker.board(markup).map((r) => r.incumbent?.decider.id)).toEqual(['bob'])
    expect(tracker.board(policy)).toHaveLength(3)
    expect(tracker.appliesTo(markup, 'ann')).toBe(false)
  })
})

describe('viewing a body on a day', () => {
  const policy = question('policy')
  const markup = question('markup', { parent_id: 'policy', title: 'Will they commit to a markup?' })
  const TERM = '2027-01-03'
  const rows = {
    deciders: [decider('crapo'), decider('wyden'), decider('old'), decider('new')],
    seats: [seat('id'), seat('or'), seat('tx')],
    roles: [role('id', 'crapo'), role('or', 'wyden'), role('tx', 'old', { ends_on: TERM }), role('tx', 'new', { starts_on: TERM })],
    questions: [policy, markup],
    offices: [office('chair', { label: 'Chair, Finance' })],
    officeHolders: [holder('chair', 'crapo', null, TERM), holder('chair', 'wyden', TERM)],
    questionOffices: [{ id: 'markup:chair', question_id: 'markup', office_id: 'chair' }],
    acts: [act('crapo-refuses', 'crapo'), act('old-backs', 'old'), act('new-hedges', 'new')],
    reviews: [review('crapo-refuses', 'markup', 'against'), review('old-backs', 'policy', 'aligned'), review('new-hedges', 'policy', 'lean_aligned')],
  }
  const now = track(rows)
  const next = track(rows, '2027-01-31')

  it('fills each seat with whoever holds it that day', () => {
    const holderOf = (t: typeof now, seatId: string) => t.board(policy).find((r) => r.seat.id === seatId)?.incumbent?.decider.id
    expect(holderOf(now, 'tx')).toBe('old')
    expect(holderOf(next, 'tx')).toBe('new')
    expect(now.board(policy).map((r) => r.incumbent?.standing)).toEqual(['unknown', 'unknown', 'aligned'])
    expect(next.board(policy).map((r) => r.incumbent?.standing)).toEqual(['unknown', 'unknown', 'lean_aligned'])
  })

  it('hands the seat over on the day itself, with nobody holding it twice', () => {
    const onTheDay = track(rows, TERM)
    expect(onTheDay.rolesBySeat.get('tx')?.map((r) => r.decider_id)).toEqual(['new'])
    expect(track(rows, '2027-01-02').rolesBySeat.get('tx')?.map((r) => r.decider_id)).toEqual(['old'])
  })

  it('puts an ask of an office to whoever sits in it that day, under the title of the office', () => {
    expect(now.keyPeople(policy).map((k) => [k.contender.decider.id, k.roleLabel, k.contender.standing])).toEqual([['crapo', 'Chair, Finance', 'against']])
    expect(next.keyPeople(policy).map((k) => [k.contender.decider.id, k.roleLabel, k.contender.standing])).toEqual([['wyden', 'Chair, Finance', 'unknown']])
    expect(now.isAsk(markup)).toBe(true)
    expect([now.appliesTo(markup, 'wyden'), next.appliesTo(markup, 'wyden'), next.appliesTo(markup, 'crapo')]).toEqual([false, true, false])
    expect(next.board(markup).map((r) => r.incumbent?.decider.id)).toEqual(['wyden'])
  })

  it('gives each ask its own entry when two are put to one office', () => {
    const hearing = question('hearing', { parent_id: 'policy', sort: 1 })
    const both = track({ ...rows, questions: [...rows.questions, hearing], questionOffices: [...rows.questionOffices, { id: 'hearing:chair', question_id: 'hearing', office_id: 'chair' }] })
    const people = both.keyPeople(policy)
    expect(people.map((k) => [k.ask.id, k.contender.decider.id])).toEqual([['markup', 'crapo'], ['hearing', 'crapo']])
    expect(new Set(people.map((k) => k.key)).size).toBe(2)
  })

  it('keeps each holder their own position on the ask, and knows when they hold the office', () => {
    expect(next.standingFor(markup, 'crapo')).toBe('against')
    expect(now.tenuresOn(markup, 'wyden').map((t) => [t.office.label, t.holder.starts_on])).toEqual([['Chair, Finance', TERM]])
    expect(now.tenuresHeldBy('crapo', 'body').map((t) => t.office.id)).toEqual(['chair'])
    expect(next.tenuresHeldBy('crapo', 'body')).toEqual([])
  })

  it('still finds the seat of someone who has left or not yet arrived', () => {
    expect(next.roleIn(policy, 'old')?.seat_id).toBe('tx')
    expect(now.roleIn(policy, 'new')?.seat_id).toBe('tx')
  })
})

describe('a question put to more than one body', () => {
  const pledge = question('pledge', { body_id: 'council' })
  const rows = {
    bodies: [
      { id: 'council', slug: 'council', name: 'Council', jurisdiction: null, description: null, is_demo: false, sort: 0, next_term_on: null, next_term_label: null },
      { id: 'board', slug: 'board', name: 'Board', jurisdiction: null, description: null, is_demo: false, sort: 1, next_term_on: null, next_term_label: null },
      { id: 'elsewhere', slug: 'elsewhere', name: 'Elsewhere', jurisdiction: null, description: null, is_demo: false, sort: 2, next_term_on: null, next_term_label: null },
    ],
    deciders: [decider('ann'), decider('bob'), decider('cy')],
    seats: [seat('c1', { body_id: 'council' }), seat('c2', { body_id: 'council' }), seat('b1', { body_id: 'board' }), seat('b2', { body_id: 'board' }), seat('e1', { body_id: 'elsewhere' })],
    roles: [role('c1', 'ann'), role('c2', 'bob'), role('b1', 'ann'), role('b2', 'cy'), role('e1', 'cy')],
    questions: [pledge, question('council-only', { body_id: 'council' }), question('bill', { body_id: 'council', parent_id: 'pledge', kind: 'formal_act' as const })],
    questionBodies: [{ id: 'pledge:board', question_id: 'pledge', body_id: 'board' }],
    acts: [act('ann-pledges', 'ann')],
    reviews: [review('ann-pledges', 'pledge', 'aligned')],
    offices: [office('fundraiser', { body_id: null, label: 'Fundraiser' }), office('speaker', { body_id: 'council', label: 'Speaker' })],
    officeHolders: [holder('fundraiser', 'ann'), holder('speaker', 'ann')],
  }
  const tracker = track(rows)

  it('lists it under each body it is put to, and only those', () => {
    expect(tracker.bodiesOf(pledge).map((b) => b.id)).toEqual(['council', 'board'])
    expect(tracker.questionsIn('council').map((q) => q.id)).toEqual(['pledge', 'council-only'])
    expect(tracker.questionsIn('board').map((q) => q.id)).toEqual(['pledge'])
    expect(tracker.questionsIn('elsewhere')).toEqual([])
  })

  it("draws each body's own seats, with one answer for someone who sits in both", () => {
    expect(tracker.board(pledge).map((r) => [r.incumbent?.decider.id, r.incumbent?.standing])).toEqual([
      ['ann', 'aligned'],
      ['bob', 'unknown'],
    ])
    expect(tracker.board(pledge, 'board').map((r) => [r.incumbent?.decider.id, r.incumbent?.standing])).toEqual([
      ['ann', 'aligned'],
      ['cy', 'unknown'],
    ])
  })

  it('finds a person in the body asked for, else in another the question is put to, never one it is not', () => {
    expect(tracker.roleIn(pledge, 'ann', 'board')?.seat_id).toBe('b1')
    expect(tracker.roleIn(pledge, 'ann')?.seat_id).toBe('c1')
    expect(tracker.roleIn(pledge, 'bob', 'board')?.seat_id).toBe('c2')
    expect(tracker.roleIn(pledge, 'cy')?.seat_id).toBe('b2')
  })

  it('keeps a measure in the bodies it is put to', () => {
    expect(tracker.measuresIn(pledge, 'council').map((q) => q.id)).toEqual(['bill'])
    expect(tracker.measuresIn(pledge, 'board')).toEqual([])
  })

  it('shows a role held at large in every body, and an office of one body only there', () => {
    expect(tracker.tenuresHeldBy('ann', 'council').map((t) => t.office.label)).toEqual(['Fundraiser', 'Speaker'])
    expect(tracker.tenuresHeldBy('ann', 'board').map((t) => t.office.label)).toEqual(['Fundraiser'])
  })

  it('puts an ask of a role at large to its holder wherever they sit', () => {
    const ask = question('ask', { body_id: 'council', parent_id: 'pledge' })
    const asked = track({ ...rows, questions: [...rows.questions, ask], questionBodies: [...rows.questionBodies, { id: 'ask:board', question_id: 'ask', body_id: 'board' }], questionOffices: [{ id: 'ask:fundraiser', question_id: 'ask', office_id: 'fundraiser' }] })
    expect(asked.keyPeople(pledge, 'council').map((k) => [k.contender.decider.id, k.roleLabel, k.seat.id])).toEqual([['ann', 'Fundraiser', 'c1']])
    expect(asked.keyPeople(pledge, 'board').map((k) => [k.contender.decider.id, k.roleLabel, k.seat.id])).toEqual([['ann', 'Fundraiser', 'b1']])
  })
})

describe('how much an act counts', () => {
  const policy = question('policy')
  const bill = question('bill', { parent_id: 'policy', kind: 'formal_act', status: 'lapsed', closed_on: '2027-01-03' })
  const base = { deciders: [decider('ann')], seats: [seat('s1')], roles: [role('s1', 'ann')], questions: [policy, bill] }
  const on = (rows: Parameters<typeof track>[0], q: typeof policy, asOf?: string) => {
    const person = track({ ...base, ...rows }, asOf).board(q)[0].incumbent!
    return [person.standing, person.footing]
  }
  const cosponsored = { acts: [act('signed', 'ann', { kind: 'commits', occurred_on: '2025-04-29' })], reviews: [review('signed', 'bill', 'aligned', 'concrete')] }

  it('puts a use of office and a commitment in force on the record when they are read as concrete, and words not', () => {
    expect(on({ acts: [act('a', 'ann', { kind: 'does' })], reviews: [review('a', 'policy', 'aligned', 'concrete')] }, policy)[1]).toBe('on_record')
    expect(on({ acts: [act('a', 'ann', { kind: 'commits' })], reviews: [review('a', 'policy', 'aligned', 'concrete')] }, policy)[1]).toBe('on_record')
    expect(on({ acts: [act('a', 'ann', { kind: 'says', occurred_on: '2026-11-01' })], reviews: [review('a', 'policy', 'aligned')] }, policy)[1]).toBe('sparse')
    expect(on({ acts: [act('a', 'ann', { kind: 'says', occurred_on: '2026-11-01' })], reviews: [review('a', 'policy', 'aligned', 'concrete')] }, policy)[1]).toBe('sparse')
  })

  it('counts a vote on something else as a signal here, not as being on the record', () => {
    const rows = { acts: [act('gift', 'ann', { kind: 'does', occurred_on: '2026-07-14' })], reviews: [review('gift', 'policy', 'against', 'passing')] }
    expect(on(rows, policy)).toEqual(['lean_against', 'sparse'])
    expect(track({ ...base, ...rows }).recordFor(policy, 'ann')[0].onRecord).toBe(false)
  })

  it('reads where someone stands on a formal-act question off the acts, whatever position is set', () => {
    expect(on(cosponsored, bill)).toEqual(['aligned', 'on_record'])
    const talk = { acts: [act('talk', 'ann')], reviews: [review('talk', 'bill', 'aligned')], setPositions: [setPosition('bill', 'ann', 'aligned')] }
    expect(track({ ...base, ...talk }).listingFor(bill, 'ann')).toEqual({ standing: 'unknown', calculated: 'unknown', set: undefined })
    expect(on({ setPositions: [setPosition('bill', 'ann', 'against')], ...cosponsored }, bill)[0]).toBe('aligned')
    const both = {
      acts: [act('yes', 'ann', { kind: 'does' }), act('no', 'ann', { kind: 'does', occurred_on: '2026-02-01' })],
      reviews: [review('yes', 'bill', 'aligned', 'concrete'), review('no', 'bill', 'against', 'concrete')],
    }
    expect(on(both, bill)[0]).toBe('mixed')
  })

  it('stops counting a commitment from the day it is withdrawn', () => {
    const withdrawn = { ...cosponsored, acts: [act('signed', 'ann', { kind: 'commits', occurred_on: '2025-04-29', withdrawn_on: '2026-10-05' })] }
    expect(on(withdrawn, bill, '2026-10-04')).toEqual(['aligned', 'on_record'])
    expect(on(withdrawn, bill, '2026-10-05')[0]).toBe('unknown')
    expect(track({ ...base, ...withdrawn }).recordFor(bill, 'ann')[0].lapse).toBe('withdrawn')
    expect(on(withdrawn, policy)[1]).not.toBe('on_record')
  })

  it('works out the parent from the acts read there, so taking a commitment back takes it back', () => {
    const withdrawn = { ...cosponsored, acts: [act('signed', 'ann', { kind: 'commits', occurred_on: '2025-04-29', withdrawn_on: '2026-10-05' })] }
    const standing = (rows: Parameters<typeof track>[0], asOf?: string) => track({ ...base, ...rows }, asOf).board(policy)[0].incumbent!.standing
    expect(standing(cosponsored)).toBe('aligned')
    expect([standing(withdrawn, '2026-10-04'), standing(withdrawn)]).toEqual(['aligned', 'unknown'])
    // The measure closing does not take the commitment back.
    expect(standing(cosponsored, '2027-01-31')).toBe('aligned')
  })

  it('falls back on what is left of the record once a commitment is withdrawn', () => {
    const rows = {
      acts: [act('signed', 'ann', { kind: 'commits', occurred_on: '2025-04-29', withdrawn_on: '2026-10-05' }), act('speech', 'ann', { occurred_on: '2026-10-20' })],
      reviews: [...cosponsored.reviews, review('speech', 'policy', 'lean_aligned')],
    }
    expect(on(rows, policy)[0]).toBe('lean_aligned')
  })

  it('lets a commitment lapse on the parent when its measure closes, and keeps the measure as it stood', () => {
    expect(on(cosponsored, policy)[1]).toBe('on_record')
    expect(on(cosponsored, policy, '2027-01-31')[1]).toBe('sparse')
    expect(track({ ...base, ...cosponsored }, '2027-01-31').recordFor(policy, 'ann')[0].lapse).toBe('closed')
    expect(on(cosponsored, bill, '2027-01-31')).toEqual(['aligned', 'on_record'])
  })

  it('lists a closed question, and not an archived one or what is under it', () => {
    const shelved = question('shelved', { archived_at: '2026-01-01T00:00:00.000Z' })
    const under = question('under-shelved', { parent_id: 'shelved' })
    const closed = question('closed', { status: 'resolved', closed_on: '2025-01-03' })
    const tracker = track({ questions: [policy, shelved, under, closed] })
    expect(tracker.questions.filter(tracker.isListed).map((q) => q.id)).toEqual(['policy', 'closed'])
  })

  it('stops listing what is under a question on the day that question closes, whatever its own status', () => {
    const main = question('main', { status: 'lapsed', closed_on: '2027-01-03' })
    const questions = [main, question('open-step', { parent_id: 'main' }), question('closed-step', { parent_id: 'main', status: 'resolved', closed_on: '2025-01-03' })]
    const listedOn = (day: string) => {
      const tracker = track({ questions }, day)
      return tracker.questions.filter(tracker.isListed).map((q) => q.id)
    }
    expect(listedOn('2027-01-02')).toEqual(['main', 'open-step', 'closed-step'])
    expect(listedOn('2027-01-03')).toEqual(['main'])
  })

  it('treats a question with a closing date ahead as open until the day', () => {
    expect([track(base).isOpen(bill), track(base, '2027-01-03').isOpen(bill)]).toEqual([true, false])
  })
})

describe('a position set by editors', () => {
  const policy = question('policy')
  const base = { deciders: [decider('ann'), decider('bob')], seats: [seat('s1')], roles: [role('s1', 'ann')], questions: [policy] }
  const voted = { acts: [act('vote', 'ann', { kind: 'does', occurred_on: '2026-03-01' })], reviews: [review('vote', 'policy', 'aligned', 'concrete')] }
  const set = setPosition('policy', 'ann', 'lean_against', 'Told the caucus she will vote no.')

  it('is shown instead of the calculated one, which still reports the record', () => {
    const tracker = track({ ...base, ...voted, setPositions: [set] })
    expect(tracker.listingFor(policy, 'ann')).toEqual({ standing: 'lean_against', calculated: 'aligned', set })
    expect(tracker.standingFor(policy, 'ann')).toBe('lean_against')
    expect(tracker.board(policy)[0].incumbent).toMatchObject({ standing: 'lean_against', calculated: 'aligned', set, footing: 'on_record' })
  })

  it('is shown for someone with no record', () => {
    expect(track({ ...base, setPositions: [set] }).listingFor(policy, 'ann')).toEqual({ standing: 'lean_against', calculated: 'unknown', set })
  })

  it('leaves the calculated position showing when there is none, and for everyone else', () => {
    expect(track({ ...base, ...voted }).listingFor(policy, 'ann')).toEqual({ standing: 'aligned', calculated: 'aligned', set: undefined })
    expect(track({ ...base, ...voted, setPositions: [set] }).listingFor(policy, 'bob')).toEqual({ standing: 'unknown', calculated: 'unknown', set: undefined })
  })
})

describe('where an entry not on file yet would leave someone', () => {
  const policy = question('policy')
  const bill = question('bill', { parent_id: 'policy', kind: 'formal_act' })
  const tracker = track({
    deciders: [decider('ann')],
    questions: [policy, bill],
    acts: [act('speech', 'ann', { occurred_on: '2026-02-01' })],
    reviews: [review('speech', 'policy', 'aligned')],
    setPositions: [setPosition('policy', 'ann', 'mixed')],
  })
  const extra = (questionId: string, alignment: Direction, weight: Weight, over: Parameters<typeof act>[2] = {}): RecordEntry => {
    const added = act('added', 'ann', { occurred_on: '2026-06-01', ...over })
    return { act: added, reading: { id: `added ${questionId}`, act_id: 'added', question_id: questionId, alignment, weight, via_question_id: null }, via: undefined, reports: [], lapse: null, checked: true, onRecord: weight === 'concrete' && added.kind !== 'says' }
  }

  it('counts the entry with the record in what is calculated', () => {
    expect(tracker.listingFor(policy, 'ann').calculated).toBe('aligned')
    expect(tracker.listingFor(policy, 'ann', [extra('policy', 'against', 'clear')]).calculated).toBe('against')
    expect(tracker.listingFor(policy, 'ann', [extra('policy', 'against', 'passing')]).calculated).toBe('aligned')
    expect(tracker.listingFor(policy, 'ann', [extra('policy', 'against', 'concrete', { kind: 'does', occurred_on: '2026-01-01' })]).calculated).toBe('lean_against')
  })

  it('still shows the set position', () => {
    expect(tracker.listingFor(policy, 'ann', [extra('policy', 'against', 'clear')])).toMatchObject({ standing: 'mixed', calculated: 'against' })
  })

  it('reads a formal-act question off the entry when it binds them', () => {
    expect(tracker.listingFor(bill, 'ann', [extra('bill', 'aligned', 'concrete', { kind: 'commits' })]).standing).toBe('aligned')
    expect(tracker.listingFor(bill, 'ann', [extra('bill', 'aligned', 'clear')]).standing).toBe('unknown')
  })

  it('does not put the entry on the record', () => {
    tracker.listingFor(policy, 'ann', [extra('policy', 'against', 'clear')])
    expect(tracker.recordFor(policy, 'ann').map((e) => e.act.id)).toEqual(['speech'])
  })
})

describe('related questions', () => {
  const full = question('full')
  const step = question('step')
  const laterStep = question('later-step')
  const near = question('near')
  const tracker = track({
    questions: [full, step, laterStep, near],
    questionRelations: [relation('full', 'near', 'related'), relation('full', 'later-step', 'smaller_step', 2), relation('full', 'step', 'smaller_step', 1), relation('full', 'gone', 'smaller_step'), relation('near', 'step', 'related')],
  })
  const related = (q: typeof full) => tracker.relatedTo(q).map((r) => [r.question.id, r.kind])

  it('lists the smaller steps of a fuller proposal in their order, then its neighbours', () => {
    expect(related(full)).toEqual([
      ['step', 'smaller_step'],
      ['later-step', 'smaller_step'],
      ['near', 'related'],
    ])
  })

  it('names the fuller proposal from the side of the smaller step', () => {
    expect(related(laterStep)).toEqual([['full', 'fuller_proposal']])
    expect(related(step)).toEqual([
      ['full', 'fuller_proposal'],
      ['near', 'related'],
    ])
  })

  it('reads a related link the same way from either side', () => {
    expect(related(near)).toEqual([
      ['step', 'related'],
      ['full', 'related'],
    ])
  })

  it('is empty for a question with no links', () => {
    expect(tracker.relatedTo(question('alone'))).toEqual([])
  })
})

describe('a seat or office whose holder is not settled', () => {
  const policy = question('policy')
  const ask = question('ask', { parent_id: 'policy' })
  const TERM = '2027-01-03'
  const rows = {
    deciders: [decider('holder'), decider('leader'), decider('a'), decider('b'), decider('chair')],
    seats: [seat('recount'), seat('runoff'), seat('safe')],
    roles: [
      role('recount', 'holder', { ends_on: TERM }),
      role('recount', 'holder', { id: 'again', starts_on: TERM, certainty: 'possible' }),
      role('recount', 'leader', { starts_on: TERM, certainty: 'likely' }),
      role('runoff', 'a', { starts_on: TERM, certainty: 'possible' }),
      role('runoff', 'b', { starts_on: TERM, certainty: 'possible' }),
      role('safe', 'chair'),
    ],
    questions: [policy, ask],
    offices: [office('gavel', { label: 'Chair' })],
    officeHolders: [holder('gavel', 'chair', TERM, null, 'likely')],
    questionOffices: [{ id: 'ask:gavel', question_id: 'ask', office_id: 'gavel' }],
  }
  const seatOf = (t: ReturnType<typeof track>, id: string) => t.board(policy).find((r) => r.seat.id === id)!
  const now = track(rows)
  const next = track(rows, '2027-01-31')

  it('is certain today', () => {
    expect([seatOf(now, 'recount').incumbent?.decider.id, seatOf(now, 'recount').incumbent?.role.certainty, seatOf(now, 'recount').alternates.length]).toEqual(['holder', 'certain', 0])
  })

  it('shows whoever is likely as the holder, with the others who may hold it beside them', () => {
    const seat = seatOf(next, 'recount')
    expect([seat.incumbent?.decider.id, seat.incumbent?.role.certainty]).toEqual(['leader', 'likely'])
    expect(seat.alternates.map((a) => a.decider.id)).toEqual(['holder'])
  })

  it('shows nobody as the holder when everyone is only possible', () => {
    const seat = seatOf(next, 'runoff')
    expect(seat.incumbent).toBeUndefined()
    expect(seat.alternates.map((a) => a.decider.id)).toEqual(['a', 'b'])
  })

  it('carries how sure an office holder is onto the ask put to them', () => {
    expect(next.keyPeople(policy).map((k) => [k.contender.decider.id, k.certainty])).toEqual([['chair', 'likely']])
  })

  it("finds someone's surest seat first", () => {
    expect(next.roleIn(policy, 'holder')?.certainty).toBe('possible')
    expect(now.roleIn(policy, 'holder')?.certainty).toBe('certain')
  })
})

describe('where someone stands on the questions related to one', () => {
  const tracker = track({
    deciders: [decider('ann'), decider('bob'), decider('cy')],
    seats: [seat('s1'), seat('s2'), seat('s3')],
    roles: [role('s1', 'ann'), role('s2', 'bob'), role('s3', 'cy')],
    questions: [
      question('commons'),
      question('quarries', { parent_id: 'commons', sort: 1 }),
      question('tanks', { parent_id: 'commons', sort: 2, status: 'resolved', closed_on: '2026-02-18' }),
      question('hearing', { parent_id: 'commons', sort: 3 }),
      question('wetlands'),
      question('shelved', { archived_at: '2026-01-01T00:00:00.000Z' }),
    ],
    questionDeciders: [link('hearing', 'bob')],
    questionRelations: [relation('commons', 'wetlands', 'related'), relation('commons', 'shelved', 'related', 1)],
    acts: [act('ann-on-tanks', 'ann'), act('ann-on-wetlands', 'ann'), act('ann-on-shelved', 'ann'), act('bob-at-hearing', 'bob'), act('cy-on-quarries', 'cy')],
    reviews: [
      review('ann-on-tanks', 'tanks', 'aligned'),
      review('ann-on-wetlands', 'wetlands', 'against'),
      review('ann-on-shelved', 'shelved', 'aligned'),
      review('bob-at-hearing', 'hearing', 'lean_aligned'),
      review('cy-on-quarries', 'quarries', 'aligned'),
    ],
  })
  const nearby = (questionId: string, deciderId: string) => tracker.nearbyStandings(tracker.questionById.get(questionId)!, deciderId).map((r) => [r.question.id, r.standing])

  it('lists their standing on a closed measure beside this one and on a linked question', () => {
    expect(nearby('quarries', 'ann')).toEqual([
      ['commons', 'aligned'],
      ['tanks', 'aligned'],
      ['wetlands', 'against'],
    ])
  })

  it('lists the measures under a main question, and an ask put to them', () => {
    expect(nearby('commons', 'ann')).toEqual([
      ['tanks', 'aligned'],
      ['wetlands', 'against'],
    ])
    expect(nearby('quarries', 'bob')).toEqual([['hearing', 'lean_aligned']])
  })

  it('leaves out the question itself, an archived question, questions they have no record on, and an ask put to someone else', () => {
    expect(nearby('quarries', 'cy')).toEqual([['commons', 'aligned']])
    expect(nearby('tanks', 'cy')).toEqual([['commons', 'aligned'], ['quarries', 'aligned']])
    expect(nearby('tanks', 'ann')).toEqual([['commons', 'aligned'], ['wetlands', 'against']])
  })
})

describe('one kind of claim on a seat', () => {
  const policy = question('policy')
  const ELECTION = '2027-05-04'
  const rows = {
    deciders: [decider('sitting'), decider('running'), decider('elect')],
    seats: [seat('open'), seat('won')],
    roles: [
      role('open', 'sitting'),
      role('open', 'running', { starts_on: ELECTION, certainty: 'possible', contest: 'general' }),
      role('won', 'sitting', { id: 'won:sitting', ends_on: '2027-01-03' }),
      role('won', 'elect', { starts_on: '2027-01-03' }),
    ],
    questions: [policy],
    acts: [act('running-says', 'running')],
    reviews: [review('running-says', 'policy', 'aligned')],
  }
  const seatOf = (t: ReturnType<typeof track>, id: string) => t.board(policy).find((r) => r.seat.id === id)!
  const now = track(rows)

  it('lists a challenger and a member-elect the same way: as claims that start later', () => {
    expect(seatOf(now, 'open').upcoming.map((c) => [c.decider.id, c.role.certainty, c.standing])).toEqual([['running', 'possible', 'aligned']])
    expect(seatOf(now, 'won').upcoming.map((c) => [c.decider.id, c.role.certainty])).toEqual([['elect', 'certain']])
    expect(seatOf(now, 'open').incumbent?.decider.id).toBe('sitting')
  })

  it('turns a claim into the holding, or a possible one, once its day comes', () => {
    const later = track(rows, '2027-06-01')
    expect([seatOf(later, 'won').incumbent?.decider.id, seatOf(later, 'won').upcoming.length]).toEqual(['elect', 0])
    expect(seatOf(later, 'open').incumbent?.decider.id).toBe('sitting')
    expect(seatOf(later, 'open').alternates.map((c) => c.decider.id)).toEqual(['running'])
  })

  it('says where each claim stands in the same words whoever holds it', () => {
    const say = (r: Parameters<typeof claimLabel>[0], day = '2026-11-19') => [claimLabel(r, day, formatDate), claimTag(r, day, formatDate)]
    const claim = (over: object) => ({ starts_on: null, ends_on: null, certainty: 'certain' as const, contest: null, ...over })
    expect(say(claim({}))).toEqual(['holds the seat', 'now'])
    expect(say(claim({ ends_on: '2027-01-03' }))[0]).toBe('holds the seat until Jan 3, 2027')
    expect(say(claim({ starts_on: '2027-01-03' }))).toEqual(['takes the seat Jan 3, 2027', 'from Jan 3, 2027'])
    expect(say(claim({ starts_on: '2027-01-03', certainty: 'likely', contest: 'recount' }))).toEqual(['likely to take the seat Jan 3, 2027, recount pending', 'likely from Jan 3, 2027'])
    expect(say(claim({ starts_on: '2027-01-03', certainty: 'possible', contest: 'runoff' }))).toEqual(['may take the seat Jan 3, 2027, runoff pending', 'runoff'])
    expect(say(claim({ starts_on: '2027-05-04', certainty: 'possible', contest: 'general' }))).toEqual(['running in the general election', 'general election'])
    expect(say(claim({ ends_on: '2027-01-03' }), '2027-02-01')[0]).toBe('held the seat until Jan 3, 2027')
    expect(say(claim({ starts_on: '2027-05-04', ends_on: '2026-11-10', certainty: 'possible', contest: 'general' }))[0]).toBe('no longer in line for the seat since Nov 10, 2026')
  })

  it('lists a claim ended before its start only until the day it ended, and never as a holding', () => {
    const withdrawn = { ...rows, roles: rows.roles.map((r) => (r.decider_id === 'running' ? { ...r, ends_on: '2026-11-10' } : r)) }
    expect(seatOf(track(withdrawn, '2026-11-01'), 'open').upcoming.map((c) => c.decider.id)).toEqual(['running'])
    expect(seatOf(track(withdrawn), 'open').upcoming).toEqual([])
    expect(seatOf(track(withdrawn, '2027-06-01'), 'open').alternates).toEqual([])
  })
})

describe('readingsFrom', () => {
  const policy = question('policy')
  const bill = question('bill', { parent_id: 'policy', kind: 'formal_act' })
  const rider = question('rider', { parent_id: 'policy', against_parent: true })
  const clause = question('clause', { parent_id: 'bill' })
  const questions = new Map([policy, bill, rider, clause].map((q) => [q.id, q]))
  const tierOf = reviewerTiers([...[EDITORS_ID, 'a-reader', 'one', 'two', 'ed'].map((id) => reviewer(id)), ...['news-reader', 'model'].map((id) => reviewer(id, 'agent'))])
  const counting = () => false
  const shown = (reviews: Review[], decisions: Decision[] = []) => readingsFrom(reviews, decisions, questions, tierOf, counting).map((r) => [r.act_id, r.question_id, r.alignment, r.weight, r.via_question_id])
  const later = '2026-02-01T00:00:00.000Z'

  it("counts a review in its author's tier: a person over an agent, and a reviewer with no row with the agents", () => {
    expect(shown([review('a', 'policy', 'aligned', 'clear', 'news-reader'), review('a', 'policy', 'against', 'clear', 'one')])).toEqual([['a', 'policy', 'against', 'clear', null]])
    expect(shown([review('a', 'policy', 'aligned', 'clear', 'nobody-on-file'), review('a', 'policy', 'against', 'clear', 'one')])).toEqual([['a', 'policy', 'against', 'clear', null]])
    expect(shown([review('a', 'policy', 'aligned', 'clear', 'nobody-on-file'), review('a', 'policy', 'against', 'clear', 'news-reader')])).toEqual([['a', 'policy', 'mixed', 'clear', null]])
  })

  it("takes a person's review over an agent's, and an agent's when it is all there is", () => {
    expect(shown([review('a', 'policy', 'against', 'concrete', 'model'), review('a', 'policy', 'aligned', 'clear', 'a-reader')])).toEqual([['a', 'policy', 'aligned', 'clear', null]])
    expect(shown([review('a', 'policy', 'against', 'concrete', 'model')])).toEqual([['a', 'policy', 'against', 'concrete', null]])
  })

  it('averages the reviews of people when no editor has decided', () => {
    expect(shown([review('a', 'policy', 'mixed', 'clear', 'one'), review('a', 'policy', 'against', 'clear', 'two')])).toEqual([['a', 'policy', 'lean_against', 'clear', null]])
  })

  it("takes an editor's decision over any number of reviews", () => {
    const reviews = [review('a', 'policy', 'aligned', 'clear', 'one'), review('a', 'policy', 'aligned', 'clear', 'two'), review('a', 'policy', 'aligned', 'concrete', 'model')]
    expect(shown(reviews, [decision('a', 'policy', 'against', 'passing')])).toEqual([['a', 'policy', 'against', 'passing', null]])
  })

  it('drops the act from the question when an editor decided it says nothing there, whatever the reviews say', () => {
    expect(shown([review('a', 'policy', 'aligned', 'concrete', 'model'), review('a', 'policy', 'aligned', 'clear', 'one')], [decision('a', 'policy', null)])).toEqual([])
  })

  it('takes the latest decision, without averaging it with an earlier one, in whatever order they come', () => {
    const first = decision('a', 'policy', 'aligned', 'concrete', 'ed')
    const second = decision('a', 'policy', 'against', 'clear', EDITORS_ID, later)
    for (const decisions of [[first, second], [second, first]]) expect(shown([], decisions)).toEqual([['a', 'policy', 'against', 'clear', null]])
    expect(shown([], [first, decision('a', 'policy', null, null, EDITORS_ID, later)])).toEqual([])
    expect(shown([], [decision('a', 'policy', null, null, 'ed'), decision('a', 'policy', 'aligned', 'clear', EDITORS_ID, later)])).toEqual([['a', 'policy', 'aligned', 'clear', null]])
  })

  it('takes the decision with the later id when two carry the same time', () => {
    const one = { ...decision('a', 'policy', 'aligned'), id: 'd1' }
    const two = { ...decision('a', 'policy', 'against'), id: 'd2' }
    for (const decisions of [[one, two], [two, one]]) expect(shown([], decisions)).toEqual([['a', 'policy', 'against', 'clear', null]])
  })

  it('counts a review by someone who has also decided as a review like any other', () => {
    expect(shown([review('a', 'policy', 'aligned', 'clear', 'ed'), review('a', 'policy', 'against', 'clear', 'one')])).toEqual([['a', 'policy', 'mixed', 'clear', null]])
  })

  it('carries being aligned on a sub-question up as aligned, at the same weight, through every question above, whichever verb it is asked with', () => {
    expect(shown([review('a', 'bill', 'aligned', 'concrete')])).toEqual([
      ['a', 'bill', 'aligned', 'concrete', null],
      ['a', 'policy', 'aligned', 'concrete', 'bill'],
    ])
    expect(shown([review('a', 'rider', 'aligned', 'concrete')])).toContainEqual(['a', 'policy', 'aligned', 'concrete', 'rider'])
    expect(shown([review('a', 'clause', 'aligned', 'clear')])).toEqual([
      ['a', 'clause', 'aligned', 'clear', null],
      ['a', 'bill', 'aligned', 'clear', 'clause'],
      ['a', 'policy', 'aligned', 'clear', 'clause'],
    ])
    expect(shown([], [decision('a', 'bill', 'aligned', 'concrete')])).toEqual([
      ['a', 'bill', 'aligned', 'concrete', null],
      ['a', 'policy', 'aligned', 'concrete', 'bill'],
    ])
    expect(shown([], [decision('a', 'clause', 'aligned', 'clear')])).toEqual([
      ['a', 'clause', 'aligned', 'clear', null],
      ['a', 'bill', 'aligned', 'clear', 'clause'],
      ['a', 'policy', 'aligned', 'clear', 'clause'],
    ])
    // A decision on the question between stops it there: what that decision says is what carries on up.
    expect(shown([], [decision('a', 'clause', 'aligned', 'clear'), decision('a', 'bill', 'mixed', 'clear')])).toEqual([
      ['a', 'clause', 'aligned', 'clear', null],
      ['a', 'bill', 'mixed', 'clear', null],
    ])
  })

  it('carries nothing up from a passing review or decision, or from anything but aligned', () => {
    expect(shown([review('a', 'bill', 'aligned', 'passing')])).toEqual([['a', 'bill', 'aligned', 'passing', null]])
    expect(shown([review('a', 'bill', 'mixed', 'concrete')])).toEqual([['a', 'bill', 'mixed', 'concrete', null]])
    expect(shown([], [decision('a', 'bill', 'aligned', 'passing')])).toEqual([['a', 'bill', 'aligned', 'passing', null]])
    expect(shown([], [decision('a', 'bill', 'mixed', 'concrete')])).toEqual([['a', 'bill', 'mixed', 'concrete', null]])
    expect(shown([], [decision('a', 'bill', null)])).toEqual([])
    expect(shown([review('a', 'rider', 'against', 'concrete')])).toEqual([['a', 'rider', 'against', 'concrete', null]])
    expect(shown([], [decision('a', 'rider', 'against', 'concrete')])).toEqual([['a', 'rider', 'against', 'concrete', null]])
  })

  it('keeps a review made on the parent directly over what the sub-question implies, whichever comes first', () => {
    const onBill = review('a', 'bill', 'aligned', 'concrete')
    const onPolicy = review('a', 'policy', 'mixed', 'clear')
    for (const reviews of [[onBill, onPolicy], [onPolicy, onBill]]) {
      expect(shown(reviews)).toContainEqual(['a', 'policy', 'mixed', 'clear', null])
      expect(shown(reviews)).toHaveLength(2)
    }
  })

  it('keeps a decision made on the parent over one a sub-question implies there, whichever is later', () => {
    const onBill = decision('a', 'bill', 'aligned', 'concrete', EDITORS_ID, later)
    const onPolicy = decision('a', 'policy', 'mixed', 'clear')
    expect(shown([], [onBill, onPolicy])).toContainEqual(['a', 'policy', 'mixed', 'clear', null])
    expect(shown([], [onBill, decision('a', 'policy', null)]).filter((r) => r[1] === 'policy')).toEqual([])
  })

  it('carries up once from two sub-questions, in whatever order the rows come', () => {
    const onBill = review('a', 'bill', 'aligned', 'concrete')
    const onRider = review('a', 'rider', 'aligned', 'concrete')
    for (const reviews of [[onBill, onRider], [onRider, onBill]]) {
      expect(readingsFrom(reviews, [], questions, tierOf, counting).filter((r) => r.question_id === 'policy')).toMatchObject([{ alignment: 'aligned', via_question_id: 'bill' }])
    }
    const decided = [decision('a', 'bill', 'aligned', 'concrete'), decision('a', 'rider', 'aligned', 'concrete')]
    for (const decisions of [decided, [...decided].reverse()]) {
      expect(readingsFrom([], decisions, questions, tierOf, counting).filter((r) => r.question_id === 'policy')).toMatchObject([{ alignment: 'aligned', via_question_id: 'bill' }])
    }
  })

  it("carries up each reviewer's own review, so only an aligned one says anything on the parent", () => {
    const reviews = [review('a', 'bill', 'aligned', 'concrete', 'one'), review('a', 'bill', 'against', 'concrete', 'two')]
    expect(shown(reviews)).toEqual([
      ['a', 'bill', 'mixed', 'concrete', null],
      ['a', 'policy', 'aligned', 'concrete', 'bill'],
    ])
  })

  it("puts a decision's implied reading on the parent ahead of a person's review there", () => {
    expect(shown([review('a', 'policy', 'against', 'clear', 'a-reader')], [decision('a', 'bill', 'aligned', 'concrete')])).toContainEqual(['a', 'policy', 'aligned', 'concrete', 'bill'])
  })

  it('carries a review up no further than a question an editor has decided, whatever the decision says', () => {
    const onClause = review('a', 'clause', 'aligned', 'clear', 'one')
    for (const onBill of [decision('a', 'bill', 'against', 'clear'), decision('a', 'bill', null), decision('a', 'bill', 'aligned', 'passing')]) {
      expect(shown([onClause], [onBill]).filter((r) => r[1] !== 'bill')).toEqual([['a', 'clause', 'aligned', 'clear', null]])
    }
    // With no decision between, it reaches the top.
    expect(shown([onClause])).toContainEqual(['a', 'policy', 'aligned', 'clear', 'clause'])
  })

  it('lists a review under the decided question it stopped at as not counting, and not under the question above', () => {
    const rows = { deciders: [decider('ann')], questions: [policy, bill, clause], acts: [act('a', 'ann')], people: [reviewer(EDITORS_ID), reviewer('one')] }
    const t = track({ ...rows, reviews: [review('a', 'clause', 'aligned', 'clear', 'one'), review('a', 'policy', 'mixed', 'clear', EDITORS_ID)], decisions: [decision('a', 'bill', 'against', 'clear')] })
    expect(t.reviewersOf('a', 'bill')!.rows.map((r) => [r.review.reviewer_id, r.via?.id, r.notCounted])).toEqual([['one', 'clause', { why: 'decided' }]])
    expect(t.reviewersOf('a', 'policy')!.rows.map((r) => r.review.reviewer_id)).toEqual([EDITORS_ID])
  })

  it('carries no review up from a sub-question an editor has decided', () => {
    const supports = review('a', 'bill', 'aligned', 'concrete', 'one')
    expect(shown([supports], [decision('a', 'bill', 'mixed', 'clear')])).toEqual([['a', 'bill', 'mixed', 'clear', null]])
    expect(shown([supports], [decision('a', 'bill', null)])).toEqual([])
  })
})

describe('acts an editor found to be the same', () => {
  const policy = question('policy')
  const markup = question('markup', { parent_id: 'policy' })
  const same = (actId: string, sameAsId: string): SameAct => ({ act_id: actId, same_as_id: sameAsId, marked_by: EDITORS_ID, marked_at: '2026-11-25T00:00:00.000Z' })
  const rows = {
    deciders: [decider('ann'), decider('bob')],
    questions: [policy, markup],
    sources: [source('paper'), source('wire'), source('release')],
    acts: [act('feb-11', 'ann', { occurred_on: '2026-02-11' }), act('feb-11-again', 'ann', { occurred_on: '2026-02-12', primary_source_id: 'release' }), act('other', 'bob')],
    reports: [report('paper', 'feb-11'), report('paper', 'feb-11-again', { excerpt: 'As the paper put it.' }), report('wire', 'feb-11-again'), report('release', 'feb-11-again')],
    reviews: [review('feb-11', 'policy', 'aligned'), { ...review('feb-11-again', 'policy', 'lean_aligned'), updated_at: '2026-03-01T00:00:00.000Z' }, review('feb-11-again', 'markup', 'against')],
  }
  const marked = track({ ...rows, sameActs: [same('feb-11-again', 'feb-11')] })

  it('shows one entry with every source, the record of the act first', () => {
    const record = marked.recordFor(policy, 'ann')
    expect(record.map((e) => e.act.id)).toEqual(['feb-11'])
    expect(record[0].act.primary_source_id).toBe('release')
    expect(record[0].reports.map((r) => r.source.id)).toEqual(['release', 'paper', 'wire'])
  })

  it('keeps the words each source printed, and one report per source', () => {
    const words = marked.shownReports.filter((r) => r.act_id === 'feb-11').map((r) => [r.source_id, r.excerpt])
    expect(words.sort()).toEqual([
      ['paper', null],
      ['release', 'feb-11-again'],
      ['wire', 'feb-11-again'],
    ])
  })

  it("counts each reviewer once, their review of the shown act over a later one of the act shown as it, and reads the other act's questions there too", () => {
    expect(marked.readings.filter((r) => r.act_id === 'feb-11').map((r) => [r.question_id, r.alignment]).sort()).toEqual([
      ['markup', 'against'],
      ['policy', 'aligned'],
    ])
    expect(marked.readings.some((r) => r.act_id === 'feb-11-again')).toBe(false)
  })

  it('changes no row, and shows both acts again once the mark is taken away', () => {
    expect(marked.acts).toEqual(rows.acts)
    expect(marked.reviews).toEqual(rows.reviews)
    const apart = track(rows)
    expect(apart.recordFor(policy, 'ann').map((e) => e.act.id)).toEqual(['feb-11-again', 'feb-11'])
  })

  it('still finds the act shown as another, for a proposal that names it', () => {
    expect(marked.actById.get('feb-11-again')?.id).toBe('feb-11-again')
    expect(marked.shownAs('feb-11-again')).toBe('feb-11')
    expect(marked.actsByDecider.get('ann')?.map((a) => a.id)).toEqual(['feb-11'])
  })

  it('follows one act marked as another that is itself marked, and leaves a loop as it is', () => {
    const chain = asShown({ ...rows, acts: [...rows.acts, act('feb-11-third', 'ann')], sameActs: [same('feb-11-third', 'feb-11-again'), same('feb-11-again', 'feb-11')] })
    expect(chain.shownAs('feb-11-third')).toBe('feb-11')
    const loop = asShown({ ...rows, sameActs: [same('feb-11', 'feb-11-again'), same('feb-11-again', 'feb-11')] })
    expect([loop.shownAs('feb-11'), loop.shownAs('feb-11-again')]).toEqual(['feb-11', 'feb-11-again'])
  })
})

describe('an act with no date yet', () => {
  const policy = question('policy')
  const rows = {
    deciders: [decider('ann')],
    questions: [policy],
    seats: [seat('s1')],
    roles: [role('s1', 'ann')],
    acts: [act('dated', 'ann', { occurred_on: '2026-03-01' }), act('undated', 'ann', { occurred_on: null, kind: 'does' })],
    reviews: [review('dated', 'policy', 'aligned'), review('undated', 'policy', 'against', 'concrete')],
  }

  it('does not put someone on the record as having done the thing a question asks about until it is dated', () => {
    const bill = question('bill', { kind: 'formal_act' })
    const signed = { ...rows, questions: [policy, bill], acts: [act('signed', 'ann', { kind: 'commits', occurred_on: null })], reviews: [review('signed', 'bill', 'aligned', 'concrete')] }
    expect(track(signed).standingFor(bill, 'ann')).toBe('unknown')
    expect(track({ ...signed, acts: [act('signed', 'ann', { kind: 'commits', occurred_on: '2026-05-01' })] }).standingFor(bill, 'ann')).toBe('aligned')
  })

  it('is on the record after every dated act, and counts toward nothing until it is dated', () => {
    const t = track(rows)
    expect(t.recordFor(policy, 'ann').map((e) => e.act.id)).toEqual(['dated', 'undated'])
    expect(t.standingFor(policy, 'ann')).toBe('aligned')
    expect(t.board(policy)[0].incumbent!.footing).toBe('sparse')
    const dated = track({ ...rows, acts: [rows.acts[0], { ...rows.acts[1], occurred_on: '2026-04-01' }] })
    expect(dated.standingFor(policy, 'ann')).toBe('against')
  })
})

describe('editorsVerdict', () => {
  const policy = question('policy')
  const bill = question('bill', { parent_id: 'policy', kind: 'formal_act' })
  const rows = { deciders: [decider('ann')], questions: [policy, bill], acts: [act('a', 'ann'), act('b', 'ann')], people: [reviewer(EDITORS_ID), reviewer('ed'), reviewer('model', 'agent')] }
  const same = (actId: string, sameAsId: string): SameAct => ({ act_id: actId, same_as_id: sameAsId, marked_by: EDITORS_ID, marked_at: 't' })
  const later = '2026-02-01T00:00:00.000Z'

  it('is waiting with only reviews, published with a decision that gives a reading, and turned down when the decision is that it says nothing', () => {
    expect(track({ ...rows, reviews: [review('a', 'policy', 'aligned', 'clear', 'model'), review('a', 'policy', 'aligned', 'clear', 'ed')] }).editorsVerdict('a', 'policy')).toBe('waiting')
    expect(track({ ...rows, decisions: [decision('a', 'policy', 'aligned')] }).editorsVerdict('a', 'policy')).toBe('published')
    expect(track({ ...rows, decisions: [decision('a', 'policy', null)] }).editorsVerdict('a', 'policy')).toBe('turned_down')
  })

  it('goes by the latest decision, so a turn-down can be published later and the other way round', () => {
    expect(track({ ...rows, decisions: [decision('a', 'policy', null), decision('a', 'policy', 'aligned', 'clear', 'ed', later)] }).editorsVerdict('a', 'policy')).toBe('published')
    expect(track({ ...rows, decisions: [decision('a', 'policy', 'aligned'), decision('a', 'policy', null, null, 'ed', later)] }).editorsVerdict('a', 'policy')).toBe('turned_down')
  })

  it('is the same whatever the decision’s author is now, since nothing about their role is read', () => {
    const decided = { ...rows, decisions: [decision('a', 'policy', 'aligned', 'clear', 'ed')] }
    expect(track(decided).editorsVerdict('a', 'policy')).toBe('published')
    expect(track({ ...decided, people: [reviewer('ed', 'agent')] }).editorsVerdict('a', 'policy')).toBe('published')
    expect(track({ ...decided, people: [] }).editorsVerdict('a', 'policy')).toBe('published')
  })

  it('follows a same-act mark to the decision on the act it is shown as', () => {
    const marked = track({ ...rows, decisions: [decision('b', 'policy', 'against')], sameActs: [same('a', 'b')] })
    expect(marked.editorsVerdict('a', 'policy')).toBe('published')
  })

  it('takes a decision made on the shown act over a later one made on an act shown as it', () => {
    const marked = track({ ...rows, decisions: [decision('b', 'policy', 'against'), decision('a', 'policy', null, null, EDITORS_ID, later)], sameActs: [same('a', 'b')] })
    expect(marked.editorsVerdict('a', 'policy')).toBe('published')
    expect(marked.readings).toMatchObject([{ act_id: 'b', alignment: 'against' }])
  })

  it('takes a decision made on an act shown as another where the shown act has none', () => {
    const marked = track({ ...rows, decisions: [decision('a', 'policy', 'aligned')], sameActs: [same('a', 'b')] })
    expect(marked.editorsVerdict('b', 'policy')).toBe('published')
    expect(marked.readings).toMatchObject([{ act_id: 'b', alignment: 'aligned' }])
  })

  it('does not take a decision a sub-question implies for a decision on the question itself', () => {
    const t = track({ ...rows, decisions: [decision('a', 'bill', 'aligned', 'concrete')] })
    expect(t.editorsVerdict('a', 'bill')).toBe('published')
    expect(t.editorsVerdict('a', 'policy')).toBe('waiting')
  })

  it('marks a record entry checked by the decision on the sub-question it was read through', () => {
    const t = track({ ...rows, decisions: [decision('a', 'bill', 'aligned', 'concrete')] })
    expect(t.recordFor(policy, 'ann').map((e) => [e.act.id, e.via?.id, e.checked])).toEqual([['a', 'bill', true]])
    expect(track({ ...rows, reviews: [review('a', 'bill', 'aligned', 'concrete', 'model')] }).recordFor(policy, 'ann')[0].checked).toBe(false)
  })

  it('marks an entry not checked where only reviews give it a reading, an editor’s own review included', () => {
    const t = track({ ...rows, reviews: [review('a', 'policy', 'aligned', 'clear', 'ed')] })
    expect(t.recordFor(policy, 'ann').map((e) => e.checked)).toEqual([false])
  })
})

describe('a copied review its author changed after the migration', () => {
  const policy = question('policy')
  const rows = { deciders: [decider('ann')], questions: [policy], acts: [act('a', 'ann')], people: [reviewer('ed')] }
  const copied = decision('a', 'policy', 'aligned', 'clear', 'ed', '2026-01-01T00:00:00.000Z')
  const asCopied = { ...review('a', 'policy', 'aligned', 'clear', 'ed'), id: copied.id, updated_at: copied.decided_at }

  it('is left out while it is as it was copied, and its row is still found for its author', () => {
    const t = track({ ...rows, decisions: [copied], reviews: [asCopied] })
    expect(t.reviewsOn('a', 'policy')).toEqual([])
    expect(t.reviewBy('ed', 'a', 'policy')).toBe(asCopied)
  })

  it('is its author’s review again once changed, and does not count while the decision stands', () => {
    const changed = { ...asCopied, alignment: 'against' as const, updated_at: '2026-06-01T00:00:00.000Z' }
    const t = track({ ...rows, decisions: [copied], reviews: [changed] })
    expect(t.reviewsOn('a', 'policy').map((r) => r.review.id)).toEqual([copied.id])
    expect(t.readings).toMatchObject([{ alignment: 'aligned' }])
    expect(t.reviewersOf('a', 'policy')!.rows.map((r) => r.notCounted)).toEqual([{ why: 'decided' }])
  })
})

describe('what the decisions on an act come to, for a member to confirm', () => {
  const policy = question('policy')
  const bill = question('bill', { parent_id: 'policy', kind: 'formal_act' })
  const rows = { deciders: [decider('ann')], questions: [policy, bill], acts: [act('a', 'ann'), act('b', 'ann')], people: [reviewer(EDITORS_ID), reviewer('ed'), reviewer('mia')] }

  it('is nothing where no decision stands, whatever the reviews say', () => {
    expect(track({ ...rows, reviews: [review('a', 'policy', 'aligned', 'clear', 'mia')] }).decidedAs('a', 'policy')).toBeUndefined()
    expect(track({ ...rows, people: [reviewer('ed', 'person', { deactivated_at: '2026-03-01T00:00:00.000Z', reviews_stopped_at: '2026-03-01T00:00:00.000Z' })], decisions: [decision('a', 'policy', 'aligned', 'clear', 'ed')] }).decidedAs('a', 'policy')).toBeUndefined()
  })

  it('is the standing decision made on the question, a decision that the act says nothing included', () => {
    expect(track({ ...rows, decisions: [decision('a', 'policy', 'against', 'concrete')] }).decidedAs('a', 'policy')).toMatchObject({ alignment: 'against', weight: 'concrete' })
    expect(track({ ...rows, decisions: [decision('a', 'policy', null)] }).decidedAs('a', 'policy')).toMatchObject({ alignment: null, weight: null })
  })

  it('is what a decision on a sub-question carries up to the question, not a review given there', () => {
    const t = track({ ...rows, decisions: [decision('a', 'bill', 'aligned', 'concrete')], reviews: [review('a', 'policy', 'against', 'clear', 'mia')] })
    expect(t.decidedAs('a', 'policy')).toMatchObject({ alignment: 'aligned', weight: 'concrete' })
    expect(t.readings.find((r) => r.question_id === 'policy')).toMatchObject({ alignment: 'aligned' })
  })

  it('is nothing on the question where the decision on a sub-question is against it or only in passing', () => {
    expect(track({ ...rows, decisions: [decision('a', 'bill', 'against', 'concrete')] }).decidedAs('a', 'policy')).toBeUndefined()
    expect(track({ ...rows, decisions: [decision('a', 'bill', 'aligned', 'passing')] }).decidedAs('a', 'policy')).toBeUndefined()
  })

  it('follows a same-act mark', () => {
    const marked = track({ ...rows, decisions: [decision('b', 'policy', 'mixed', 'passing')], sameActs: [{ act_id: 'a', same_as_id: 'b', marked_by: EDITORS_ID, marked_at: 't' }] })
    expect(marked.decidedAs('a', 'policy')).toMatchObject({ alignment: 'mixed', weight: 'passing' })
  })
})

describe('a review the migration to decisions copied', () => {
  const policy = question('policy')
  const copied = review('a', 'policy', 'aligned', 'concrete', 'ed')
  const rows = { deciders: [decider('ann')], questions: [policy], acts: [act('a', 'ann')], people: [reviewer('ed'), reviewer('mia')], reviews: [copied, review('a', 'policy', 'against', 'clear', 'mia')] }
  const asDecision: Decision = { id: copied.id, act_id: 'a', question_id: 'policy', alignment: 'aligned', weight: 'concrete', decided_by: 'ed', decided_at: copied.updated_at }

  it('is left out of the reviews, so it is listed once, as the decision', () => {
    const t = track({ ...rows, decisions: [asDecision] })
    const of = t.reviewersOf('a', 'policy')!
    expect(of.decisions.map((d) => d.decision.id)).toEqual([copied.id])
    expect(of.rows.map((r) => r.review.reviewer_id)).toEqual(['mia'])
    expect(t.reviewsOn('a', 'policy').map((r) => r.review.reviewer_id)).toEqual(['mia'])
    expect(t.reviews.map((r) => r.reviewer_id)).toEqual(['mia'])
  })

  it('does not come back as a review when a later decision replaces the one it was copied into', () => {
    const t = track({ ...rows, decisions: [asDecision, decision('a', 'policy', null, null, EDITORS_ID, '2026-02-01T00:00:00.000Z')] })
    expect(t.readings).toEqual([])
  })

  it('is still found as the row a proposal put forward', () => {
    expect(track({ ...rows, decisions: [asDecision] }).reviewBy('ed', 'a', 'policy')).toEqual(copied)
  })
})

describe('the questions put to one person', () => {
  const TERM = '2027-01-03'
  const council = { id: 'council', slug: 'council', name: 'Council', jurisdiction: null, description: null, is_demo: false, sort: 0, next_term_on: TERM, next_term_label: 'Next council' }
  const board = { ...council, id: 'board', slug: 'board', name: 'Board', sort: 1, next_term_on: null, next_term_label: null }
  const elsewhere = { ...council, id: 'elsewhere', slug: 'elsewhere', name: 'Elsewhere', sort: 2, next_term_on: null, next_term_label: null }
  const fares = question('fares', { body_id: 'council', sort: 1 })
  const pledge = question('pledge', { body_id: 'council', kind: 'formal_act', sort: 2 })
  const upperOnly = question('upper-only', { body_id: 'council', chamber: 'Upper', sort: 3 })
  const harbour = question('harbour', { body_id: 'elsewhere' })
  const shelved = question('shelved', { body_id: 'council', archived_at: '2026-06-01T00:00:00.000Z' })
  const ordinance = question('ordinance', { body_id: 'council', parent_id: 'fares', kind: 'formal_act', sort: 1 })
  const upperBill = question('upper-bill', { body_id: 'council', parent_id: 'fares', kind: 'formal_act', chamber: 'Upper', sort: 2 })
  const budget = question('budget', { body_id: 'council', parent_id: 'fares', closed_on: TERM, status: 'lapsed', sort: 3 })
  const markup = question('markup', { body_id: 'council', parent_id: 'fares', sort: 4 })
  const note = question('note', { body_id: 'council', parent_id: 'fares', sort: 5, status: 'resolved', closed_on: '2026-10-30' })
  const rows = {
    bodies: [council, board, elsewhere],
    deciders: [decider('ann'), decider('bob'), decider('cy'), decider('dee'), decider('new')],
    seats: [seat('w1', { body_id: 'council', chamber: 'Lower' }), seat('w2', { body_id: 'council', chamber: 'Lower' }), seat('b1', { body_id: 'board' }), seat('e1', { body_id: 'elsewhere' })],
    roles: [
      role('w1', 'ann'),
      role('b1', 'ann'),
      role('w2', 'bob', { ends_on: TERM }),
      role('w2', 'new', { starts_on: TERM, certainty: 'likely', contest: 'recount' }),
      role('e1', 'cy'),
    ],
    questions: [fares, pledge, upperOnly, harbour, shelved, ordinance, upperBill, budget, markup, note],
    questionBodies: [{ id: 'pledge:board', question_id: 'pledge', body_id: 'board' }],
    questionDeciders: [link('note', 'ann', 'Budget chair')],
    offices: [office('chair', { body_id: 'council', label: 'Committee chair' })],
    officeHolders: [holder('chair', 'bob', null, TERM), holder('chair', 'ann', TERM, null, 'likely')],
    questionOffices: [{ id: 'markup:chair', question_id: 'markup', office_id: 'chair' }],
    sources: [source('paper')],
    acts: [
      act('ann-speech', 'ann', { occurred_on: '2026-03-01' }),
      act('ann-signs', 'ann', { kind: 'commits', occurred_on: '2026-05-01' }),
      act('ann-pledges', 'ann', { kind: 'commits', occurred_on: '2026-04-01' }),
      act('ann-undated', 'ann', { occurred_on: null }),
      act('cy-says', 'cy', { occurred_on: '2026-06-01' }),
    ],
    reports: [report('paper', 'ann-speech'), report('paper', 'ann-signs')],
    reviews: [review('ann-pledges', 'pledge', 'aligned', 'concrete', 'a-reader')],
    decisions: [
      decision('ann-speech', 'fares', 'aligned'),
      decision('ann-signs', 'ordinance', 'aligned', 'concrete'),
      decision('ann-undated', 'fares', 'mixed'),
      decision('cy-says', 'harbour', 'against'),
    ],
    people: [reviewer(EDITORS_ID), reviewer('a-reader')],
  }
  const now = track(rows)
  const next = track(rows, TERM)
  const ids = (list: { question: { id: string } }[]) => list.map((p) => p.question.id)
  // What the person page says of the seat or office that puts a question to them.
  const reachNote = (t: ReturnType<typeof track>, p: PutTo) => [spanOf(p.claim, t.asOf, formatDate), p.claim.certainty]

  it('lists every open question put to them by body, once each, with where they stand and the footing', () => {
    const { current } = now.questionsOf('ann')
    expect(current.map((g) => [g.body.id, ids(g.questions)])).toEqual([['council', ['fares', 'pledge']]])
    const [faresRow, pledgeRow] = current[0].questions
    expect([faresRow.contender.standing, faresRow.contender.footing]).toEqual(['aligned', 'on_record'])
    expect([pledgeRow.contender.standing, pledgeRow.contender.footing]).toEqual(['aligned', 'on_record'])
  })

  it('leaves out questions put to another body or chamber, and archived ones', () => {
    const listed = ids(now.questionsOf('ann').current.flatMap((g) => g.questions))
    expect(listed).not.toContain('harbour')
    expect(listed).not.toContain('upper-only')
    expect(listed).not.toContain('shelved')
    expect(now.questionsOf('cy').current.map((g) => [g.body.id, ids(g.questions)])).toEqual([['elsewhere', ['harbour']]])
  })

  it('says whether an act by someone can bear on a question', () => {
    const putTo = (t: ReturnType<typeof track>, q: Question, people: string[]) => people.filter((id) => t.isPutTo(q, id))
    const everyone = ['ann', 'bob', 'cy', 'dee', 'new']
    // A claim on a seat counts whether it is held now, has ended or is still to come.
    expect(putTo(now, fares, everyone)).toEqual(['ann', 'bob', 'new'])
    expect(putTo(next, fares, everyone)).toEqual(['ann', 'bob', 'new'])
    expect(putTo(now, pledge, everyone)).toEqual(['ann', 'bob', 'new'])
    expect(putTo(now, harbour, everyone)).toEqual(['cy'])
    expect(putTo(now, upperOnly, everyone)).toEqual([])
    // An ask by name, and an ask of an office: its holder now and its holder to come.
    expect(putTo(now, note, everyone)).toEqual(['ann'])
    expect(putTo(now, markup, everyone)).toEqual(['ann', 'bob'])
  })

  it('puts the open measures in their chamber and the open asks put to them beneath each question', () => {
    const [faresRow] = now.questionsOf('ann').current[0].questions
    expect(faresRow.under.map((p) => [p.question.id, p.contender.standing, p.roleLabel])).toEqual([
      ['ordinance', 'aligned', null],
      ['budget', 'unknown', null],
      ['markup', 'unknown', 'Committee chair'],
    ])
    expect(reachNote(now, faresRow.under.find((p) => p.question.id === 'markup')!)).toEqual(['from Jan 3, 2027', 'likely'])
  })

  it('lists apart, under the question they belong to, an ask that has closed and one of an office they no longer hold', () => {
    expect(now.questionsOf('ann').former.map((p) => [p.question.id, p.parent?.id, p.roleLabel])).toEqual([['note', 'fares', 'Budget chair']])
    expect(next.questionsOf('bob').former.map((p) => [p.question.id, p.parent?.id, spanOf(p.claim, next.asOf, formatDate)])).toEqual([
      ['fares', undefined, 'until Jan 3, 2027'],
      ['pledge', undefined, 'until Jan 3, 2027'],
    ])
    const bobNow = now.questionsOf('bob').current[0].questions.find((q) => q.question.id === 'fares')!
    const bobMarkup = bobNow.under.find((p) => p.question.id === 'markup')!
    expect([bobMarkup.roleLabel, ...reachNote(now, bobMarkup)]).toEqual(['Committee chair', null, 'certain'])
  })

  it('follows the day viewed: a measure past its closing date moves apart, and an office taken up is asked of them', () => {
    const later = next.questionsOf('ann')
    expect(ids(later.current[0].questions[0].under)).toEqual(['ordinance', 'markup'])
    expect(reachNote(next, later.current[0].questions[0].under.find((p) => p.question.id === 'markup')!)).toEqual([null, 'likely'])
    expect(later.former.map((p) => [p.question.id, p.parent?.id])).toEqual([['budget', 'fares'], ['note', 'fares']])
  })

  it('marks a seat still to come, and how sure it is', () => {
    expect(now.questionsOf('new').current[0].questions.map((p) => [p.question.id, ...reachNote(now, p)])).toEqual([
      ['fares', 'from Jan 3, 2027', 'likely'],
      ['pledge', 'from Jan 3, 2027', 'likely'],
    ])
    expect(reachNote(next, next.questionsOf('new').current[0].questions[0])).toEqual([null, 'likely'])
  })

  it('leaves out what closed before their seat began, and dates an ask put to them now from now', () => {
    expect(next.questionsOf('new').former.map((p) => p.question.id)).toEqual([])
    expect(next.questionsOf('ann').former.map((p) => p.question.id)).toContain('budget')
    const elect = track({ ...rows, questionDeciders: [...rows.questionDeciders, link('markup', 'new', 'Incoming chair')] })
    const asked = elect.questionsOf('new').current[0].questions[0].under.find((p) => p.question.id === 'markup')!
    expect([asked.roleLabel, ...reachNote(elect, asked)]).toEqual(['Incoming chair', null, 'certain'])
  })

  it('lists a question that has closed apart, with where they stood when it closed', () => {
    const closed = track({ ...rows, questions: rows.questions.map((q) => (q.id === 'pledge' ? { ...q, status: 'resolved' as const, closed_on: '2026-09-01' } : q)) })
    const { current, former } = closed.questionsOf('ann')
    expect(ids(current[0].questions)).toEqual(['fares'])
    expect(former.map((p) => [p.question.id, p.parent?.id, p.contender.standing])).toEqual([
      ['note', 'fares', 'unknown'],
      ['pledge', undefined, 'aligned'],
    ])
  })

  it('reads a decider that is not a person the same way: one seat, one question, standing read off the acts', () => {
    const states = track({
      bodies: [{ ...board, id: 'states', slug: 'states', name: 'State legislatures' }],
      deciders: [decider('virginia')],
      seats: [seat('VA', { body_id: 'states' })],
      roles: [role('VA', 'virginia')],
      questions: [question('era', { body_id: 'states', kind: 'formal_act' })],
      acts: [act('ratifies', 'virginia', { kind: 'does', occurred_on: '2020-01-27' })],
      reviews: [review('ratifies', 'era', 'aligned', 'concrete')],
    })
    const { current, former } = states.questionsOf('virginia')
    expect(current.map((g) => [g.body.id, g.questions.map((p) => [p.question.id, p.contender.standing, p.contender.footing, p.under.length])])).toEqual([['states', [['era', 'aligned', 'on_record', 0]]]])
    expect(former).toEqual([])
  })

  it('lists an ask once when it is put to them both through an office and by name', () => {
    const both = track({ ...rows, questionDeciders: [...rows.questionDeciders, link('markup', 'ann', 'Committee chair')] }, TERM)
    expect(ids(both.questionsOf('ann').current[0].questions[0].under)).toEqual(['ordinance', 'markup'])
  })

  it('keeps an open ask put to them by name with its question once their seat has ended', () => {
    const named = track({ ...rows, questionDeciders: [...rows.questionDeciders, link('markup', 'bob', 'Former chair')] }, TERM)
    expect(named.questionsOf('bob').former.map((p) => [p.question.id, p.parent?.id, p.roleLabel, spanOf(p.claim, named.asOf, formatDate)])).toEqual([
      ['fares', undefined, null, 'until Jan 3, 2027'],
      ['markup', 'fares', 'Former chair', null],
      ['pledge', undefined, null, 'until Jan 3, 2027'],
    ])
  })

  it('lists a closed ask of an office they held before, even when they are due to hold it again', () => {
    const again = track({
      ...rows,
      questions: rows.questions.map((q) => (q.id === 'markup' ? { ...q, status: 'resolved' as const, closed_on: '2026-07-01' } : q)),
      officeHolders: [holder('chair', 'ann', null, '2026-06-01'), { ...holder('chair', 'ann', TERM), id: 'chair:ann:again' }],
    })
    const markupRow = again.questionsOf('ann').former.find((p) => p.question.id === 'markup')!
    expect([markupRow.parent?.id, markupRow.roleLabel, ...reachNote(again, markupRow)]).toEqual(['fares', 'Committee chair', 'until Jun 1, 2026', 'certain'])
  })

  it('marks a claim that ended before it began, as a withdrawn candidate’s does', () => {
    const quit = track({ ...rows, roles: [...rows.roles, role('w2', 'dee', { starts_on: '2027-05-04', ends_on: '2026-11-10', certainty: 'possible', contest: 'general' })] })
    expect(quit.questionsOf('dee').former.map((p) => [p.question.id, spanOf(p.claim, quit.asOf, formatDate)])).toEqual([
      ['fares', 'no longer in line since Nov 10, 2026'],
      ['pledge', 'no longer in line since Nov 10, 2026'],
    ])
  })

  it('is empty for someone with no seat', () => {
    expect(track({ ...rows, roles: [] }).questionsOf('ann')).toEqual({ current: [], former: [] })
  })

  it('lists their seats and offices by body, held first, then to come, then ended, and a role at large apart', () => {
    const withAtLarge = track({ ...rows, offices: [...rows.offices, office('union', { body_id: null, label: 'Union president' })], officeHolders: [...rows.officeHolders, holder('union', 'ann')] })
    const ann = withAtLarge.seatsAndOfficesOf('ann')
    expect(ann.bodies.map((b) => [b.body.id, b.seats.map((s) => s.seat.id), b.offices.map((t) => [t.office.label, t.holder.starts_on])])).toEqual([
      ['council', ['w1'], [['Committee chair', TERM]]],
      ['board', ['b1'], []],
    ])
    expect(ann.atLarge.map((t) => t.office.label)).toEqual(['Union president'])
    const moving = track({ ...rows, roles: [...rows.roles, role('w2', 'ann', { id: 'ann-later', starts_on: TERM, certainty: 'possible' }), role('w2', 'ann', { id: 'ann-before', ends_on: '2025-01-01' })] })
    expect(moving.seatsAndOfficesOf('ann').bodies[0].seats.map((s) => s.role.id)).toEqual(['w1:ann', 'ann-later', 'ann-before'])
  })
})

describe('the latest acts of one person', () => {
  const policy = question('policy')
  const bill = question('bill', { parent_id: 'policy', kind: 'formal_act', sort: 1 })
  const other = question('other', { sort: 2 })
  const tracker = track({
    deciders: [decider('ann'), decider('bob')],
    questions: [policy, bill, other],
    acts: [
      act('signs', 'ann', { kind: 'commits', occurred_on: '2026-05-01' }),
      act('speech', 'ann', { occurred_on: '2026-03-01' }),
      act('undated', 'ann', { occurred_on: null }),
      act('bob-speech', 'bob', { occurred_on: '2026-06-01' }),
      act('unread', 'ann', { occurred_on: '2026-07-01' }),
    ],
    reviews: [review('speech', 'policy', 'aligned', 'clear', 'a-reader')],
    decisions: [
      decision('signs', 'bill', 'aligned', 'concrete'),
      decision('speech', 'other', 'against'),
      decision('undated', 'policy', 'mixed'),
      decision('bob-speech', 'policy', 'against'),
    ],
    people: [reviewer(EDITORS_ID), reviewer('a-reader')],
  })
  const latest = tracker.latestActsOf('ann')

  it('lists each of their acts with a reading once, newest first, an undated one last', () => {
    expect(latest.map((a) => a.act.id)).toEqual(['signs', 'speech', 'undated'])
  })

  it('gives each act its readings on every question, the direct one before one through a sub-question', () => {
    expect(latest[0].entries.map((e) => [e.question.id, e.reading.alignment, e.via?.id])).toEqual([
      ['bill', 'aligned', undefined],
      ['policy', 'aligned', 'bill'],
    ])
    expect(latest[1].entries.map((e) => [e.question.id, e.reading.alignment])).toEqual([
      ['policy', 'aligned'],
      ['other', 'against'],
    ])
  })

  it('says which readings an editor has checked', () => {
    expect(latest[1].entries.map((e) => [e.question.id, e.checked])).toEqual([
      ['policy', false],
      ['other', true],
    ])
  })

  it('is empty for someone with no record', () => {
    expect(tracker.latestActsOf('nobody')).toEqual([])
  })
})

describe('reviews and decisions an editor stopped when deactivating their author', () => {
  const policy = question('policy')
  const bill = question('bill', { parent_id: 'policy', kind: 'formal_act' })
  const DEACTIVATED = '2026-11-20T12:00:00.000Z'
  const before = '2026-11-19T09:00:00.000Z'
  const after = '2026-11-25T09:00:00.000Z'
  const at = (r: Review, time: string): Review => ({ ...r, created_at: time, updated_at: time })
  const member = (over: Partial<Reviewer> = {}) => reviewer('mia', 'person', over)
  const stoppedMember = member({ deactivated_at: DEACTIVATED, reviews_stopped_at: DEACTIVATED })
  const people = (mia: Reviewer) => [reviewer(EDITORS_ID), reviewer('news-reader', 'agent'), reviewer('ben'), mia]
  const readerSays = at(review('a', 'policy', 'against', 'clear', 'news-reader'), before)
  const miaSays = at(review('a', 'policy', 'aligned', 'concrete', 'mia'), before)
  const readingOf = (mia: Reviewer, reviews: Review[], questionId = 'policy') =>
    track({ deciders: [decider('ann')], questions: [policy, bill], acts: [act('a', 'ann')], reviews, people: people(mia) }).readings.find((r) => r.question_id === questionId)

  it('reads the act from the news reader once a deactivated member’s reviews stop counting', () => {
    expect(readingOf(member(), [readerSays, miaSays])).toMatchObject({ alignment: 'aligned', weight: 'concrete' })
    expect(readingOf(stoppedMember, [readerSays, miaSays])).toMatchObject({ alignment: 'against', weight: 'clear' })
  })

  it('keeps a deactivated member’s review ahead of the news reader when their reviews still count', () => {
    expect(readingOf(member({ deactivated_at: DEACTIVATED }), [readerSays, miaSays])).toMatchObject({ alignment: 'aligned', weight: 'concrete' })
  })

  it('leaves an act with no reading when a stopped review is all it has, and does not list it as saying nothing', () => {
    const t = track({ deciders: [decider('ann')], questions: [policy], acts: [act('a', 'ann')], reviews: [miaSays], people: people(stoppedMember) })
    expect(t.readings).toEqual([])
    expect(t.reviewersOf('a', 'policy')).toBeUndefined()
    expect(t.saidNothingOn(policy, 'ann')).toEqual([])
  })

  it('stops every review of theirs while they stay deactivated, whatever time their browser gave it', () => {
    expect(readingOf(stoppedMember, [readerSays, at(miaSays, after)])).toMatchObject({ alignment: 'against' })
  })

  it('counts their reviews again when they are reactivated with their reviews restored, which leaves no stop on file', () => {
    const restored = member({ deactivated_at: null, reviews_stopped_at: null })
    expect(readingOf(restored, [readerSays, miaSays])).toMatchObject({ alignment: 'aligned' })
    expect(readingOf(restored, [readerSays, at(miaSays, after)])).toMatchObject({ alignment: 'aligned' })
  })

  it('keeps the reviews written by then stopped when they are reactivated without restoring them, and counts the ones written after', () => {
    const reactivated = member({ reviews_stopped_at: DEACTIVATED })
    expect(readingOf(reactivated, [readerSays, miaSays])).toMatchObject({ alignment: 'against' })
    expect(readingOf(reactivated, [readerSays, at(miaSays, after)])).toMatchObject({ alignment: 'aligned' })
  })

  it('keeps an earlier stop when they are deactivated again and their reviews keep counting', () => {
    const again = member({ deactivated_at: '2026-12-01T00:00:00.000Z', reviews_stopped_at: DEACTIVATED })
    expect(readingOf(again, [readerSays, miaSays])).toMatchObject({ alignment: 'against' })
    expect(readingOf(again, [readerSays, at(miaSays, after)])).toMatchObject({ alignment: 'aligned' })
  })

  describe('a decision', () => {
    const benSays = at(review('a', 'policy', 'against', 'clear', 'ben'), before)
    const decided = (people: Reviewer[], decisions: Decision[], reviews: Review[] = [benSays]) => track({ deciders: [decider('ann')], questions: [policy, bill], acts: [act('a', 'ann')], reviews, decisions, people })
    const ed = (over: Partial<Reviewer> = {}) => [...people(member()), reviewer('ed', 'person', over)]
    const stopped = { deactivated_at: DEACTIVATED, reviews_stopped_at: DEACTIVATED }
    const edDecided = decision('a', 'policy', 'aligned', 'concrete', 'ed', before)

    it('stays when its author is deactivated and their work keeps counting', () => {
      const t = decided(ed({ deactivated_at: DEACTIVATED }), [edDecided])
      expect(t.editorsVerdict('a', 'policy')).toBe('published')
      expect(t.readings).toMatchObject([{ alignment: 'aligned', weight: 'concrete' }])
    })

    it('is as if it had not been made once its author’s work is stopped, so the reviews decide', () => {
      const t = decided(ed(stopped), [edDecided])
      expect(t.editorsVerdict('a', 'policy')).toBe('waiting')
      expect(t.readings).toMatchObject([{ alignment: 'against', weight: 'clear' }])
      expect(t.recordFor(policy, 'ann')[0].checked).toBe(false)
    })

    it('gives way to an earlier decision by someone else when it is stopped', () => {
      const earlier = decision('a', 'policy', 'mixed', 'clear', EDITORS_ID, '2026-11-01T00:00:00.000Z')
      const t = decided(ed(stopped), [earlier, edDecided])
      expect(t.readings).toMatchObject([{ alignment: 'mixed' }])
      expect(t.reviewersOf('a', 'policy')!.decisions.map((d) => [d.decision.decided_by, d.notStanding])).toEqual([
        [EDITORS_ID, null],
        ['ed', 'stopped'],
      ])
    })

    it('lets a stopped turn-down go, so the act is read from its reviews again', () => {
      const t = decided(ed(stopped), [decision('a', 'policy', null, null, 'ed', before)])
      expect(t.editorsVerdict('a', 'policy')).toBe('waiting')
      expect(t.readings).toMatchObject([{ alignment: 'against' }])
    })

    it('counts again when they are reactivated with their work restored, and stays stopped when it is not', () => {
      expect(decided(ed(), [edDecided]).editorsVerdict('a', 'policy')).toBe('published')
      expect(decided(ed({ reviews_stopped_at: DEACTIVATED }), [edDecided]).editorsVerdict('a', 'policy')).toBe('waiting')
      expect(decided(ed({ reviews_stopped_at: DEACTIVATED }), [{ ...edDecided, decided_at: after }]).editorsVerdict('a', 'policy')).toBe('published')
    })

    it('carries nothing up to the parent from a stopped decision on a sub-question', () => {
      const onBill = decision('a', 'bill', 'aligned', 'concrete', 'ed', before)
      expect(decided(ed(), [onBill], []).readings.find((r) => r.question_id === 'policy')).toMatchObject({ alignment: 'aligned', via_question_id: 'bill' })
      expect(decided(ed(stopped), [onBill], []).readings).toEqual([])
    })
  })

  it('carries nothing up to the parent from stopped support on a sub-question', () => {
    expect(readingOf(member(), [at(review('a', 'bill', 'aligned', 'concrete', 'mia'), before)])).toMatchObject({ alignment: 'aligned', via_question_id: 'bill' })
    expect(readingOf(stoppedMember, [at(review('a', 'bill', 'aligned', 'concrete', 'mia'), before)])).toBeUndefined()
  })

  it('lists a stopped review last as stopped, in the group it was given in, and offers someone else’s review to confirm', () => {
    const t = track({ deciders: [decider('ann')], questions: [policy], acts: [act('a', 'ann')], reviews: [readerSays, miaSays], people: people(stoppedMember) })
    const of = t.reviewersOf('a', 'policy')!
    expect(of.from).toBe('agent')
    expect(of.rows.map((r) => [r.review.reviewer_id, r.tier, r.notCounted])).toEqual([
      ['news-reader', 'agent', null],
      ['mia', 'person', { why: 'stopped' }],
    ])
    expect(t.reviewsOn('a', 'policy').find((r) => r.review.reviewer_id === 'mia')?.stopped).toBe(true)
    expect(reviewToConfirm(t.reviewsOn('a', 'policy'), 'ben')?.id).toBe(readerSays.id)
  })

  it('works out the same readings when given the stop directly', () => {
    const questions = new Map([policy, bill].map((q) => [q.id, q]))
    const everyone = people(stoppedMember)
    expect(readingsFrom([readerSays, miaSays], [], questions, reviewerTiers(everyone), stoppedWork(everyone))).toMatchObject([{ alignment: 'against' }])
  })
})

describe('who the reading of an act comes from', () => {
  const policy = question('policy')
  const bill = question('bill', { parent_id: 'policy', kind: 'formal_act' })
  const rows = { deciders: [decider('ann')], questions: [policy, bill], acts: [act('a', 'ann')], people: [reviewer(EDITORS_ID), reviewer('ed'), reviewer('mia'), reviewer('model', 'agent')] }
  const later = '2026-02-01T00:00:00.000Z'
  const reviews = [review('a', 'policy', 'against', 'clear', 'mia'), review('a', 'policy', 'aligned', 'concrete', 'model')]

  it('is the decision that stands, with every review listed as not counting while it does', () => {
    const of = track({ ...rows, reviews, decisions: [decision('a', 'policy', 'mixed', 'clear', 'ed')] }).reviewersOf('a', 'policy')!
    expect(of.from).toBe('decision')
    expect(of.decisions.map((d) => [d.decision.decided_by, d.alignment, d.notStanding])).toEqual([['ed', 'mixed', null]])
    expect(of.rows.map((r) => [r.review.reviewer_id, r.notCounted])).toEqual([
      ['mia', { why: 'decided' }],
      ['model', { why: 'decided' }],
    ])
  })

  it('lists a replaced decision after the one that stands', () => {
    const of = track({ ...rows, decisions: [decision('a', 'policy', 'aligned', 'clear', 'ed'), decision('a', 'policy', 'against', 'clear', EDITORS_ID, later)] }).reviewersOf('a', 'policy')!
    expect(of.decisions.map((d) => [d.decision.decided_by, d.alignment, d.notStanding])).toEqual([
      [EDITORS_ID, 'against', null],
      ['ed', 'aligned', 'replaced'],
    ])
  })

  it('lists a decision a sub-question implies with what it counts as here, and as set aside where the question has its own', () => {
    const implied = track({ ...rows, decisions: [decision('a', 'bill', 'aligned', 'concrete', 'ed')] }).reviewersOf('a', 'policy')!
    expect(implied.decisions.map((d) => [d.via?.id, d.alignment, d.notStanding])).toEqual([['bill', 'aligned', null]])
    const both = track({ ...rows, decisions: [decision('a', 'bill', 'aligned', 'concrete', 'ed', later), decision('a', 'policy', 'against')] }).reviewersOf('a', 'policy')!
    expect(both.decisions.map((d) => [d.via?.id, d.alignment, d.notStanding])).toEqual([
      [undefined, 'against', null],
      ['bill', 'aligned', 'decided_here'],
    ])
  })

  it('is the members, with an agent’s review outranked, where no editor has decided', () => {
    const of = track({ ...rows, reviews }).reviewersOf('a', 'policy')!
    expect(of.from).toBe('person')
    expect(of.decisions).toEqual([])
    expect(of.rows.map((r) => [r.review.reviewer_id, r.notCounted])).toEqual([
      ['mia', null],
      ['model', { why: 'outranked' }],
    ])
  })

  it('is nobody when an editor decided the act says nothing there', () => {
    expect(track({ ...rows, reviews, decisions: [decision('a', 'policy', null)] }).reviewersOf('a', 'policy')).toBeUndefined()
  })
})

describe('acts left off a record because their reviews say they say nothing', () => {
  const policy = question('policy')
  const rows = { deciders: [decider('ann')], questions: [policy], acts: [act('a', 'ann')], people: [reviewer(EDITORS_ID), reviewer('mia')] }
  const saysNothing = { ...review('a', 'policy', 'aligned', 'clear', 'mia'), alignment: null, weight: null }

  it('lists an act a member said says nothing, until an editor decides', () => {
    expect(track({ ...rows, reviews: [saysNothing] }).saidNothingOn(policy, 'ann').map((s) => s.act.id)).toEqual(['a'])
  })

  it('does not list one an editor turned down, since that is settled', () => {
    expect(track({ ...rows, reviews: [saysNothing], decisions: [decision('a', 'policy', null)] }).saidNothingOn(policy, 'ann')).toEqual([])
    expect(track({ ...rows, reviews: [review('a', 'policy', 'aligned', 'clear', 'mia')], decisions: [decision('a', 'policy', null)] }).saidNothingOn(policy, 'ann')).toEqual([])
  })
})

describe('leadReport', () => {
  const merged = (sources: { id: string; title?: string | null }[], kind: Act['kind'] = 'says') => {
    const tracker = track({
      deciders: [decider('ann')],
      questions: [policy],
      sources: sources.map(({ id, title = id }) => source(id, { title })),
      acts: [act('back', 'ann', { kind, body: 'I back it.' }), act('vote', 'ann', { kind, body: 'I will vote for it.' })],
      reports: [report('paper', 'back'), report('radio', 'vote', { created_at: '2026-01-02T00:00:00.000Z' })],
      decisions: [decision('vote', 'policy', 'aligned')],
      sameActs: [{ act_id: 'back', same_as_id: 'vote', marked_by: 'ed', marked_at: '2026-01-03T00:00:00.000Z' }],
    })
    return tracker.latestActsOf('ann')[0].entries[0]
  }

  it('passes over an earlier source that printed other words, once two acts are shown as one', () => {
    const { act: shown, reports } = merged([{ id: 'paper' }, { id: 'radio' }])
    expect(reports.map((r) => r.source.id)).toEqual(['paper', 'radio'])
    expect(leadReport(shown.kind, reports, shown.body)?.source.id).toBe('radio')
  })

  it('is the first source of a vote however it is described, since a description is nobody’s words', () => {
    const { act: shown, reports } = merged([{ id: 'paper' }, { id: 'radio' }], 'does')
    expect(leadReport(shown.kind, reports, shown.body)?.source.id).toBe('paper')
  })

  it('is none when the source of the words has no headline', () => {
    const { act: shown, reports } = merged([{ id: 'paper' }, { id: 'radio', title: null }])
    expect(leadReport(shown.kind, reports, shown.body)).toBeUndefined()
  })
})
