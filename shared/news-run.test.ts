import { describe, expect, it } from 'vitest'
import { issueText } from './schema.ts'
import { FREQUENCIES, MAX_PAST_MONTHS, isOnSite, monthSpan, pastMonths, pastSearchSchema, searchHours, searchIsDue, type Frequency } from './news-run.ts'

const asked = (over: Record<string, unknown> = {}) => ({ question_id: 'q', terms: 'Tank Conservation Amendment Bill', from: '2025-08-10', to: '2026-02-18', ...over })
const problem = (over: Record<string, unknown>) => {
  const parsed = pastSearchSchema.safeParse(asked(over))
  return parsed.success ? null : issueText(parsed.error)
}

describe('pastMonths', () => {
  const TODAY = '2026-12-23'

  it('lists each month the range touches, across a year end', () => {
    expect(pastMonths({ from: '2025-11-20', to: '2026-02-01' }, TODAY)).toEqual(['2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01'])
    expect(pastMonths({ from: '2026-02-03', to: '2026-02-18' }, TODAY)).toEqual(['2026-02-01'])
  })

  it('stops at the month today is in', () => {
    expect(pastMonths({ from: '2026-11-05', to: '2027-03-01' }, TODAY)).toEqual(['2026-11-01', '2026-12-01'])
    expect(pastMonths({ from: '2027-01-01', to: '2027-03-01' }, TODAY)).toEqual([])
  })

  it('lists nothing when the range ends before it starts, or a day is not a date', () => {
    expect(pastMonths({ from: '2026-03-01', to: '2026-02-18' }, TODAY)).toEqual([])
    expect(pastMonths({ from: '', to: '2026-02-18' }, TODAY)).toEqual([])
  })
})

describe('monthSpan', () => {
  it('counts the months a range touches without listing them', () => {
    expect(monthSpan('2025-11-20', '2026-02-01')).toBe(4)
    expect(monthSpan('0001-01-01', '9999-12-31')).toBe(9999 * 12)
    expect(monthSpan('2026-03-01', '2026-02-18')).toBe(0)
  })
})

describe('pastSearchSchema', () => {
  it('takes a range with no site', () => {
    expect(pastSearchSchema.parse(asked())).toEqual({ ...asked(), site: null })
    expect(pastSearchSchema.parse(asked({ site: '  ' })).site).toBeNull()
  })

  it('reads a site from a host name or from the address of a page on it', () => {
    expect(pastSearchSchema.parse(asked({ site: 'News.Example' })).site).toBe('news.example')
    expect(pastSearchSchema.parse(asked({ site: 'https://www.news.example/topic/tanks?page=2' })).site).toBe('news.example')
  })

  it.each([
    ['a site that is not a host name', { site: 'the hindu' }, 'site: Give the site as a host name, such as example.com, or the address of a page on it.'],
    ['a day that is not a date', { from: 'August' }, 'from: Give the first day as a date.'],
    ['a range that ends before it starts', { from: '2026-03-01' }, 'to: The last day is before the first.'],
    ['a range longer than a run covers', { from: '2025-02-18' }, `to: One run covers at most ${MAX_PAST_MONTHS} months. Search a longer stretch as several runs.`],
    ['search words too short to search for', { terms: ' a ' }, 'terms: Give at least three characters to search for.'],
  ])('refuses %s', (_, over, expected) => {
    expect(problem(over)).toBe(expected)
  })
})

describe('isOnSite', () => {
  it('takes the site and its subdomains, and nothing that only ends in its name', () => {
    expect(isOnSite('https://news.example/a', 'news.example')).toBe(true)
    expect(isOnSite('https://www.news.example/a', 'news.example')).toBe(true)
    expect(isOnSite('https://city.news.example/a', 'news.example')).toBe(true)
    expect(isOnSite('https://fakenews.example/a', 'news.example')).toBe(false)
    expect(isOnSite('not an address', 'news.example')).toBe(false)
  })
})

describe('searchIsDue', () => {
  const due = (frequency: Frequency, last: string | null, now: string) => searchIsDue(frequency, last, new Date(now))

  it('is due once one of the day’s hours has begun since the last run', () => {
    expect(due('daily', '2026-11-18T14:17:00Z', '2026-11-19T13:17:00Z')).toBe(false)
    expect(due('daily', '2026-11-18T14:17:00Z', '2026-11-19T14:17:00Z')).toBe(true)
    expect(due('daily', '2026-11-19T14:17:00Z', '2026-11-19T15:17:00Z')).toBe(false)
    expect(due('twice_daily', '2026-11-18T14:17:00Z', '2026-11-19T02:17:00Z')).toBe(true)
    expect(due('hourly', '2026-11-19T01:17:00Z', '2026-11-19T02:17:00Z')).toBe(true)
  })

  it('makes up an hour that was missed, and then waits for the next one', () => {
    expect(due('daily', '2026-11-16T14:17:00Z', '2026-11-19T09:17:00Z')).toBe(true)
    expect(due('daily', '2026-11-19T09:17:00Z', '2026-11-19T10:17:00Z')).toBe(false)
    expect(due('daily', null, '2026-11-19T09:17:00Z')).toBe(true)
  })

  it('is never due when a search runs only when asked', () => {
    expect(due('asked', null, '2026-11-19T14:17:00Z')).toBe(false)
    expect(due('asked', '2020-01-01T00:00:00Z', '2026-11-19T14:17:00Z')).toBe(false)
  })

  it.each(FREQUENCIES)('makes a %s day’s runs at searchHours when fired every hour', (frequency) => {
    let last: string | null = '2026-11-18T23:59:00Z'
    const ran: number[] = []
    for (let hour = 0; hour < 24; hour++) {
      const now = new Date(Date.UTC(2026, 10, 19, hour, 17))
      if (!searchIsDue(frequency, last, now)) continue
      last = now.toISOString()
      ran.push(hour)
    }
    expect(ran).toEqual(searchHours(frequency))
  })
})
