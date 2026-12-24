import { describe, expect, it } from 'vitest'
import { decider, question, role, seat, track } from './fixtures.ts'
import { personSearch, rosterOptions, type PersonOption } from './person-search.ts'

const person = (name: string, detail = '', other_names: string[] = []): PersonOption => ({ id: `${name} ${detail}`, name, detail, other_names })

const found = (people: PersonOption[], typed: string) => personSearch(people)(typed).map((p) => p.name)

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
})

describe('personSearch', () => {
  const council = [
    person('Odalys Brennan', 'Ward 1 · Harbor Forward'),
    person('Bartholomew Sato', 'Ward 4 · Dockside Alliance', ['Barry Sato']),
    person('U. T. Khorram', 'Quarry Hill · Independent'),
    person('Zoë Núñez-Park', 'Ward 6 · Harbor Forward'),
  ]

  it('gives everyone, in the order given, for an empty box or one with nothing to match on', () => {
    expect(personSearch(council)('')).toEqual(council)
    expect(personSearch(council)(' . ')).toEqual(council)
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
    expect(personSearch(twins)('ann')).toEqual(twins)
    expect(personSearch(twins)('ann ward 2')).toEqual([twins[1]])
  })
})
