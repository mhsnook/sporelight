import { describe, expect, it } from 'vitest'
import { stepLabel, stepsUnder } from './question-steps.ts'
import { decider, link, office, question, relation, track } from './fixtures.ts'

const main = question('main')
const under = (id: string, over = {}) => question(id, { parent_id: 'main', ...over })
const stepsOf = (over: Parameters<typeof track>[0], of = main) => {
  const t = track(over)
  return stepsUnder(t, t.questionById.get(of.id)!, 'body').map((s) => [s.question.id, stepLabel(t, s)])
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
  const askOf = (names: string[], role: string | null = null) => stepsOf({ questions: [main, under('ask')], deciders: names.map(decider), questionDeciders: names.map((n) => link('ask', n, role)) })[0][1]

  it('names who an ask is put to by their role, or by name, and counts more than two', () => {
    expect(askOf(['ana'], 'Council president')).toBe('Ask · Council president')
    expect(askOf(['ana', 'ben'])).toBe('Ask · ana and ben')
    expect(askOf(['ana', 'ben', 'cy'])).toBe('Ask · 3 people')
  })
})
