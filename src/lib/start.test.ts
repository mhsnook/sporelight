import { describe, expect, it } from 'vitest'
import { EDITORS_ID, type Person } from '../../shared/schema.ts'
import type { TrackerData } from './build-tracker.ts'
import { decider, decision, item, proposal, question, review, role, seat, track } from './fixtures.ts'
import { startOf, type StartRows } from './start.ts'

const ME = 'me'

const person = (id: string, over: Partial<Person> = {}): Person => ({ id, kind: 'person', display_name: id, role: 'member', deactivated_at: null, reviews_stopped_at: null, ...over })
const body = (id: string, over: Partial<TrackerData['bodies'][number]> = {}) => ({ id, slug: id, name: id, jurisdiction: null, description: null, is_demo: false, sort: 0, next_term_on: null, next_term_label: null, ...over })
const SEARCHED = { searched: true, searching: false }
const NEVER = { searched: false, searching: false }
const start = (rows: Partial<TrackerData>, over: Partial<StartRows> = {}) =>
  startOf({ tracker: track(rows), me: ME, people: [person(ME)], proposals: { rows: [], items: [] }, news: NEVER, ...over })

const ferry = question('ferry')
const twoSeats = [seat('a'), seat('b')]

describe('a site with nothing on file', () => {
  const empty = start({ bodies: [] }, { people: [person(ME, { display_name: null })] })

  it('has every stage to do that an editor can act on, and starts with the name', () => {
    expect(empty.states).toEqual({ name: 'to_do', question: 'to_do', roster: 'to_do', news: 'to_do', people: 'nothing_now', partners: 'not_available', reviews: 'nothing_now' })
    expect(empty.next).toBe('name')
    expect(empty.finished).toBe(false)
    expect([empty.question, empty.bodies]).toEqual([undefined, []])
  })
})

describe('the question stage', () => {
  it('counts only an open main question that is not archived', () => {
    const state = (over: Parameters<typeof question>[1]) => start({ questions: [question('ferry', over)] }).states.question
    expect(state({})).toBe('done')
    expect(state({ archived_at: '2026-01-01T00:00:00Z' })).toBe('to_do')
    expect(state({ status: 'resolved', closed_on: '2026-01-01' })).toBe('to_do')
    expect(state({ status: 'resolved', closed_on: '2027-01-01' })).toBe('done')
  })

  it('takes the question named in the address, or else one in the news', () => {
    const questions = [question('ferry', { sort: 1 }), question('bridge', { sort: 2, is_hot: true })]
    expect(start({ questions }).question?.id).toBe('bridge')
    expect(start({ questions }, { asked: 'ferry' }).question?.id).toBe('ferry')
    expect(start({ questions }, { asked: 'no-such-question' }).question?.id).toBe('bridge')
  })
})

describe('the roster stage', () => {
  const roster = (roles: TrackerData['roles'], over: Partial<TrackerData> = {}) => start({ questions: [ferry], deciders: [decider('x'), decider('y')], seats: twoSeats, roles, ...over })

  it('is under way with one voting seat held and done with all of them', () => {
    expect(roster([]).states.roster).toBe('to_do')
    expect(roster([role('a', 'x')])).toMatchObject({ states: { roster: 'under_way' }, seats: { held: 1, voting: 2 } })
    expect(roster([role('a', 'x'), role('b', 'y')]).states.roster).toBe('done')
  })

  it('does not count someone who has left, is running, or holds a seat that does not vote', () => {
    expect(roster([role('a', 'x', { ends_on: '2026-01-01' }), role('b', 'y', { certainty: 'possible' })]).states.roster).toBe('to_do')
    expect(roster([role('c', 'x')], { seats: [...twoSeats, seat('c', { is_voting: false })] }).states.roster).toBe('to_do')
    expect(roster([], { seats: [seat('c', { is_voting: false })] }).states.roster).toBe('to_do')
  })

  it('is about the chamber the question names, and every body it is put to', () => {
    const upper = question('ferry', { chamber: 'Upper' })
    expect(roster([role('a', 'x')], { questions: [upper], seats: [seat('a', { chamber: 'Upper' }), seat('b', { chamber: 'Lower' })] }).states.roster).toBe('done')
    const both = { bodies: [body('body'), body('board')], questionBodies: [{ id: 'l', question_id: 'ferry', body_id: 'board' }], seats: [seat('a'), seat('b', { body_id: 'board' })] }
    expect(roster([role('a', 'x')], both).seats).toEqual({ held: 1, voting: 2 })
  })

  it('is under way while one of the bodies the question is put to has no voting seats', () => {
    const both = { bodies: [body('body'), body('board')], questionBodies: [{ id: 'l', question_id: 'ferry', body_id: 'board' }] }
    const half = roster([role('a', 'x'), role('b', 'y')], both)
    expect(half.states.roster).toBe('under_way')
    expect(half.unseated.map((b) => b.id)).toEqual(['board'])
  })

  it('can be done before there is a question, for the first body on file', () => {
    const early = roster([role('a', 'x'), role('b', 'y')], { questions: [] })
    expect(early.states).toMatchObject({ question: 'to_do', roster: 'done' })
    expect(early.bodies.map((b) => b.id)).toEqual(['body'])
  })
})

describe('the news reader stage', () => {
  const news = (is_hot: boolean, found: StartRows['news']) => start({ questions: [question('ferry', { is_hot })] }, { news: found }).states.news

  it('is done once a question is in the news and a search has finished', () => {
    expect(news(true, SEARCHED)).toBe('done')
    expect(news(true, NEVER)).toBe('to_do')
    expect(news(false, SEARCHED)).toBe('under_way')
    expect(news(true, { searched: false, searching: true })).toBe('under_way')
  })

  it('is not known, and is never next, until the Worker has said whether a search has finished', () => {
    const unread = start({ questions: [ferry], deciders: [decider('x')], seats: [seat('a')], roles: [role('a', 'x')] }, { news: undefined, people: [person(ME), person('other')] })
    expect(unread.states.news).toBeUndefined()
    expect(unread.next).toBeUndefined()
    expect(unread.finished).toBe(false)
  })
})

describe('the people stage', () => {
  it('has nothing to do until there is someone else with a name and an active account, and not an agent', () => {
    const people = (...others: Person[]) => start({}, { people: [person(ME), ...others] }).states.people
    expect(people(person('other'))).toBe('done')
    expect(people(person('unnamed', { display_name: null }), person('gone', { deactivated_at: '2026-01-01T00:00:00Z' }), person('bot', { kind: 'agent' }), person(EDITORS_ID))).toBe('nothing_now')
  })
})

describe('the reviews stage', () => {
  const waiting = { proposals: { rows: [proposal('p', 's')], items: [item('i', 'p', 'x', 'ferry')] } }
  const settled = { proposals: { ...waiting.proposals, rows: [proposal('p', 's', { status: 'reviewed', reviewed_by: ME })] } }

  it('has nothing to do while no report waits, and is to do while one does', () => {
    expect(start({ questions: [ferry] }).states.reviews).toBe('nothing_now')
    expect(start({ questions: [ferry] }, waiting)).toMatchObject({ states: { reviews: 'to_do' }, waiting: { all: 1, onQuestion: 1 } })
  })

  it('counts a report on a question under the chosen one as on it, and another question’s only in all', () => {
    const questions = [ferry, question('fare', { parent_id: 'ferry' }), question('bridge')]
    const proposals = { rows: [proposal('p', 's'), proposal('q', 's')], items: [item('i', 'p', 'x', 'fare'), item('j', 'q', 'x', 'bridge')] }
    expect(start({ questions }, { asked: 'ferry', proposals }).waiting).toEqual({ all: 2, onQuestion: 1 })
  })

  it('is done by this editor’s own review, decision or dismissal, and not by someone else’s', () => {
    const questions = [ferry]
    expect(start({ questions, decisions: [decision('act', 'ferry', 'aligned', 'clear', ME)] }, waiting).states.reviews).toBe('done')
    expect(start({ questions, reviews: [review('act', 'ferry', 'aligned', 'clear', ME)] }, waiting).states.reviews).toBe('done')
    expect(start({ questions }, settled).states.reviews).toBe('done')
    expect(start({ questions, decisions: [decision('act', 'ferry', 'aligned', 'clear', 'other')] }, waiting).states.reviews).toBe('to_do')
  })

  it('is not done by sending a report in, which writes the sender’s own review of it', () => {
    const sent = { proposals: { rows: [proposal('p', 's', { submitted_by: ME })], items: [item('i', 'p', 'x', 'ferry', { act_id: 'act' })] } }
    expect(start({ questions: [ferry], reviews: [review('act', 'ferry', 'aligned', 'clear', ME)] }, sent).states.reviews).toBe('to_do')
  })

  it('is not known without the proposals, unless this editor has made a decision', () => {
    const reviews = [review('act', 'ferry', 'aligned', 'clear', ME)]
    expect(start({ questions: [ferry], reviews }, { proposals: undefined }).states.reviews).toBeUndefined()
    expect(start({ questions: [ferry], decisions: [decision('act', 'ferry', 'aligned', 'clear', ME)] }, { proposals: undefined }).states.reviews).toBe('done')
  })
})

describe('demo data', () => {
  const demo: Partial<TrackerData> = {
    bodies: [body('body', { is_demo: true })],
    questions: [question('ferry', { is_hot: true })],
    deciders: [decider('x')],
    seats: [seat('a')],
    roles: [role('a', 'x')],
    decisions: [decision('act', 'ferry', 'aligned', 'clear', ME)],
  }
  const reviewed = { news: SEARCHED, proposals: { rows: [proposal('p', 's'), proposal('q', 's', { status: 'reviewed', reviewed_by: ME })], items: [item('i', 'p', 'x', 'ferry'), item('j', 'q', 'x', 'ferry')] } }

  it('meets no stage and is not offered as the question to work on', () => {
    const only = start(demo, reviewed)
    expect(only.states).toMatchObject({ question: 'to_do', roster: 'to_do', news: 'under_way', reviews: 'nothing_now' })
    expect([only.open, only.bodies, only.waiting.all]).toEqual([[], [], 0])
    expect(start(demo, { ...reviewed, asked: 'ferry' }).question).toBeUndefined()
  })
})

describe('the whole list', () => {
  const rows: Partial<TrackerData> = { questions: [question('ferry', { is_hot: true })], deciders: [decider('x')], seats: [seat('a')], roles: [role('a', 'x')] }
  const met: Partial<StartRows> = { people: [person(ME), person('other')], news: SEARCHED }

  it('is finished when no stage is to do', () => {
    const all = start(rows, met)
    expect(all.next).toBeUndefined()
    expect(all.finished).toBe(true)
  })

  it('marks the first stage to do as next and passes over one that is under way', () => {
    const partly = start({ ...rows, seats: twoSeats }, { ...met, news: NEVER })
    expect(partly.states.roster).toBe('under_way')
    expect(partly.next).toBe('news')
  })

  it('is finished with a vacant seat and nobody else on the site, and says how many seats are held', () => {
    const partly = start({ ...rows, seats: twoSeats }, { ...met, people: [person(ME)] })
    expect(partly.states).toMatchObject({ roster: 'under_way', people: 'nothing_now' })
    expect(partly.seats).toEqual({ held: 1, voting: 2 })
    expect([partly.next, partly.finished]).toEqual([undefined, true])
  })

  it('goes back to to do when what met it is undone', () => {
    expect(start({ ...rows, questions: [question('ferry', { is_hot: true, archived_at: '2026-11-01T00:00:00Z' })] }, met)).toMatchObject({ next: 'question', finished: false })
  })
})
