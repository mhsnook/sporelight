import { describe, expect, it } from 'vitest'
import type { PositionDecision } from './review-plan.ts'
import { aboutPerson, addedEntry, decisionOf, dateOffer, draftEntries, missingFrom, outlook, presumedEntry, relatedChoices, reportingAct, verdictOf, withWeight, type EntryDraft } from './review-form.ts'
import { act, claimed, decider, link, proposal, question, review, relation, role, seat, setPosition, source, track } from './fixtures.ts'


// An entry ready to publish: one reader's item with both answers and a date.
const ready = (over: Partial<EntryDraft> = {}): EntryDraft => ({
  ...draftEntries([claimed('i1', 'p1', 'ann', 'policy', { reading: 'aligned', weight: 'clear', occurred_on: '2026-11-10' })])[0],
  ...over,
})

describe('draftEntries', () => {
  it('makes one entry of items that share an act and a person, read on the first item’s question and on the others beside it', () => {
    const items = [
      claimed('on-markup', 'p1', 'ann', 'markup', { act_id: 'shared', sort: 2, reading: 'lean_aligned', weight: 'clear' }),
      claimed('bob', 'p1', 'bob', 'policy', { sort: 1, reading: 'against', weight: 'clear' }),
      claimed('on-policy', 'p1', 'ann', 'policy', { act_id: 'shared', sort: 0, reading: 'aligned', weight: 'concrete', kind: 'does', passage: 'The paragraph.' }),
    ]
    const drafts = draftEntries(items)
    expect(drafts.map((d) => [d.decider_id, d.act_id, d.items.map((i) => i.id)])).toEqual([
      ['ann', 'shared', ['on-policy', 'on-markup']],
      ['bob', 'act-of-bob', ['bob']],
    ])
    expect(drafts[0]).toMatchObject({ question_id: 'policy', kind: 'does', reading: 'aligned', weight: 'concrete', passage: 'The paragraph.', wider: null, related: { markup: 'lean_aligned' }, dismissed: false })
    expect(drafts[1].related).toEqual({})
  })

  it('keeps two people apart when their items name the same act', () => {
    const drafts = draftEntries([claimed('i1', 'p1', 'ann', 'policy', { act_id: 'same' }), claimed('i2', 'p1', 'bob', 'policy', { act_id: 'same', sort: 1 })])
    expect(drafts.map((d) => d.decider_id)).toEqual(['ann', 'bob'])
    expect(new Set(drafts.map((d) => d.key)).size).toBe(2)
  })

  it('starts a search lead with no words and no answers, since its excerpt is nobody’s words', () => {
    const [lead] = draftEntries([claimed('lead', 'p1', 'ann', 'policy', { act_id: null, excerpt: 'A search excerpt naming Ann.' })])
    expect(lead).toMatchObject({ quote: '', reading: null, weight: null })
  })

  it('keeps the words of an item that claims a reading, and of one read from an article', () => {
    const [sent] = draftEntries([claimed('i1', 'p1', 'ann', 'policy', { reading: 'aligned', weight: 'clear', quote: 'I am for it.' })])
    expect(sent.quote).toBe('I am for it.')
    const [read] = draftEntries([claimed('i1', 'p1', 'ann', 'policy', { quote: 'I am for it.', passage: 'She said: I am for it.' })])
    expect(read.quote).toBe('I am for it.')
  })

  it('leaves the date empty for a claim with none, and can be published undated', () => {
    const [dated, undated] = draftEntries([claimed('i1', 'p1', 'ann', 'policy', { occurred_on: '2026-11-01', reading: 'aligned', weight: 'clear' }), claimed('i2', 'p1', 'bob', 'policy', { sort: 1, reading: 'aligned', weight: 'clear' })])
    expect(dated.occurred_on).toBe('2026-11-01')
    expect(undated.occurred_on).toBe('')
    expect(missingFrom(undated)).toBeNull()
    expect(verdictOf([undated], '').entries[0]).toMatchObject({ publish: true, occurred_on: '' })
  })

  it('counts an entry as dismissed only when every one of its items was rejected, and leaves a rejected reading out', () => {
    const rejected = { verdict: 'turned_down' as const, reading: 'aligned' as const }
    const [all, some] = draftEntries(
      [
        claimed('a1', 'p1', 'ann', 'policy', { act_id: 'a', sort: 0, ...rejected }),
        claimed('a2', 'p1', 'ann', 'markup', { act_id: 'a', sort: 1, ...rejected }),
        claimed('b1', 'p1', 'bob', 'policy', { act_id: 'b', sort: 2, reading: 'against' }),
        claimed('b2', 'p1', 'bob', 'markup', { act_id: 'b', sort: 3, ...rejected }),
      ],
    )
    expect([all.dismissed, all.related]).toEqual([true, {}])
    expect([some.dismissed, some.related]).toEqual([false, {}])
  })

  it('starts every entry with no note, no position to set and a set position kept', () => {
    expect(ready()).toMatchObject({ note: '', copiedFrom: null, setPosition: null, decision: { action: 'keep', alignment: null, reason: '', liftNote: '' } })
  })
})

describe('addedEntry', () => {
  const ids = () => {
    let n = 0
    return () => `new-${++n}`
  }
  const first = ready({ passage: 'The paragraph.', related: { markup: 'lean_aligned' }, note: 'A note about Ann.', dismissed: true, setPosition: { alignment: 'aligned', reason: 'r' }, decision: { action: 'lift', alignment: null, reason: 'x', liftNote: 'x' } })
  const added = addedEntry(first, 'Ann', ids())

  it('starts from the first entry’s answers, date and passage', () => {
    expect(added).toMatchObject({ question_id: 'policy', kind: 'says', occurred_on: '2026-11-10', reading: 'aligned', weight: 'clear', passage: 'The paragraph.', related: { markup: 'lean_aligned' }, copiedFrom: 'Ann' })
  })

  it('is a new act by nobody yet, with no words, no items and nothing decided', () => {
    expect(added).toMatchObject({ decider_id: null, items: [], quote: '', note: '', dismissed: false, setPosition: null, decision: { action: 'keep', alignment: null, reason: '', liftNote: '' } })
    expect(added.act_id).not.toBe(first.act_id)
    expect(added.key).not.toBe(first.key)
    expect(added.key).not.toBe(added.act_id)
  })

  it('has its own readings on other questions, so changing them leaves the first entry alone', () => {
    added.related.markup = null
    expect(first.related).toEqual({ markup: 'lean_aligned' })
  })
})

describe('aboutPerson', () => {
  const added = addedEntry(ready({ related: { markup: 'lean_aligned' } }), 'Ann')

  it('keeps the readings an added entry started from when its first person is chosen', () => {
    expect(aboutPerson(added, 'bob')).toEqual({ ...added, decider_id: 'bob' })
  })

  it('clears the act and the related readings chosen for one person when the entry moves to another', () => {
    const onBobsAct = reportingAct(aboutPerson(added, 'bob'), act('bobs', 'bob', { kind: 'does', occurred_on: '2026-06-09' }))
    expect(aboutPerson(onBobsAct, 'cy')).toMatchObject({ decider_id: 'cy', act_id: added.newActId, kind: 'says', occurred_on: '', related: {} })
    const concrete = aboutPerson({ ...onBobsAct, weight: 'concrete' }, 'cy')
    expect(concrete.kind).toBe('does')
    expect(withWeight(concrete, 'clear').kind).toBe('says')
  })

  it('keeps the kind and date of a new act, which come from the source', () => {
    expect(aboutPerson({ ...added, decider_id: 'bob', kind: 'commits' }, 'cy')).toMatchObject({ kind: 'commits', occurred_on: '2026-11-10' })
  })

  it('clears a position to set and the decision on a set position, which were for the person before', () => {
    const decided: EntryDraft = { ...added, decider_id: 'bob', setPosition: { alignment: 'against', reason: 'About Bob.' }, decision: { action: 'set', alignment: 'against', reason: 'About Bob.', liftNote: 'About Bob.' } }
    expect(aboutPerson(decided, 'cy')).toMatchObject({ setPosition: null, decision: { action: 'keep', alignment: null, reason: '', liftNote: '' } })
  })

  it('changes nothing when the same person is chosen again', () => {
    const onBobsAct = reportingAct({ ...added, decider_id: 'bob' }, act('bobs', 'bob'))
    expect(aboutPerson(onBobsAct, 'bob')).toBe(onBobsAct)
  })
})

describe('withWeight', () => {
  it('turns words into a use of office when they are read as concrete', () => {
    expect(withWeight(ready(), 'concrete')).toMatchObject({ weight: 'concrete', kind: 'does' })
  })

  it('leaves a commitment a commitment', () => {
    expect(withWeight(ready({ kind: 'commits' }), 'concrete')).toMatchObject({ weight: 'concrete', kind: 'commits' })
  })

  it('gives words back their kind when the weight only passed through concrete', () => {
    expect(withWeight(withWeight(ready(), 'concrete'), 'clear')).toMatchObject({ weight: 'clear', kind: 'says' })
    const onFile = reportingAct(withWeight(ready(), 'concrete'), act('on-file', 'ann', { kind: 'commits' }))
    expect(withWeight(onFile, 'clear')).toMatchObject({ weight: 'clear', kind: 'commits' })
  })

  it('leaves the kind alone for any other weight', () => {
    expect(withWeight(ready(), 'passing')).toMatchObject({ weight: 'passing', kind: 'says' })
    expect(withWeight(ready({ kind: 'does', weight: 'concrete' }), 'clear')).toMatchObject({ weight: 'clear', kind: 'does' })
  })
})

describe('missingFrom', () => {
  it('is null for an entry with a person, words, both answers and a date', () => {
    expect(missingFrom(ready())).toBeNull()
  })

  it('names the one thing an entry lacks', () => {
    expect(missingFrom(ready({ decider_id: null }))).toBe('the person')
    expect(missingFrom(ready({ quote: '  \n ' }))).toBe('the words')
    expect(missingFrom(ready({ reading: null }))).toBe('both answers')
    expect(missingFrom(ready({ weight: null }))).toBe('both answers')
  })

  it('does not hold back an entry with no date, which is published undated', () => {
    expect(missingFrom(ready({ occurred_on: '' }))).toBeNull()
  })

  it('holds back an entry whose date box has text that is not a day, until an act on file gives its own date', () => {
    const misread = ready({ occurred_on: '', dateMisread: true })
    expect(missingFrom(misread)).toBe('a valid date')
    expect(missingFrom(reportingAct(misread, act('on-file', 'ann', { occurred_on: null })))).toBeNull()
    expect(addedEntry(misread, 'Ann').dateMisread).toBe(false)
  })

  it('names the person first, then the words, then the answers', () => {
    const empty = ready({ decider_id: null, quote: '', reading: null, weight: null, occurred_on: '' })
    expect(missingFrom(empty)).toBe('the person')
    expect(missingFrom({ ...empty, decider_id: 'ann' })).toBe('the words')
    expect(missingFrom({ ...empty, decider_id: 'ann', quote: 'Words.' })).toBe('both answers')
    expect(missingFrom({ ...empty, decider_id: 'ann', quote: 'Words.', reading: 'aligned', weight: 'clear' })).toBeNull()
  })
})

describe('outlook', () => {
  const policy = question('policy')
  const bill = question('bill', { parent_id: 'policy', kind: 'formal_act' })
  const set = setPosition('policy', 'bob', 'aligned', 'Promised it at the convention.')
  const tracker = track({
    deciders: [decider('ann'), decider('bob')],
    questions: [policy, bill],
    acts: [act('speech', 'ann', { occurred_on: '2026-02-01' }), act('vote', 'ann', { kind: 'does', occurred_on: '2026-03-01' })],
    reviews: [review('speech', 'policy', 'lean_aligned')],
    setPositions: [set],
  })
  const entry = (over: Partial<EntryDraft> = {}) => ready({ act_id: 'new-act', ...over })

  it('says where the person is listed now and where publishing the entry would leave them', () => {
    const view = outlook(tracker, entry({ reading: 'against' }), policy, 'against')
    expect(view.now).toMatchObject({ standing: 'lean_aligned', calculated: 'lean_aligned', set: undefined })
    expect(view.then).toMatchObject({ standing: 'against', calculated: 'against' })
    expect(view.across).toBeUndefined()
  })

  it('weighs the entry as the form has it', () => {
    expect(outlook(tracker, entry({ weight: 'passing' }), policy, 'against').then?.standing).toBe('lean_aligned')
    expect(outlook(tracker, entry({ weight: 'concrete', kind: 'does', occurred_on: '2026-01-01' }), policy, 'against').then?.standing).toBe('lean_against')
  })

  it('has nothing to say about afterwards until the entry has a person, a reading and a weight', () => {
    for (const view of [outlook(tracker, entry(), policy, null), outlook(tracker, entry({ weight: null }), policy, 'against'), outlook(tracker, entry({ decider_id: null }), policy, 'against')]) {
      expect([view.then, view.across]).toEqual([null, undefined])
    }
    expect(outlook(tracker, entry({ decider_id: null }), policy, 'against').now.standing).toBe('unknown')
  })

  it('reports the position editors set when the reading sits across from it, which stays shown', () => {
    const view = outlook(tracker, entry({ decider_id: 'bob' }), policy, 'against')
    expect(view.across).toEqual(set)
    expect(view.now).toMatchObject({ standing: 'aligned', calculated: 'unknown', set })
    expect(view.then).toMatchObject({ standing: 'aligned', calculated: 'against', set })
  })

  it('reports nothing across for a reading on the same side as the set position, or a mixed one', () => {
    expect(outlook(tracker, entry({ decider_id: 'bob' }), policy, 'lean_aligned').across).toBeUndefined()
    expect(outlook(tracker, entry({ decider_id: 'bob' }), policy, 'mixed').across).toBeUndefined()
  })

  it("puts the entry's reading in place of the one an act already on the record has there", () => {
    const view = outlook(tracker, entry({ act_id: 'speech' }), policy, 'against')
    expect(view.now.calculated).toBe('lean_aligned')
    expect(view.then?.calculated).toBe('against')
  })

  it('goes by the act on file, not the form, when the entry names one', () => {
    const view = outlook(tracker, entry({ act_id: 'vote', kind: 'says', weight: 'concrete', occurred_on: '2020-01-01' }), bill, 'aligned')
    expect(view.then?.standing).toBe('aligned')
  })

  it('reads a formal-act question off the entry only when it is a concrete commitment or use of office', () => {
    expect(outlook(tracker, entry({ kind: 'commits', weight: 'concrete' }), bill, 'aligned').then?.standing).toBe('aligned')
    expect(outlook(tracker, entry({ kind: 'says', weight: 'concrete' }), bill, 'aligned').then?.standing).toBe('unknown')
    expect(outlook(tracker, entry({ kind: 'commits', weight: 'clear' }), bill, 'aligned').then?.standing).toBe('unknown')
  })
})

describe('relatedChoices', () => {
  const policy = question('policy')
  const tracker = track({
    deciders: [decider('ann'), decider('bob')],
    seats: [seat('h1', { chamber: 'House' }), seat('s1', { chamber: 'Senate' })],
    roles: [role('h1', 'ann'), role('s1', 'bob')],
    questions: [
      policy,
      question('bill', { parent_id: 'policy', kind: 'formal_act', sort: 1 }),
      question('house-bill', { parent_id: 'policy', kind: 'formal_act', chamber: 'House', sort: 2 }),
      question('senate-bill', { parent_id: 'policy', kind: 'formal_act', chamber: 'Senate', sort: 3 }),
      question('old-bill', { parent_id: 'policy', kind: 'formal_act', status: 'lapsed', closed_on: '2025-01-03', sort: 4 }),
      question('hearing', { parent_id: 'policy', sort: 5 }),
      question('markup', { parent_id: 'policy', sort: 6 }),
      question('step'),
      question('near-bill'),
      question('closed-step', { status: 'resolved', closed_on: '2025-01-03' }),
      question('shelved-bill', { parent_id: 'policy', kind: 'formal_act', archived_at: '2026-01-01T00:00:00.000Z', sort: 7 }),
      question('shelved-step', { archived_at: '2026-01-01T00:00:00.000Z' }),
      question('under-shelved', { parent_id: 'shelved-step' }),
    ],
    questionDeciders: [link('hearing', 'ann'), link('markup', 'bob')],
    questionRelations: [
      relation('policy', 'step', 'smaller_step'),
      relation('policy', 'closed-step', 'smaller_step', 1),
      relation('policy', 'shelved-step', 'smaller_step', 2),
      relation('policy', 'under-shelved', 'smaller_step', 3),
      relation('policy', 'bill', 'related'),
      relation('policy', 'markup', 'related', 1),
      relation('near-bill', 'bill', 'related'),
    ],
  })
  const choices = (over: Partial<EntryDraft>) => relatedChoices(tracker, ready(over)).map((c) => [c.question.id, c.kind])

  it('offers the rest of the question’s family that is put to the person, then the questions linked to it', () => {
    expect(choices({ question_id: 'bill' })).toEqual([
      ['policy', 'main_question'],
      ['house-bill', 'measure'],
      ['old-bill', 'measure'],
      ['hearing', 'ask'],
      ['step', 'smaller_step'],
      ['closed-step', 'smaller_step'],
      ['near-bill', 'related'],
    ])
  })

  it('offers no main question for an entry read on the main question, and each question once', () => {
    expect(choices({ question_id: 'policy' })).toEqual([
      ['bill', 'measure'],
      ['house-bill', 'measure'],
      ['old-bill', 'measure'],
      ['hearing', 'ask'],
      ['step', 'smaller_step'],
      ['closed-step', 'smaller_step'],
    ])
  })

  it('goes by the person: their chamber’s measures and the asks put to them', () => {
    expect(choices({ question_id: 'policy', decider_id: 'bob' })).toEqual([
      ['bill', 'measure'],
      ['senate-bill', 'measure'],
      ['old-bill', 'measure'],
      ['markup', 'ask'],
      ['step', 'smaller_step'],
      ['closed-step', 'smaller_step'],
    ])
  })

  it('never offers a question that takes no evidence, the entry’s own question, or an ask put to someone else', () => {
    const offered = [...choices({ question_id: 'bill' }), ...choices({ question_id: 'policy' })].map(([id]) => id)
    for (const id of ['shelved-bill', 'shelved-step', 'under-shelved', 'senate-bill', 'markup']) expect(offered).not.toContain(id)
    expect(choices({ question_id: 'bill' }).map(([id]) => id)).not.toContain('bill')
  })

  it('offers nothing until the entry has a person, or for a question that is not on file', () => {
    expect(choices({ decider_id: null })).toEqual([])
    expect(choices({ question_id: 'gone' })).toEqual([])
  })
})

describe('verdictOf', () => {
  const onPolicy = claimed('on-policy', 'p1', 'ann', 'policy', { act_id: 'shared', reading: 'aligned', weight: 'clear', occurred_on: '2026-11-10', passage: 'The paragraph.' })
  const onMarkup = claimed('on-markup', 'p1', 'ann', 'markup', { act_id: 'shared', sort: 1, reading: 'lean_aligned', weight: 'clear' })
  const [two] = draftEntries([onPolicy, onMarkup])

  it('gives a published entry as the plan takes it, with a reading for each question answered', () => {
    const draft = { ...two, quote: '  I am for it.  ', note: ' Checked. ', related: { markup: 'lean_aligned' as const, bill: 'aligned' as const, hearing: null } }
    expect(verdictOf([draft], '  Read in full. ')).toEqual({
      review_note: 'Read in full.',
      entries: [
        {
          decider_id: 'ann',
          items: [onPolicy.item, onMarkup.item],
          note: 'Checked.',
          publish: true,
          act_id: 'shared',
          kind: 'says',
          occurred_on: '2026-11-10',
          quote: 'I am for it.',
          passage: 'The paragraph.',
          weight: 'clear',
          readings: [
            { question_id: 'policy', reading: 'aligned', item: onPolicy.item },
            { question_id: 'markup', reading: 'lean_aligned', item: onMarkup.item },
            { question_id: 'bill', reading: 'aligned', item: null },
          ],
          decision: null,
        },
      ],
    })
  })

  it('leaves out a reading the editor set to none, so the plan rejects its item', () => {
    const [entry] = verdictOf([{ ...two, related: { markup: null } }], '').entries
    expect(entry.publish && entry.readings.map((r) => r.question_id)).toEqual(['policy'])
    expect(entry.items).toEqual([onPolicy.item, onMarkup.item])
  })

  it('gives no review note and no entry note when they are blank', () => {
    const { review_note, entries } = verdictOf([{ ...two, note: '  ' }], ' \n')
    expect([review_note, entries[0].note]).toEqual([null, null])
  })

  it('throws when an entry to publish is missing something, naming it', () => {
    expect(() => verdictOf([ready({ quote: '' })], '')).toThrow('An entry still needs the words.')
    expect(() => verdictOf([ready({ weight: null })], '')).toThrow('An entry still needs both answers.')
    expect(() => verdictOf([ready(), ready({ decider_id: null, items: [] })], '')).toThrow('An entry still needs the person.')
  })

  it('gives a dismissed entry as dismissed, whatever it is missing', () => {
    const lead = claimed('lead', 'p1', 'bob', 'policy', { act_id: null })
    const [draft] = draftEntries([lead])
    expect(verdictOf([{ ...draft, dismissed: true, note: 'Not about this.' }], '').entries).toEqual([{ decider_id: 'bob', items: [lead.item], note: 'Not about this.', publish: false }])
  })

  it('drops a dismissed entry the editor added, which has no item to reject', () => {
    const added = addedEntry(ready(), 'Ann')
    expect(verdictOf([ready(), { ...added, dismissed: true }], '').entries).toHaveLength(1)
  })

  it('dismisses every entry when asked to, complete or not', () => {
    const lead = draftEntries([claimed('lead', 'p1', 'bob', 'policy', { act_id: null, sort: 1 })])[0]
    const { entries } = verdictOf([ready(), lead], 'Spam.', undefined, true)
    expect(entries.map((e) => [e.decider_id, e.publish])).toEqual([
      ['ann', false],
      ['bob', false],
    ])
  })

  it('sets a position the editor asked for on the entry’s question, with its reason trimmed', () => {
    const [entry] = verdictOf([ready({ setPosition: { alignment: 'lean_aligned', reason: ' Told the caucus. ' } })], '').entries
    expect(entry.publish && entry.decision).toEqual({ question_id: 'policy', action: 'set', alignment: 'lean_aligned', reason: 'Told the caucus.' })
  })

  it('throws when a position set by hand has no reason', () => {
    expect(() => verdictOf([ready({ setPosition: { alignment: 'lean_aligned', reason: '   ' } })], '')).toThrow(/needs its reason/)
    const decide = (): PositionDecision => ({ question_id: 'policy', action: 'set', alignment: 'against', reason: '' })
    expect(() => verdictOf([ready()], '', decide)).toThrow(/needs its reason/)
  })

  it('takes the decision on a position already set over one asked for on the entry', () => {
    const keep: PositionDecision = { question_id: 'policy', action: 'keep', reason: null }
    const [entry] = verdictOf([ready({ setPosition: { alignment: 'lean_aligned', reason: 'Told the caucus.' } })], '', () => keep).entries
    expect(entry.publish && entry.decision).toEqual(keep)
  })

  it('asks for no decision on a dismissed entry', () => {
    const asked: string[] = []
    verdictOf([ready({ dismissed: true })], '', (entry) => {
      asked.push(entry.key)
      return null
    })
    expect(asked).toEqual([])
  })
})

describe('decisionOf', () => {
  const across = (decision: Partial<EntryDraft['decision']>) =>
    decisionOf(ready({ question_id: 'markup', reading: 'against', decision: { action: 'keep', alignment: null, reason: '', liftNote: '', ...decision } }))

  it('sets the position chosen, or the one the entry points to when none was chosen', () => {
    expect(across({ action: 'set', alignment: 'lean_against', reason: ' Said so twice. ' })).toEqual({ question_id: 'markup', action: 'set', alignment: 'lean_against', reason: 'Said so twice.' })
    expect(across({ action: 'set', alignment: null, reason: 'Said so twice.' })).toMatchObject({ action: 'set', alignment: 'against' })
  })

  it('keeps the set position, with a new reason only when one was typed', () => {
    expect(across({ action: 'keep', alignment: null, reason: '' })).toEqual({ question_id: 'markup', action: 'keep', reason: null })
    expect(across({ action: 'keep', alignment: null, reason: ' Still promised. ' })).toEqual({ question_id: 'markup', action: 'keep', reason: 'Still promised.' })
  })

  it('lifts the set position, with what was typed as a note', () => {
    expect(across({ action: 'lift', liftNote: '  ' })).toEqual({ question_id: 'markup', action: 'lift', note: null })
    expect(across({ action: 'lift', liftNote: ' The vote settles it. ' })).toEqual({ question_id: 'markup', action: 'lift', note: 'The vote settles it.' })
  })

  it('never makes the note on lifting the public reason, or the reason the note', () => {
    const typedBoth = { reason: 'Said so twice.', liftNote: 'Ask the others first.' }
    expect(across({ ...typedBoth, action: 'lift' })).toMatchObject({ note: 'Ask the others first.' })
    for (const action of ['keep', 'set'] as const) {
      expect(across({ ...typedBoth, action })).toMatchObject({ reason: 'Said so twice.' })
      expect(JSON.stringify(across({ ...typedBoth, action }))).not.toContain('Ask the others')
    }
    expect(across({ action: 'keep', liftNote: 'Ask the others first.' })).toMatchObject({ reason: null })
    expect(across({ action: 'set', liftNote: 'Ask the others first.' })).toMatchObject({ reason: '' })
  })
})

describe('dateOffer', () => {
  it('offers the day the source was published, with where that date came from', () => {
    expect(dateOffer(source('article', { published_on: '2018-07-19', published_on_from: 'page' }))).toEqual({ date: '2018-07-19', from: 'page' })
  })

  it('offers nothing when the publish date is not known, rather than the day the article was read', () => {
    expect(dateOffer(source('article'))).toBeNull()
    expect(dateOffer(source('article', { published_on: null, published_on_from: 'editor' }))).toBeNull()
  })
})

describe('reportingAct', () => {
  const draft = draftEntries([claimed('i1', 'p1', 'ann', 'policy', { act_id: 'proposed', kind: 'says', occurred_on: '2026-11-10', reading: 'against', weight: 'clear' })])[0]
  const onFile = act('on-file', 'ann', { kind: 'does', occurred_on: '2026-06-09' })

  it('takes the id, kind and date of an act on file', () => {
    expect(reportingAct(draft, onFile)).toMatchObject({ act_id: 'on-file', kind: 'does', occurred_on: '2026-06-09', newActId: 'proposed' })
  })

  it('goes back to the id the new act would take, and publishes under whichever is chosen', () => {
    const chosen = reportingAct(draft, onFile)
    expect(verdictOf([chosen], '').entries[0]).toMatchObject({ publish: true, act_id: 'on-file' })
    expect(reportingAct(chosen, null).act_id).toBe('proposed')
  })
})

describe('an entry that leaves its own question out', () => {
  const onPolicy = claimed('i1', 'p1', 'ann', 'policy', { act_id: 'a', reading: 'aligned', weight: 'clear', occurred_on: '2026-11-10' })
  const onMarkup = claimed('i2', 'p1', 'ann', 'markup', { act_id: 'a', sort: 1, reading: 'against', weight: 'clear', occurred_on: '2026-11-10' })

  it('is published on the related questions only, and still holds the item it left so the plan dismisses it', () => {
    const skipped = { ...draftEntries([onPolicy, onMarkup])[0], mainSkipped: true }
    const [entry] = verdictOf([skipped], '').entries
    expect(entry.publish && entry.readings).toEqual([{ question_id: 'markup', reading: 'against', item: onMarkup.item }])
    expect(entry.items).toEqual([onPolicy.item, onMarkup.item])
  })

  it('cannot be published with no related question read either', () => {
    const skipped = { ...draftEntries([onPolicy])[0], mainSkipped: true }
    expect(missingFrom(skipped)).toBe('both answers')
    expect(() => verdictOf([skipped], '')).toThrow('both answers')
  })
})

describe('presumedEntry', () => {
  it('starts from what the source says of someone, counted as presumed, with no answer and no passage', () => {
    const first = draftEntries([claimed('i1', 'p1', 'ann', 'policy', { reading: 'aligned', weight: 'clear', occurred_on: '2026-11-10', passage: 'Ann said so.', quote: 'Ann said so.' })])[0]
    const made = presumedEntry(first, 'bob', 'does not support it', () => 'new')
    expect(made).toMatchObject({ decider_id: 'bob', items: [], quote: 'does not support it', passage: null, reading: null, weight: 'presumed', kind: 'says', occurred_on: '2026-11-10', related: {} })
    expect(missingFrom(made)).toBe('both answers')
  })
})

describe('the text around a passage', () => {
  const read = claimed('i1', 'p1', 'ann', 'policy', { reading: 'aligned', weight: 'clear', quote: 'I am for it.', passage: 'She said: I am for it.' })
  const context = { id: 'i1', proposal_id: 'p1', proposal_item_id: 'i1', before: 'First paragraph.\n\nSecond paragraph.', after: 'Last paragraph.' }

  it('is kept on the entry in the article’s order, with the passage where it sat', () => {
    expect(draftEntries([read], [context])[0].wider).toEqual(['First paragraph.', 'Second paragraph.', 'She said: I am for it.', 'Last paragraph.'])
  })

  it('goes with an added entry, so other words in it can be marked for another person', () => {
    const [first] = draftEntries([read], [context])
    expect(addedEntry(first, 'Ann').wider).toEqual(first.wider)
  })

  it('is nothing for an item that came with no passage or no context', () => {
    expect(draftEntries([read])[0].wider).toBeNull()
    expect(draftEntries([{ ...read, passage: null }], [context])[0].wider).toBeNull()
  })
})
