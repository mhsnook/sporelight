import { describe, expect, it } from 'vitest'
import { stepLabel, stepsUnder } from './question-steps.ts'
import { decider, link, office, question, relation, role, seat, track } from './fixtures.ts'

const main = question('main')
const under = (id: string, over = {}) => question(id, { parent_id: 'main', ...over })
const stepsOf = (over: Parameters<typeof track>[0], of = main) => {
  const t = track(over)
  return stepsUnder(t, t.questionById.get(of.id)!, 'body').map((s) => [s.question.id, stepLabel(t, s, 'body')])
}

describe('stepsUnder', () => {
  it('lists measures, then asks, then smaller steps and related questions, each with what it is', () => {
    expect(
      stepsOf({
        questions: [main, question('neighbour'), question('step'), under('ask'), under('bill')],
        questionRelations: [relation('main', 'neighbour', 'related'), relation('main', 'step')],
        offices: [office('chair', { label: 'Committee chair' })],
        questionOffices: [{ id: 'ask:chair', question_id: 'ask', office_id: 'chair' }],
      }),
    ).toEqual([
      ['bill', 'Measure'],
      ['ask', 'Ask · Committee chair'],
      ['step', 'Smaller step'],
      ['neighbour', 'Related question'],
    ])
  })

  it('lists the question a smaller step is a step of', () => {
    expect(stepsOf({ questions: [main, question('step')], questionRelations: [relation('main', 'step')] }, question('step'))).toEqual([['main', 'Fuller proposal']])
  })

  it('lists a measure that is also linked once, and leaves out a link to itself, archived links and measures of another body', () => {
    expect(
      stepsOf({
        questions: [main, under('bill'), under('elsewhere', { body_id: 'other' }), question('shelved', { archived_at: '2026-01-01' })],
        questionRelations: [relation('main', 'bill', 'related'), relation('main', 'main', 'related'), relation('main', 'shelved')],
      }),
    ).toEqual([['bill', 'Measure']])
  })
})

describe('stepLabel', () => {
  const askOf = (names: string[], label: string | null = null, over = {}) =>
    stepsOf({
      questions: [main, under('ask')],
      deciders: names.map(decider),
      seats: names.map((n) => seat(n)),
      roles: names.map((n) => role(n, n)),
      questionDeciders: names.map((n) => link('ask', n, label)),
      ...over,
    })[0][1]

  it('names who an ask is put to by their role, or by name, and counts those after two', () => {
    expect(askOf(['ana'], 'Council president')).toBe('Ask · Council president')
    expect(askOf(['ana', 'ben'], 'Committee member')).toBe('Ask · Committee member')
    expect(askOf(['ana', 'ben'])).toBe('Ask · ana and ben')
    expect(askOf(['ana', 'ben', 'cy'])).toBe('Ask · ana and 2 more')
  })

  it('leaves out offices and people of a body other than the one viewed', () => {
    const elsewhere = {
      seats: [seat('ana'), seat('ben', { body_id: 'other' })],
      offices: [office('chair', { label: 'Port chair', body_id: 'other' })],
      questionOffices: [{ id: 'ask:chair', question_id: 'ask', office_id: 'chair' }],
    }
    expect(askOf(['ana', 'ben'], null, elsewhere)).toBe('Ask · ana')
  })
})
