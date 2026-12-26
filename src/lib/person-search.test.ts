import { describe, expect, it } from 'vitest'
import { body, decider, question, role, seat, track } from './fixtures.ts'
import { bodyOptions, everyoneOptions, personSearch, questionOptions, rosterOptions, type PersonOption } from './person-search.ts'

const person = (name: string, detail = '', other_names: string[] = []): PersonOption => ({ id: `${name} ${detail}`, slug: name, name, sort_name: name, detail, other_names })

const found = (people: PersonOption[], typed: string) => personSearch(people)(typed).found.map((p) => p.name)

describe('rosterOptions', () => {
  it('gives everyone the question is put to with their seat and party, and nobody else', () => {
    const tracker = track({
      deciders: [decider('ann'), decider('bob'), decider('cy')],
      seats: [seat('Ward 1'), seat('Ward 2'), seat('Elsewhere', { body_id: 'other' })],
      roles: [role('Ward 1', 'ann', { affiliation: 'Tide' }), role('Ward 2', 'bob'), role('Elsewhere', 'cy')],
      questions: [question('policy')],
    })
    expect(rosterOptions(tracker, tracker.questionById.get('policy')!).map((p) => [p.id, p.detail])).toEqual([
      ['ann', 'Ward 1 · Tide'],
      ['bob', 'Ward 2'],
    ])
  })

  it('adds someone named beside the roster once, and with no seat here', () => {
    const tracker = track({ deciders: [decider('ann'), decider('cy')], seats: [seat('Ward 1')], roles: [role('Ward 1', 'ann')], questions: [question('policy')] })
    expect(rosterOptions(tracker, tracker.questionById.get('policy')!, tracker.deciders).map((p) => [p.id, p.detail])).toEqual([
      ['ann', 'Ward 1'],
      ['cy', ''],
    ])
  })
})

describe('everyoneOptions', () => {
  it('gives everyone on file with each of their seats and parties once, or says they have no seat', () => {
    const tracker = track({
      deciders: [decider('ann'), decider('bob')],
      seats: [seat('Ward 1'), seat('Elsewhere', { body_id: 'other' })],
      roles: [role('Ward 1', 'ann', { affiliation: 'Tide' }), role('Elsewhere', 'ann', { affiliation: 'Tide' })],
    })
    expect(everyoneOptions(tracker).map((p) => [p.name, p.detail])).toEqual([
      ['ann', 'Ward 1, Elsewhere · Tide'],
      ['bob', 'No seat'],
    ])
  })

  it('notes who holds none of their seats on the day viewed', () => {
    const tracker = track({
      deciders: [decider('ann'), decider('bob'), decider('cy'), decider('dee')],
      seats: [seat('Ward 1')],
      roles: [role('Ward 1', 'ann'), role('Ward 1', 'bob', { ends_on: '2020-01-01' }), role('Ward 1', 'cy', { certainty: 'possible' })],
    })
    expect(everyoneOptions(tracker).flatMap((p) => (p.note ? [p.name] : []))).toEqual(['bob', 'cy'])
  })
})

describe('questionOptions and bodyOptions', () => {
  it('finds a question by its short name, its title and a body it is put to, archived or not, and not by the words every question starts with', () => {
    const tracker = track({
      bodies: [body('council', { name: 'Harbor Council' })],
      questions: [question('ferry', { body_id: 'council', title: 'a free harbor ferry', short_title: 'Ferry' }), question('fee', { body_id: 'council', title: 'the berth fee', short_title: 'Berth fee', archived_at: '2026-01-01T00:00:00.000Z' })],
    })
    const options = questionOptions(tracker)
    expect(found(options, 'free harb')).toEqual(['Ferry'])
    expect(found(options, 'council')).toEqual(['Berth fee', 'Ferry'])
    expect(found(options, 'whether to support')).toEqual([])
    expect(options.map((o) => o.note)).toEqual(['Whether to support the berth fee · archived', 'Whether to support a free harbor ferry'])
  })

  it('finds a body by its name and by its place', () => {
    const tracker = track({ bodies: [body('council', { name: 'Harbor Council', jurisdiction: 'Bayport' }), body('senate', { name: 'Senate' })] })
    expect(found(bodyOptions(tracker), 'bayp')).toEqual(['Harbor Council'])
    expect(found(bodyOptions(tracker), 'sen')).toEqual(['Senate'])
  })
})

describe('personSearch', () => {
  const council = [
    person('Odalys Brennan', 'Ward 1 · Harbor Forward'),
    person('Bartholomew Sato', 'Ward 4 · Dockside Alliance', ['Barry Sato']),
    person('U. T. Khorram', 'Quarry Hill · Independent'),
    person('Zoë Núñez-Park', 'Ward 6 · Harbor Forward'),
  ]

  it('gives everyone, in the order given, for an empty box or one with nothing to match on', () => {
    expect(personSearch(council)('').found).toEqual(council)
    expect(personSearch(council)(' . ').found).toEqual(council)
  })

  it('finds a name written with initials however the initials are typed, at each key on the way', () => {
    for (const typed of ['ut kh', 'UT Khorram', 'u.t. kh', 'u t kh', 'utkh', 'u. t. k', 'u t']) expect(found(council, typed), typed).toEqual(['U. T. Khorram'])
  })

  it('finds initials typed with stops in a name written without', () => {
    expect(found([person('UT Khorram')], 'U. T. Kh')).toEqual(['UT Khorram'])
  })

  it('ignores case, diacritics and apostrophes on either side', () => {
    expect(found(council, 'zoe nunez')).toEqual(['Zoë Núñez-Park'])
    expect(found([person('Mara O’Dell')], 'odell')).toEqual(['Mara O’Dell'])
    expect(found([person('Zoe Park')], 'ZOË')).toEqual(['Zoe Park'])
  })

  it('finds a person by another of their names, their seat or their party', () => {
    expect(found(council, 'barry')).toEqual(['Bartholomew Sato'])
    expect(found(council, 'quarry')).toEqual(['U. T. Khorram'])
    expect(found(council, 'harbor forward')).toEqual(['Odalys Brennan', 'Zoë Núñez-Park'])
  })

  it('finds a person by the name they are sorted under', () => {
    expect(found([{ ...person('Bernie Hale'), sort_name: 'Hale, Bernard' }], 'hale, bernard')).toEqual(['Bernie Hale'])
  })

  it('gives the other name that has what the name and seat do not, so a row can say why it is there', () => {
    const people = [person('Bartholomew Sato', 'Ward 4', ['B. Sato', 'Barry Sato'])]
    const otherName = (typed: string) => personSearch(people)(typed).otherNames.get(people[0].id)
    expect(otherName('barry')).toBe('Barry Sato')
    expect(otherName('arry')).toBe('Barry Sato')
    expect(otherName('barry ward')).toBe('Barry Sato')
    expect(otherName('barry sato')).toBe('Barry Sato')
    expect(otherName('sato')).toBeUndefined()
    expect(otherName('ward 4')).toBeUndefined()
    expect(otherName('')).toBeUndefined()
  })

  it('passes over an other name that is not text', () => {
    expect(found([person('Ann Example', '', [null as unknown as string, 'Annie'])], 'annie')).toEqual(['Ann Example'])
  })

  it('narrows by a name and a seat or party typed together', () => {
    expect(found(council, 'harbor zoe')).toEqual(['Zoë Núñez-Park'])
    expect(found(council, 'sato harbor')).toEqual([])
  })

  it('puts names that start with the text first, then word starts, then text inside a word, each in the order given', () => {
    const people = [person('Joanna Reed'), person('Reed Anders'), person('Lee Annis'), person('Bo Hale', 'Ansel Ward'), person('Anders Lee')]
    expect(found(people, 'an')).toEqual(['Anders Lee', 'Reed Anders', 'Lee Annis', 'Bo Hale', 'Joanna Reed'])
  })

  it('does not match text that runs from the middle of one word into the next', () => {
    expect(found([person('Anna Skinner')], 'nask')).toEqual([])
  })

  it('keeps two people with one name apart, and finds each by their seat', () => {
    const twins = [person('Ann Example', 'Ward 1'), person('Ann Example', 'Ward 2')]
    expect(personSearch(twins)('ann').found).toEqual(twins)
    expect(personSearch(twins)('ann ward 2').found).toEqual([twins[1]])
  })
})
