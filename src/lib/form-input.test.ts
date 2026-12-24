import { describe, expect, it } from 'vitest'
import { chooseSlug, dateProblems } from './form-input.ts'
import { question } from './fixtures.ts'

describe('chooseSlug', () => {
  it('makes the address from the short name and steps past ones in use', () => {
    expect(chooseSlug('Medicare at 55', new Set())).toBe('medicare-at-55')
    expect(chooseSlug('Medicare at 55', new Set(['medicare-at-55', 'medicare-at-55-2']))).toBe('medicare-at-55-3')
  })

  it('puts a sub-question’s address under its parent’s', () => {
    expect(chooseSlug('H.R. 1', new Set(), question('m4a', { slug: 'medicare-for-all' }))).toBe('medicare-for-all-h-r-1')
  })

  it('falls back to the word given when the name has no letters or numbers', () => {
    expect(chooseSlug('—', new Set(['person']), undefined, 'person')).toBe('person-2')
  })
})

describe('dateProblems', () => {
  it('refuses text in a date field that is not a day that exists', () => {
    expect(dateProblems('2027-01-03', null, true)).toEqual([])
    for (const typed of ['31-02-2027', '2027-02-31', '2027-1-3']) expect(dateProblems(typed, typed, true)).toEqual(['The start date is not a date.', 'The end date is not a date.'])
  })
})
