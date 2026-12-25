import { describe, expect, it } from 'vitest'
import { LIMITS, inputOf, newQuestionRows, questionEdits, questionInserts, questionProblems, readQuestionForm, relatedQuestionRows, type QuestionInput } from './question-form.ts'
import { link, question, relation } from './fixtures.ts'

const ids = () => {
  let n = 0
  return () => `new-${++n}`
}

const form = (fields: [string, string][]) => {
  const f = new FormData()
  for (const [k, v] of fields) f.append(k, v)
  return f
}

const filled = (over: Partial<QuestionInput> = {}): QuestionInput => ({ ...inputOf(null), title: 'reopening the pier', short_title: 'Pier', ...over })

describe('readQuestionForm', () => {
  it('trims text, leaves empty optional fields null and pairs each person with their role', () => {
    const input = readQuestionForm(
      form([
        ['title', '  The committee hearing '],
        ['short_title', ' Hearing '],
        ['description', '  '],
        ['kind', 'formal_act'],
        ['threshold', '38'],
        ['is_hot', 'on'],
        ['reference_url', ''],
        ['against_parent', 'on'],
        ['also_body_id', 'board'],
        ['also_body_id', 'board'],
        ['decider_id', 'ann'],
        ['role_label', ' Chair '],
        ['decider_id', ''],
        ['role_label', 'Clerk'],
        ['decider_id', 'bob'],
        ['role_label', ''],
        ['office_id', 'speaker'],
      ]),
    )
    expect(input).toMatchObject({
      title: 'the committee hearing',
      short_title: 'Hearing',
      description: null,
      kind: 'formal_act',
      threshold: 38,
      is_hot: true,
      reference_url: null,
      against_parent: true,
      also_body_ids: ['board'],
      deciders: [
        { decider_id: 'ann', role_label: 'Chair' },
        { decider_id: '', role_label: 'Clerk' },
        { decider_id: 'bob', role_label: null },
      ],
      office_ids: ['speaker'],
    })
  })

  it('reads an unchecked box as false', () => {
    expect(readQuestionForm(form([]))).toMatchObject({ is_hot: false, against_parent: false, kind: 'position', threshold: null })
  })
})

describe('questionProblems', () => {
  it('has nothing to say about a question with its title and short name', () => {
    expect(questionProblems(filled(), false)).toEqual([])
  })

  it('refuses a title that is a question, or that brings its own verb', () => {
    for (const title of ['Should the pier reopen', 'reopening the pier?', 'Do they support the pier', 'Whether to oppose the pier', 'opposing the pier', 'support the pier', 'the pier?']) {
      expect(questionProblems(filled({ title }), false), title).toEqual([expect.stringContaining('not the question')])
    }
    for (const title of ['Medicare for All', 'the Issue 4 amendment', 'dodging the pier fee', 'a supported housing levy']) {
      expect(questionProblems(filled({ title }), false), title).toEqual([])
    }
  })

  it('needs a short name an address can be made from', () => {
    expect(questionProblems(filled({ short_title: '—' }), false)).toEqual([expect.stringContaining('short name')])
  })

  it('refuses a threshold that is not a whole number of seats, and a link that is not a web address', () => {
    expect(questionProblems(filled({ threshold: 2.5, reference_url: 'javascript:alert(1)' }), false)).toHaveLength(2)
    expect(questionProblems(filled({ threshold: 0 }), false)).toHaveLength(1)
  })

  it('names each row with nobody chosen, and does not call two of them the same person', () => {
    const rows = [{ decider_id: 'ann', role_label: null }, { decider_id: '', role_label: 'Chair' }, { decider_id: '', role_label: null }]
    expect(questionProblems(filled({ deciders: rows }), true)).toEqual([expect.stringContaining('person 2'), expect.stringContaining('person 3')])
  })

  it('needs an ask to be put to someone, and to name each person once', () => {
    expect(questionProblems(filled(), true)).toEqual([expect.stringContaining('person or office')])
    expect(questionProblems(filled({ office_ids: ['chair'] }), true)).toEqual([])
    const twice = [{ decider_id: 'ann', role_label: null }, { decider_id: 'ann', role_label: 'Chair' }]
    expect(questionProblems(filled({ deciders: twice }), true)).toEqual([expect.stringContaining('twice')])
  })
})

describe('the names for the two directions', () => {
  const both = { support_label: 'Keep the pier', oppose_label: 'Close the pier' }

  it('are given together, differ and are short', () => {
    expect(questionProblems(filled(both), false)).toEqual([])
    expect(questionProblems(filled({ support_label: 'Keep the pier' }), false)).toEqual([expect.stringContaining('both directions')])
    expect(questionProblems(filled({ ...both, oppose_label: 'keep the pier' }), false)).toEqual([expect.stringContaining('same name')])
    expect(questionProblems(filled({ ...both, oppose_label: 'x'.repeat(LIMITS.direction_label + 1) }), false)).toEqual([expect.stringContaining('longer than')])
  })

  it('are saved on a question about a position, and cleared when it becomes one about a formal act', () => {
    const stored = question('pier', both)
    expect(newQuestionRows(filled(both), { kind: 'question', body_id: 'congress' }, { questions: [], questionRelations: [] }, ids()).question).toMatchObject(both)
    const links = { bodies: [], deciders: [], offices: [] }
    expect(questionEdits(stored, inputOf(stored, links), links)).toEqual([])
    expect(questionEdits(stored, { ...inputOf(stored, links), kind: 'formal_act' }, links)).toEqual([
      { on: 'questions', type: 'update', id: 'pier', changes: { kind: 'formal_act', support_label: null, oppose_label: null } },
    ])
  })
})

describe('newQuestionRows', () => {
  const main = question('m4a', { body_id: 'congress', sort: 3 })
  const existing = {
    questions: [main, question('other', { body_id: 'congress', sort: 7 }), question('elsewhere', { body_id: 'states', sort: 40 }), question('bill', { parent_id: 'm4a', sort: 2 })],
    questionRelations: [],
  }

  it('puts a new question last in its body, open, with its other bodies', () => {
    const rows = newQuestionRows(filled({ also_body_ids: ['states', 'congress'], against_parent: true }), { kind: 'question', body_id: 'congress' }, existing, ids())
    expect(rows.question).toMatchObject({ id: 'new-1', slug: 'pier', body_id: 'congress', parent_id: null, sort: 8, status: 'open', against_parent: false })
    expect(rows.bodies).toEqual([{ id: 'new-2', question_id: 'new-1', body_id: 'states' }])
    expect(rows.relation).toBeNull()
  })

  it('makes a measure under its parent, closing on the day given', () => {
    const rows = newQuestionRows(filled({ kind: 'formal_act', act_label: 'Cosponsored', against_parent: true, chamber: 'House', closes_on: '2027-01-03' }), { kind: 'measure', parent: main }, existing, ids())
    expect(rows.question).toMatchObject({ slug: 'm4a-pier', body_id: 'congress', parent_id: 'm4a', sort: 3, kind: 'formal_act', act_label: 'Cosponsored', against_parent: true, chamber: 'House', status: 'lapsed', closed_on: '2027-01-03' })
    expect(rows.deciders).toEqual([])
  })

  it('puts an ask to the people and offices named, and to no one on a measure', () => {
    const input = filled({ deciders: [{ decider_id: 'ann', role_label: 'Chair' }], office_ids: ['speaker'], closes_on: '2027-01-03' })
    const ask = newQuestionRows(input, { kind: 'ask', parent: main }, existing, ids())
    expect(ask.deciders).toEqual([{ id: 'new-2', question_id: 'new-1', decider_id: 'ann', role_label: 'Chair' }])
    expect(ask.offices).toEqual([{ id: 'new-3', question_id: 'new-1', office_id: 'speaker' }])
    expect(ask.question.status).toBe('open')
    const measure = newQuestionRows(input, { kind: 'measure', parent: main }, existing, ids())
    expect([measure.deciders, measure.offices]).toEqual([[], []])
  })

  it('keeps a name for having done it only on a question about doing something', () => {
    expect(newQuestionRows(filled({ act_label: 'Signed' }), { kind: 'question', body_id: 'congress' }, existing, ids()).question.act_label).toBeNull()
  })

  it('inserts the question before the rows that point at it', () => {
    const rows = newQuestionRows(filled({ also_body_ids: ['states'], office_ids: ['speaker'] }), { kind: 'ask', parent: main }, existing, ids())
    expect(questionInserts(rows).map((w) => w.on)).toEqual(['questions', 'question_bodies', 'question_offices'])
  })
})

describe('relatedQuestionRows', () => {
  const main = question('m4a', { body_id: 'congress', short_title: 'Medicare for All', sort: 3, chamber: 'House' })
  const add = (taken: string[] = [], linked = [relation('m4a', 'kids', 'smaller_step', 4)]) =>
    relatedQuestionRows(
      main,
      [{ id: 'l1', question_id: 'm4a', body_id: 'senate' }, { id: 'l2', question_id: 'other', body_id: 'board' }],
      { questions: taken.map((slug) => question(slug)), questionRelations: linked },
      { short_title: 'Medicare at 55', title: 'the plan to lower the age to 55', kind: 'smaller_step' },
      ids(),
    )

  it('makes an open position question of its own in the same body, put to the same other bodies', () => {
    const { question: made, bodies } = add()
    expect(made).toMatchObject({ id: 'new-1', slug: 'medicare-at-55', body_id: 'congress', parent_id: null, kind: 'position', short_title: 'Medicare at 55', title: 'the plan to lower the age to 55', status: 'open', sort: 3, chamber: 'House' })
    expect(bodies).toEqual([{ id: 'new-2', question_id: 'new-1', body_id: 'senate' }])
  })

  it('links it after the questions already linked', () => {
    expect(add().relation).toEqual({ id: 'new-3', question_id: 'm4a', related_id: 'new-1', kind: 'smaller_step', sort: 5 })
    expect(add([], []).relation?.sort).toBe(0)
  })

  it('gives it an address no other question has', () => {
    expect(add(['medicare-at-55', 'medicare-at-55-2']).question.slug).toBe('medicare-at-55-3')
  })
})

describe('questionEdits', () => {
  const ask = question('hearing', { parent_id: 'm4a', title: 'the committee hearing', short_title: 'Hearing', slug: 'm4a-hearing' })
  const links = { bodies: [{ id: 'b1', question_id: 'hearing', body_id: 'states' }], deciders: [link('hearing', 'ann', 'Chair'), link('hearing', 'bob')], offices: [] }

  it('changes only what the form changed, never the address, and nothing when nothing changed', () => {
    expect(questionEdits(ask, inputOf(ask, links), links, ids())).toEqual([])
    const writes = questionEdits(ask, { ...inputOf(ask, links), short_title: 'A hearing', threshold: 5 }, links, ids())
    expect(writes).toEqual([{ on: 'questions', type: 'update', id: 'hearing', changes: { short_title: 'A hearing', threshold: 5 } }])
  })

  it('adds and removes the other bodies, people and offices, and rewords a role in place', () => {
    const input = { ...inputOf(ask, links), also_body_ids: ['board'], deciders: [{ decider_id: 'ann', role_label: 'Ranking member' }, { decider_id: 'cy', role_label: null }], office_ids: ['speaker'] }
    expect(questionEdits(ask, input, links, ids())).toEqual([
      { on: 'question_bodies', type: 'delete', id: 'b1' },
      { on: 'question_bodies', type: 'insert', row: { id: 'new-1', question_id: 'hearing', body_id: 'board' } },
      { on: 'question_deciders', type: 'update', id: 'hearing:ann', changes: { role_label: 'Ranking member' } },
      { on: 'question_deciders', type: 'delete', id: 'hearing:bob' },
      { on: 'question_deciders', type: 'insert', row: { id: 'new-2', question_id: 'hearing', decider_id: 'cy', role_label: null } },
      { on: 'question_offices', type: 'insert', row: { id: 'new-3', question_id: 'hearing', office_id: 'speaker' } },
    ])
  })

  it('leaves alone a link to the body the question is listed under, which the form has no box for', () => {
    const own = { bodies: [{ id: 'own', question_id: 'hearing', body_id: ask.body_id }], deciders: links.deciders, offices: [] }
    expect(questionEdits(ask, { ...inputOf(ask, links), also_body_ids: [] }, own, ids())).toEqual([])
  })

  it('does not put a measure to anyone, and never flags a top-level question as against a parent', () => {
    const top = question('pier')
    const input = { ...inputOf(top), against_parent: true, deciders: [{ decider_id: 'ann', role_label: null }] }
    expect(questionEdits(top, input, { bodies: [], deciders: [], offices: [] }, ids())).toEqual([])
  })
})
