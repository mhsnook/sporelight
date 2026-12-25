import { describe, expect, it } from 'vitest'
import { datesIn } from '../../shared/dates.ts'
import type { TrackerData } from './build-tracker.ts'
import { act, decider, decision, holder, link, office, question, relation, role, seat, setPosition, track } from './fixtures.ts'
import { MOST_MOVED, MOST_TIED, keyPeopleOf, landscapeOf, landscapeQuestions, reasonText, tallyOf, type Reason } from './landscape.ts'
import type { Act, Decision } from '../../shared/schema.ts'

const { formatDate } = datesIn('month_first')

const NAMES = ['ana', 'ben', 'cal', 'dee', 'eli']
const main = question('main')
const bill = question('bill', { parent_id: 'main', kind: 'formal_act', sort: 1 })
const rider = question('rider', { parent_id: 'main', against_parent: true, sort: 2 })
const step = question('step')

// One act with an editor's decision for each question it is read on.
type Read = [questionId: string, alignment: Decision['alignment'], weight?: Decision['weight']]
const did = (deciderId: string, on: string | null, reads: Read[], over: Partial<Act> = {}) => {
  const id = `${deciderId} ${on} ${reads.map((r) => r[0]).join('+')}`
  return { act: act(id, deciderId, { occurred_on: on, ...over }), decisions: reads.map(([q, alignment, weight]) => decision(id, q, alignment, weight)) }
}

const landscape = (done: ReturnType<typeof did>[], over: Partial<TrackerData> = {}, names = NAMES, asOf?: string) =>
  landscapeOf(
    track(
      {
        questions: [main, bill, rider, step],
        questionRelations: [relation('main', 'step')],
        deciders: names.map(decider),
        seats: names.map((n) => seat(`seat-${n}`)),
        roles: names.map((n) => role(`seat-${n}`, n)),
        acts: done.map((d) => d.act),
        decisions: done.flatMap((d) => d.decisions),
        ...over,
      },
      asOf,
    ),
    main,
    'body',
  )
const memberOf = (l: ReturnType<typeof landscape>, name: string) => l.members.find((m) => m.row.incumbent.decider.id === name)!
const reasonsOf = (l: ReturnType<typeof landscape>, kind: Reason['kind']) =>
  Object.fromEntries(l.members.flatMap((m) => m.reasons.filter((r) => r.kind === kind).map((r) => [m.row.incumbent.decider.id, r])))

describe('tallyOf', () => {
  it('gives no place to someone with no position on anything', () => {
    expect(tallyOf([])).toMatchObject({ place: 'unknown', known: 0 })
    expect(tallyOf(['unknown', 'unknown'])).toMatchObject({ place: 'unknown', known: 0 })
  })

  it('places someone by the average of the questions they have a position on, leaving out the rest', () => {
    expect(tallyOf(['aligned', 'unknown', 'unknown'])).toEqual({ place: 'aligned', score: 2, for: 1, mixed: 0, against: 0, known: 1 })
    expect(tallyOf(['aligned', 'aligned', 'against'])).toEqual({ place: 'lean_aligned', score: 2 / 3, for: 2, mixed: 0, against: 1, known: 3 })
    expect(tallyOf(['against', 'lean_against', 'against'])).toMatchObject({ place: 'against', against: 3 })
  })

  it('puts an even split in the middle, and takes a half toward it', () => {
    expect(tallyOf(['aligned', 'against']).place).toBe('mixed')
    expect(tallyOf(['aligned', 'lean_aligned']).place).toBe('lean_aligned')
    expect(tallyOf(['mixed', 'lean_against']).place).toBe('mixed')
  })
})

describe('landscapeQuestions', () => {
  const kinds = (over: Partial<TrackerData>) => landscapeQuestions(track(over), main, 'body').map((q) => [q.question.id, q.kind])

  it('takes in what is under the question and its smaller steps, each once, with related questions last', () => {
    const underStep = question('step-bill', { parent_id: 'step' })
    const near = question('near')
    const ask = question('ask', { parent_id: 'main', sort: 3 })
    expect(
      kinds({
        questions: [near, step, underStep, ask, rider, bill, main],
        questionDeciders: [link('ask', 'ana')],
        questionRelations: [relation('main', 'near', 'related'), relation('near', 'main', 'related'), relation('main', 'step')],
      }),
    ).toEqual([
      ['main', 'main_question'],
      ['bill', 'measure'],
      ['rider', 'measure'],
      ['ask', 'ask'],
      ['step', 'smaller_step'],
      ['step-bill', 'measure'],
      ['near', 'related'],
    ])
  })

  it('leaves out what is archived, what is put to another body, and what the question is itself a step of', () => {
    const archived_at = '2026-01-01T00:00:00.000Z'
    expect(
      kinds({
        questions: [main, { ...bill, archived_at }, { ...step, archived_at }, question('elsewhere', { body_id: 'other' }), question('whole')],
        questionRelations: [relation('main', 'step'), relation('main', 'elsewhere'), relation('whole', 'main')],
      }),
    ).toEqual([['main', 'main_question']])
  })
})

describe('landscapeOf', () => {
  it('counts an act that carries up from a measure once, on the measure', () => {
    const l = landscape([did('ana', '2026-02-01', [['bill', 'aligned', 'concrete']], { kind: 'commits' })])
    expect(memberOf(l, 'ana').tally).toMatchObject({ place: 'aligned', known: 1 })
    expect(memberOf(l, 'ana').acts).toBe(1)
    expect(l.fedBy.map((f) => [f.question.id, f.members, f.carried])).toEqual([
      ['main', 0, 1],
      ['bill', 1, 0],
      ['rider', 0, 0],
      ['step', 0, 0],
    ])
  })

  it('counts the question over a measure too when there is something of its own there', () => {
    const l = landscape([did('ana', '2026-02-01', [['bill', 'aligned', 'concrete']], { kind: 'commits' }), did('ana', '2026-03-01', [['main', 'aligned']])])
    expect(memberOf(l, 'ana').tally).toMatchObject({ for: 2, known: 2 })
    const set = landscape([did('ana', '2026-02-01', [['bill', 'aligned', 'concrete']], { kind: 'commits' })], { setPositions: [setPosition('main', 'ana', 'against')] })
    expect(memberOf(set, 'ana').tally).toMatchObject({ place: 'mixed', for: 1, against: 1 })
  })

  it('keeps what someone said of the main question itself apart from a measure they signed', () => {
    const said = did('ana', '2025-02-01', [['main', 'against']])
    const signed = did('ana', '2026-02-01', [['bill', 'aligned', 'concrete']], { kind: 'commits' })
    expect(memberOf(landscape([said, signed]), 'ana')).toMatchObject({ tally: { place: 'mixed', for: 1, against: 1 }, reasons: [{ kind: 'split' }, { kind: 'most_acts' }] })
    const undated = did('ana', null, [['main', 'against']])
    expect(memberOf(landscape([undated, signed]), 'ana').tally).toMatchObject({ for: 1, known: 1 })
  })

  it('counts words for a measure on the main question, where the measure takes only signatures', () => {
    const l = landscape([did('ana', '2026-02-01', [['bill', 'aligned']])])
    expect(memberOf(l, 'ana').tally).toMatchObject({ place: 'aligned', known: 1 })
    expect(l.fedBy.slice(0, 2).map((f) => [f.members, f.carried])).toEqual([[1, 0], [0, 0]])
  })

  it('counts someone aligned with opposing a rider as for the main question', () => {
    const l = landscape([did('ana', '2026-02-01', [['rider', 'aligned']]), did('ben', '2026-02-01', [['rider', 'against']])])
    expect(memberOf(l, 'ana').tally.place).toBe('aligned')
    expect(memberOf(l, 'ben').tally.place).toBe('against')
  })

  it('does not count a related question, whose side is not on file, and still lists it', () => {
    const l = landscape([did('ana', '2026-02-01', [['near', 'aligned']])], { questions: [main, question('near')], questionRelations: [relation('main', 'near', 'related')] })
    expect(memberOf(l, 'ana')).toMatchObject({ tally: { place: 'unknown' }, acts: 0, reasons: [] })
    expect(l.fedBy.at(-1)).toMatchObject({ kind: 'related', isCounted: false, members: 1 })
  })

  it('draws a record as thin when it is one statement or nothing recent, and not when a vote or several items back it', () => {
    const l = landscape([
      did('ana', '2026-10-01', [['main', 'aligned']]),
      did('ben', '2026-10-01', [['bill', 'aligned', 'concrete']], { kind: 'does' }),
      did('cal', '2026-10-01', [['main', 'aligned']]),
      did('cal', '2026-10-02', [['step', 'aligned']]),
      did('dee', '2019-10-01', [['main', 'aligned']]),
      did('dee', '2019-10-02', [['step', 'aligned']]),
    ])
    expect(l.members.filter((m) => m.isThin).map((m) => m.row.incumbent.decider.id).sort()).toEqual(['ana', 'dee'])
    expect(memberOf(l, 'eli')).toMatchObject({ isThin: false, tally: { place: 'unknown' } })
  })

  it('lines members up from for to against, with no record between, and counts seats nobody holds', () => {
    const l = landscape([did('ana', '2026-02-01', [['main', 'against']]), did('ben', '2026-02-01', [['main', 'mixed']]), did('cal', '2026-02-01', [['main', 'aligned']])], {
      seats: [...NAMES, 'empty'].map((n) => seat(`seat-${n}`)),
    })
    expect(l.members.map((m) => m.row.incumbent.decider.id)).toEqual(['cal', 'ben', 'dee', 'eli', 'ana'])
    expect(l.unfilled).toBe(1)
  })

  it('draws someone with two seats once', () => {
    const l = landscape([], { seats: ['a', 'b'].map((s) => seat(s)), roles: [role('a', 'ana'), role('b', 'ana')] })
    expect(l.members).toHaveLength(1)
  })
})

describe('key people', () => {
  it('are nobody when nothing is on file', () => {
    expect(keyPeopleOf(landscape([]))).toEqual([])
  })

  it('include whoever holds an office an open ask is put to on the day viewed', () => {
    const ask = question('ask', { parent_id: 'main' })
    const over = (status: 'open' | 'resolved'): Partial<TrackerData> => ({
      questions: [main, { ...ask, status, closed_on: status === 'open' ? null : '2026-01-01' }],
      offices: [office('chair', { label: 'Chair' })],
      officeHolders: [holder('chair', 'ana', null, '2027-01-01'), holder('chair', 'ben', '2027-01-01', null, 'likely'), holder('chair', 'cal', null, null, 'possible')],
      questionOffices: [{ id: 'ask:chair', question_id: 'ask', office_id: 'chair' }],
      questionDeciders: [link('ask', 'ana'), link('ask', 'dee')],
    })
    const now = reasonsOf(landscape([], over('open')), 'asked')
    expect(Object.keys(now).sort()).toEqual(['ana', 'dee'])
    expect(reasonText(now.ana, formatDate)).toBe('Chair: Whether to support the ask.')
    expect(now.dee).toMatchObject({ roleLabel: null })
    const later = reasonsOf(landscape([], over('open'), NAMES, '2027-02-01'), 'asked')
    expect(reasonText(later.ben, formatDate)).toBe('Chair (likely): Whether to support the ask.')
    expect(reasonsOf(landscape([], over('resolved')), 'asked')).toEqual({})
    const closedOver = { ...over('open'), questions: [{ ...main, status: 'resolved' as const, closed_on: '2026-01-01' }, ask] }
    expect(reasonsOf(landscape([], closedOver), 'asked')).toEqual({})
  })

  it('include whoever has the most acts, and those tied for it', () => {
    const twoBy = (name: string) => [did(name, '2026-02-01', [['main', 'aligned']]), did(name, '2026-02-02', [['main', 'aligned']])]
    expect(reasonsOf(landscape([...twoBy('ana'), did('ben', '2026-02-01', [['main', 'aligned']])]), 'most_acts')).toEqual({ ana: { kind: 'most_acts', acts: 2, tied: false } })
    expect(reasonsOf(landscape([...twoBy('ana'), ...twoBy('ben')]), 'most_acts')).toEqual({ ana: { kind: 'most_acts', acts: 2, tied: true }, ben: { kind: 'most_acts', acts: 2, tied: true } })
    expect(reasonsOf(landscape(NAMES.slice(0, MOST_TIED + 1).flatMap(twoBy)), 'most_acts')).toEqual({})
  })

  it('count an act read on two questions once, and neither an undated act nor someone else’s account', () => {
    const l = landscape([
      did('ana', '2026-02-01', [['main', 'aligned'], ['step', 'aligned']]),
      did('ana', null, [['main', 'aligned']]),
      did('ana', '2026-02-03', [['step', 'aligned', 'presumed']]),
    ])
    expect(memberOf(l, 'ana').acts).toBe(1)
    expect(reasonsOf(l, 'most_acts')).toEqual({})
  })

  it('include whoever acted first, unless many did on that day or nobody else has', () => {
    const on = (name: string, day: string) => did(name, day, [['bill', 'aligned', 'concrete']], { kind: 'commits' })
    expect(reasonsOf(landscape([on('ana', '2026-02-02'), on('ben', '2026-02-01')]), 'first')).toMatchObject({ ben: { on: '2026-02-01', question: { id: 'bill' }, tied: false } })
    expect(Object.keys(reasonsOf(landscape([on('ana', '2026-02-01'), on('ben', '2026-02-01')]), 'first'))).toEqual(['ana', 'ben'])
    expect(reasonsOf(landscape(NAMES.slice(0, MOST_TIED + 1).map((n) => on(n, '2026-02-01'))), 'first')).toEqual({})
    expect(reasonsOf(landscape([on('ana', '2026-02-01')]), 'first')).toEqual({})
  })

  it('include whoever changed sides on a question, with what they were before and since', () => {
    const l = landscape([did('ana', '2025-02-01', [['main', 'against']]), did('ana', '2026-02-01', [['main', 'aligned', 'concrete']], { kind: 'does' })])
    expect(reasonText(reasonsOf(l, 'moved').ana, formatDate)).toBe('main: Opposes before Feb 1, 2026, Supports from then.')
  })

  it('include whoever voted one way and then the other', () => {
    const l = landscape([did('ana', '2025-02-01', [['bill', 'against', 'concrete']], { kind: 'does' }), did('ana', '2026-02-01', [['bill', 'aligned', 'concrete']], { kind: 'does' })])
    expect(reasonsOf(l, 'moved').ana).toMatchObject({ change: { on: '2026-02-01', from: 'against', to: 'mixed' } })
    expect(memberOf(l, 'ana').tally.place).toBe('mixed')
  })

  it('do not date a change where editors have set the position by hand', () => {
    const l = landscape([did('ana', '2025-02-01', [['main', 'against']]), did('ana', '2026-02-01', [['main', 'aligned']])], { setPositions: [setPosition('main', 'ana', 'against')] })
    expect(memberOf(l, 'ana').tally.place).toBe('against')
    expect(reasonsOf(l, 'moved')).toEqual({})
  })

  it('do not take a passing remark, or a firmer word on the same side, for a change', () => {
    const l = landscape([
      did('ana', '2025-02-01', [['main', 'against', 'passing']]),
      did('ana', '2026-02-01', [['main', 'aligned']]),
      did('ben', '2025-02-01', [['main', 'lean_aligned']]),
      did('ben', '2026-02-01', [['main', 'aligned']]),
    ])
    expect(reasonsOf(l, 'moved')).toEqual({})
  })

  it('include whoever took back a commitment, once, by the day viewed', () => {
    const done = [did('ana', '2026-02-01', [['bill', 'aligned', 'concrete']], { kind: 'commits', withdrawn_on: '2026-03-01' })]
    expect(memberOf(landscape(done), 'ana')).toMatchObject({ tally: { place: 'unknown' }, reasons: [{ kind: 'moved', change: { kind: 'withdrawn', question: { id: 'bill' }, on: '2026-03-01' } }] })
    expect(reasonsOf(landscape(done, {}, NAMES, '2026-02-15'), 'moved')).toEqual({})
  })

  it('include whoever is for one question and against another', () => {
    const l = landscape([did('ana', '2026-02-01', [['main', 'against'], ['step', 'aligned']]), did('ben', '2026-02-01', [['main', 'mixed'], ['step', 'aligned']])])
    expect(reasonsOf(l, 'split')).toEqual({ ana: { kind: 'split', for: 1, against: 1 } })
    expect(memberOf(l, 'ana').tally.place).toBe('mixed')
  })

  it('stop at the latest few who have moved, and say how many more there are', () => {
    const names = Array.from({ length: MOST_MOVED + 2 }, (_, i) => `p${i}`)
    const l = landscape(
      names.flatMap((n, i) => [did(n, '2025-01-01', [['main', 'against']]), did(n, `2026-01-0${i + 1}`, [['main', 'aligned']])]),
      {},
      names,
    )
    expect(Object.keys(reasonsOf(l, 'moved')).sort()).toEqual(names.slice(2))
    expect(l.moreMoved).toBe(2)
  })

  it('include whoever has been on one side of the most questions, and nobody with only one', () => {
    const steady = (name: string, alignment: 'aligned' | 'against') => did(name, '2026-02-01', [['main', alignment], ['step', alignment], ['rider', alignment]])
    const l = landscape([steady('ana', 'against'), did('ben', '2026-02-01', [['main', 'aligned'], ['step', 'aligned']]), did('cal', '2026-02-01', [['main', 'aligned'], ['step', 'aligned'], ['rider', 'against']])])
    expect(reasonsOf(l, 'consistent')).toEqual({ ana: { kind: 'consistent', questions: 3, side: -1, tied: false } })
    expect(Object.keys(reasonsOf(landscape([steady('ana', 'against'), steady('ben', 'aligned')]), 'consistent')).sort()).toEqual(['ana', 'ben'])
    expect(reasonsOf(landscape(NAMES.slice(0, MOST_TIED + 1).map((n) => steady(n, 'aligned'))), 'consistent')).toEqual({})
    expect(reasonsOf(landscape([did('ana', '2026-02-01', [['main', 'aligned']])]), 'consistent')).toEqual({})
  })
})
