import { describe, expect, it } from 'vitest'
import { bloc, blocMember, blocQuestion, blocSpeaker, decider, link, partySpeaker, question, role, seat, track } from './fixtures.ts'
import { blocEdits, blocProblems, blocQuestionChoices, blocRemoval, blocRowsOf, findSitting, memberWrites, newSpeaker, partiesIn, questionWrites, seatsText, sittingIn, speakerProblems } from './group-form.ts'

// Two Tidewater members, one independent, one whose term has ended and one only running.
const council = () =>
  track({
    deciders: ['ann', 'bo', 'cy', 'dee', 'eli'].map((id) => decider(id)),
    seats: ['1', '2', '3', '4'].map((n) => seat(n, { label: `Ward ${n}`, region: n === '3' ? 'Lakeside' : null })),
    roles: [
      role('1', 'ann', { affiliation: 'Tidewater' }),
      role('2', 'bo', { affiliation: 'Tidewater' }),
      role('3', 'cy', { affiliation: 'Independent' }),
      role('4', 'dee', { affiliation: 'Highland', ends_on: '2026-01-01' }),
      role('4', 'eli', { affiliation: 'Highland', certainty: 'possible' }),
    ],
  })

const idsOf = (sitting: { person: { id: string } }[]) => sitting.map((s) => s.person.id)

describe('sittingIn', () => {
  it('lists who holds a seat today, not those who left or are only running', () => {
    expect(idsOf(sittingIn('body', council()))).toEqual(['ann', 'bo', 'cy'])
  })

  it('lists someone with two seats once', () => {
    const tracker = track({ deciders: [decider('ann')], seats: [seat('1'), seat('2')], roles: [role('1', 'ann', { affiliation: 'Tidewater' }), role('2', 'ann', { affiliation: 'Tidewater' })] })
    const [only, ...rest] = sittingIn('body', tracker)
    expect(rest).toEqual([])
    expect(only.seats).toHaveLength(2)
    expect(only.affiliations).toEqual(['Tidewater'])
  })
})

describe('partiesIn', () => {
  it('leaves out independents and counts the members sitting today', () => {
    const parties = partiesIn('body', sittingIn('body', council()), [])
    expect(parties.map((p) => [p.affiliation, p.members.length])).toEqual([['Tidewater', 2]])
  })

  it('still lists a party nobody sits for while someone is recorded as speaking for it', () => {
    const parties = partiesIn('body', sittingIn('body', council()), [partySpeaker('Highland', 'dee'), blocSpeaker('farm', 'bo')])
    expect(parties.map((p) => [p.affiliation, p.members.length, p.speakers.length])).toEqual([
      ['Tidewater', 2, 0],
      ['Highland', 0, 1],
    ])
  })
})

describe('who speaks for a group', () => {
  it('is recorded as either a bloc or a party in a body, never both', () => {
    expect(newSpeaker({ bloc: bloc('farm') }, 'ann')).toMatchObject({ bloc_id: 'farm', body_id: null, affiliation: null })
    expect(newSpeaker({ body: { id: 'body' }, affiliation: 'Tidewater' }, 'ann')).toMatchObject({ bloc_id: null, body_id: 'body', affiliation: 'Tidewater' })
  })

  it('has to be on the list and not already recorded', () => {
    expect(speakerProblems('', undefined, [])).toEqual(['Choose who speaks for them.'])
    expect(speakerProblems('Nobody Here', undefined, [])).toHaveLength(1)
    expect(speakerProblems('ann', decider('ann'), [partySpeaker('Tidewater', 'ann')])).toEqual(['ann already speaks for them.'])
    expect(speakerProblems('bo', decider('bo'), [partySpeaker('Tidewater', 'ann')])).toEqual([])
  })
})

describe('blocProblems', () => {
  it('needs a name no other bloc in the body has, whatever its case', () => {
    expect(blocProblems('', [])).toHaveLength(1)
    expect(blocProblems('x'.repeat(200), [])).toHaveLength(1)
    expect(blocProblems('ORCHARD', [bloc('b', { name: 'Orchard' })])).toHaveLength(1)
    expect(blocProblems('Orchard', [])).toEqual([])
  })
})

describe('memberWrites', () => {
  const members = [blocMember('farm', 'ann')]

  it('writes only what differs from who is in the bloc', () => {
    const writes = memberWrites(bloc('farm'), members, new Map([['ann', true], ['bo', true], ['cy', false]]))
    expect(writes).toMatchObject([{ on: 'bloc_members', type: 'insert', row: { bloc_id: 'farm', decider_id: 'bo' } }])
  })

  it('takes someone out by the id of their own row', () => {
    expect(memberWrites(bloc('farm'), members, new Map([['ann', false]]))).toEqual([{ on: 'bloc_members', type: 'delete', id: members[0].id }])
  })
})

it('removes a bloc’s own speakers, members and questions before the bloc', () => {
  const rows = blocRowsOf(bloc('farm'), { blocMembers: [blocMember('farm', 'ann'), blocMember('other', 'ann')], groupSpeakers: [blocSpeaker('farm', 'bo'), partySpeaker('Tidewater', 'bo')], blocQuestions: [blocQuestion('farm', 'ferry'), blocQuestion('other', 'ferry')] })
  const writes = blocRemoval(bloc('farm'), rows)
  expect(writes.map((w) => w.on)).toEqual(['group_speakers', 'bloc_members', 'bloc_questions', 'blocs'])
})

describe('the questions a bloc speaks on', () => {
  it('writes only the ticks that change what is saved', () => {
    const listed = [blocQuestion('farm', 'ferry'), blocQuestion('farm', 'dam')]
    const ticks = new Map([['ferry', true], ['dam', false], ['wells', true], ['roads', false]])
    expect(questionWrites(bloc('farm'), listed, ticks)).toEqual([
      { on: 'bloc_questions', type: 'delete', id: listed[1].id },
      { on: 'bloc_questions', type: 'insert', row: expect.objectContaining({ bloc_id: 'farm', question_id: 'wells' }) },
    ])
  })

  it('are chosen from those put to its body that a position can be presumed on, each followed by the ones under it', () => {
    const tracker = track({
      questions: [
        question('ferry', { sort: 1 }),
        question('fares', { parent_id: 'ferry' }),
        question('ferry-vote', { parent_id: 'ferry', kind: 'formal_act' }),
        question('ask-ann', { parent_id: 'ferry' }),
        question('signed', { sort: 2, kind: 'formal_act' }),
        question('charter', { sort: 3, kind: 'formal_act' }),
        question('charter-terms', { parent_id: 'charter' }),
        question('old', { sort: 4, archived_at: '2026-01-01T00:00:00.000Z' }),
        question('elsewhere', { sort: 5, body_id: 'other' }),
      ],
      questionDeciders: [link('ask-ann', 'ann')],
    })
    expect(blocQuestionChoices('body', tracker).map((q) => q.id)).toEqual(['ferry', 'fares', 'charter', 'charter-terms'])
  })
})

it('writes a new name only when it differs', () => {
  expect(blocEdits(bloc('farm'), { name: 'farm' })).toEqual([])
  expect(blocEdits(bloc('farm'), { name: 'Orchard' })).toEqual([{ on: 'blocs', type: 'update', id: 'farm', changes: { name: 'Orchard' } }])
})

describe('findSitting', () => {
  const sitting = sittingIn('body', council())

  it('finds people by name, party, seat or region, and needs every word', () => {
    expect(idsOf(findSitting(sitting, 'tidewater'))).toEqual(['ann', 'bo'])
    expect(idsOf(findSitting(sitting, 'LAKESIDE'))).toEqual(['cy'])
    expect(idsOf(findSitting(sitting, 'tidewater ward 2'))).toEqual(['bo'])
    expect(idsOf(findSitting(sitting, ' '))).toEqual(['ann', 'bo', 'cy'])
  })

  it('describes a seat by party, label and region', () => {
    expect(seatsText(sitting[2])).toBe('Independent · Ward 3, Lakeside')
  })
})
