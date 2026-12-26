import { describe, expect, it } from 'vitest'
import { NAME_NEAR_CHARS } from '../shared/news-run.ts'
import { isNamedNear } from './quote-rules.ts'

describe('isNamedNear', () => {
  const quote = { start: 1000, end: 1100 }
  const name = (start: number, id = 'ann') => ({ id, start, end: start + 9 })
  const near = (names: ReturnType<typeof name>[], kind: 'says' | 'commits' | 'does' = 'says') => isNamedNear('x'.repeat(3000), names, 'ann', kind, quote)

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

  it.each([
    ['“I will vote for it,” Alpha said, “and soon.”', true],
    ['"I will vote for it," Alpha said, "and soon."', true],
    ['"I will vote for it", Alpha said, "and soon."', true],
    ['‘I will vote for the members’ bill,’ Alpha said, ‘and soon.’', true],
    ["'I'll vote for it,' Alpha said, 'and soon.'", true],
    ['‘I will vote for the members’ bill, as Alpha will, and soon.’', false],
    ['“I will vote for it, whatever Alpha thinks, and soon.”', false],
    ['“I will vote for it,” said Beta, “and Alpha will too.”', false],
    ['"I will vote for it," said Beta, "and Alpha will too."', false],
    ['Beta said she agrees with “what Alpha wants” on it', false],
    ['Alpha said she would vote for it', false],
  ])('in the statement %s, takes a name between its quoted parts for the speaker: %s', (text, expected) => {
    const start = /^["“'‘]/.test(text) ? 1 : 0
    const at = text.indexOf('Alpha')
    expect(isNamedNear(text, [{ id: 'ann', start: at, end: at + 5 }], 'ann', 'says', { start, end: text.length })).toBe(expected)
  })

  it('counts any of the places the person is named', () => {
    expect(near([name(0), name(1050), name(1110)])).toBe(true)
  })
})
