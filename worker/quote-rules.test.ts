import { describe, expect, it } from 'vitest'
import { NAME_NEAR_CHARS } from '../shared/news-run.ts'
import { isNamedNear } from './quote-rules.ts'

describe('isNamedNear', () => {
  const quote = { start: 1000, end: 1100 }
  const name = (start: number, id = 'ann') => ({ id, start, end: start + 9 })
  const near = (names: ReturnType<typeof name>[], kind: 'says' | 'commits' | 'does' = 'says') => isNamedNear(names, 'ann', kind, quote)

  it('counts a name up to NAME_NEAR_CHARS before or after the quote', () => {
    expect(near([name(quote.start - NAME_NEAR_CHARS - 9)])).toBe(true)
    expect(near([name(quote.start - NAME_NEAR_CHARS - 10)])).toBe(false)
    expect(near([name(quote.end + NAME_NEAR_CHARS)])).toBe(true)
    expect(near([name(quote.end + NAME_NEAR_CHARS + 1)])).toBe(false)
  })

  it('does not count someone else’s name', () => {
    expect(near([name(990, 'bob')])).toBe(false)
    expect(near([])).toBe(false)
  })

  it('counts a name inside the quote for a commitment or a use of office, and not for a statement', () => {
    expect(near([name(1050)], 'says')).toBe(false)
    expect(near([name(1050)], 'commits')).toBe(true)
    expect(near([name(1050)], 'does')).toBe(true)
  })

  it('counts any of the places the person is named', () => {
    expect(near([name(0), name(1050), name(1110)])).toBe(true)
  })
})
