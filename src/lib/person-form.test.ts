import { describe, expect, it } from 'vitest'
import { PERSON_LIMITS, newPerson, otherNamesIn, personEdits, personInputOf, personProblems, readPersonForm, sortNameOf } from './person-form.ts'
import { decider } from './fixtures.ts'

const form = (fields: [string, string][]) => {
  const f = new FormData()
  for (const [k, v] of fields) f.append(k, v)
  return f
}

describe('readPersonForm', () => {
  it('trims the fields and leaves empty ones null', () => {
    expect(readPersonForm(form([['name', '  Rosa Delgado '], ['sort_name', ' '], ['url', '']]))).toEqual({ name: 'Rosa Delgado', sort_name: null, other_names: [], url: null })
  })

  it('reads the fields under a prefix, so the role form can add someone beside the role', () => {
    expect(readPersonForm(form([['name', 'Not this'], ['new_name', 'Rosa Delgado'], ['new_url', 'https://example.org']]), 'new_')).toEqual({ name: 'Rosa Delgado', sort_name: null, other_names: [], url: 'https://example.org' })
  })
})

describe('otherNamesIn', () => {
  it('reads one name to a line, without empty lines, spare spaces or a name given twice', () => {
    expect(otherNamesIn(' Rosie  Delgado \n\nR. M. Delgado\r\nrosie delgado')).toEqual(['Rosie Delgado', 'R. M. Delgado'])
    expect(otherNamesIn('')).toEqual([])
  })

  it('is read from the form, under a prefix too', () => {
    expect(readPersonForm(form([['name', 'Rosa Delgado'], ['other_names', 'Rosie Delgado\nRo']])).other_names).toEqual(['Rosie Delgado', 'Ro'])
    expect(readPersonForm(form([['new_name', 'Rosa Delgado'], ['new_other_names', 'Rosie Delgado']]), 'new_').other_names).toEqual(['Rosie Delgado'])
  })
})

describe('personProblems', () => {
  const rosa = { name: 'Rosa Delgado', sort_name: null, url: null }

  it('takes other names up to the limit, each no longer than a name', () => {
    const many = Array.from({ length: PERSON_LIMITS.other_names + 1 }, (_, i) => `Rosie ${i}`)
    expect(personProblems({ ...rosa, other_names: many.slice(1) })).toEqual([])
    expect(personProblems({ ...rosa, other_names: many })).toEqual([`There are more than ${PERSON_LIMITS.other_names} other names.`])
    expect(personProblems({ ...rosa, other_names: ['R'.repeat(PERSON_LIMITS.name + 1)] })).toEqual([`An other name is longer than ${PERSON_LIMITS.name} characters.`])
  })

  it('turns away an other name that is the name', () => {
    expect(personProblems({ ...rosa, other_names: ['rosa delgado'] })).toEqual(['An other name is the same as the name.'])
  })

  it('needs a name, and a link that is a web address', () => {
    expect(personProblems({ name: 'Rosa Delgado', sort_name: null, other_names: [], url: 'https://example.org/rosa' })).toEqual([])
    expect(personProblems({ name: '', sort_name: null, other_names: [], url: 'javascript:alert(1)' })).toHaveLength(2)
  })
})

describe('sortNameOf', () => {
  it('files someone under the last word of their name', () => {
    expect(sortNameOf('Rosa María Delgado')).toBe('Delgado, Rosa María')
    expect(sortNameOf('Cher')).toBe('Cher')
  })
})

describe('newPerson', () => {
  it('gives a new id, and a slug from the name that no one else has', () => {
    const made = newPerson({ name: 'Rosa Delgado', sort_name: null, other_names: [], url: null }, [{ ...decider('a'), slug: 'rosa-delgado' }], () => 'new-1')
    expect(made).toEqual({ id: 'new-1', slug: 'rosa-delgado-2', name: 'Rosa Delgado', sort_name: 'Delgado, Rosa', other_names: [], external_id: null, url: null })
  })
})

describe('personEdits', () => {
  const rosa = { ...decider('seed-rosa'), slug: 'rosa-delgado', name: 'Rosa Delgado', sort_name: 'Delgado, Rosa', external_id: 'X1' }

  it('changes only what the form changed, never the slug or the external id', () => {
    expect(personEdits(rosa, personInputOf(rosa))).toEqual([])
    expect(personEdits(rosa, { name: 'Rosa M. Delgado', sort_name: 'Delgado, Rosa', other_names: [], url: 'https://example.org' })).toEqual([
      { on: 'deciders', type: 'update', id: 'seed-rosa', changes: { name: 'Rosa M. Delgado', url: 'https://example.org' } },
    ])
  })

  it('writes the other names only when they differ', () => {
    const known = { ...rosa, other_names: ['Rosie Delgado'] }
    expect(personEdits(known, { ...personInputOf(known), other_names: ['Rosie Delgado'] })).toEqual([])
    expect(personEdits(known, { ...personInputOf(known), other_names: ['Rosie Delgado', 'Ro Delgado'] })).toEqual([
      { on: 'deciders', type: 'update', id: 'seed-rosa', changes: { other_names: ['Rosie Delgado', 'Ro Delgado'] } },
    ])
    expect(personEdits(known, { ...personInputOf(known), other_names: [] })).toEqual([{ on: 'deciders', type: 'update', id: 'seed-rosa', changes: { other_names: [] } }])
  })

  it('files them under their name again when the sort name is cleared', () => {
    expect(personEdits(rosa, { name: 'Rosa Ortiz', sort_name: null, other_names: [], url: null })).toEqual([{ on: 'deciders', type: 'update', id: 'seed-rosa', changes: { name: 'Rosa Ortiz', sort_name: 'Ortiz, Rosa' } }])
  })
})
