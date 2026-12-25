import { describe, expect, it } from 'vitest'
import { WRITTEN, WRITTEN_DAYS, WRITTEN_TIME } from './date-fixtures.ts'
import { datesIn } from './dates.ts'
import { DATE_STYLES, DEFAULT_DATE_STYLE, dateStyleOf, siteSchema } from './schema.ts'

describe.each(DATE_STYLES)('dates written %s', (style) => {
  const dates = datesIn(style)
  const written = WRITTEN[style]

  it('writes a day in digits and in words, a stored time by its UTC day, and a month', () => {
    expect(WRITTEN_DAYS.map(dates.formatDigits)).toEqual(written.digits)
    expect(WRITTEN_DAYS.map(dates.formatDate)).toEqual(written.date)
    expect(dates.formatDate(WRITTEN_TIME)).toBe(written.ofTime)
    expect(dates.formatMonth('2025-08-01')).toBe(written.month)
  })

  it('reads a day it wrote back as the same stored day', () => {
    for (let at = Date.UTC(2023, 11, 25); at < Date.UTC(2025, 0, 5); at += 86_400_000) {
      const day = new Date(at).toISOString().slice(0, 10)
      expect(dates.parseDay(dates.formatDigits(day))).toBe(day)
    }
  })

  it('takes a day copied in its stored form', () => {
    expect(dates.parseDay('2025-08-31')).toBe('2025-08-31')
  })

  it('reads nothing from text that is not a day', () => {
    for (const typed of ['', '31', '31-08', '31-08-25', '31-31-2025', '2025-02-31', '00-00-2025', '31 Aug 2025', '31-08-2025 x', '31082025', '1-1-1-2025']) expect(dates.parseDay(typed)).toBeNull()
  })

  it('leaves text on file that is not a day as it is', () => {
    expect([dates.formatDate('soon'), dates.formatDigits('2025-02-31'), dates.formatDigits(''), dates.formatTime('soon')]).toEqual(['soon', '2025-02-31', '', 'soon'])
  })
})

describe('a typed day', () => {
  it('is read in the site’s order, with any of three separators and one or two digits', () => {
    const { parseDay } = datesIn('day_first')
    for (const typed of ['31-08-2025', '31/8/2025', '31.08.2025', ' 31-8-2025 ']) expect(parseDay(typed)).toBe('2025-08-31')
    expect(parseDay('1-2-2025')).toBe('2025-02-01')
    expect(datesIn('month_first').parseDay('1-2-2025')).toBe('2025-01-02')
    expect(datesIn('year_first').parseDay('2025/1/2')).toBe('2025-01-02')
  })

  it('must exist on the calendar', () => {
    expect(datesIn('day_first').parseDay('31-02-2025')).toBeNull()
    expect(datesIn('day_first').parseDay('29-02-2025')).toBeNull()
    expect(datesIn('day_first').parseDay('29-02-2028')).toBe('2028-02-29')
    expect(datesIn('month_first').parseDay('02/31/2025')).toBeNull()
    expect(datesIn('month_first').parseDay('31/08/2025')).toBeNull()
  })
})

describe('month first', () => {
  it('writes dates and times as Intl does for American English', () => {
    const { formatDate, formatTime } = datesIn('month_first')
    const day = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
    const time = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' })
    for (let month = 0; month < 12; month++) {
      const at = new Date(Date.UTC(2026, month, 3 + month * 2, month * 2, 5))
      expect(formatDate(at.toISOString())).toBe(day.format(at))
      expect(formatTime(at.toISOString())).toBe(time.format(at))
    }
  })

})

describe('the default style', () => {
  it('stands in for a style on file that the code does not know, which does not stop the time zone being changed', () => {
    for (const stored of ['week_first', '', undefined, null]) expect(dateStyleOf(stored)).toBe(DEFAULT_DATE_STYLE)
    expect(siteSchema.safeParse({ id: 'site', time_zone: 'UTC', date_style: 'week_first' }).data?.date_style).toBe(DEFAULT_DATE_STYLE)
    expect(siteSchema.safeParse({ id: 'site', time_zone: 'UTC' }).success).toBe(true)
  })
})
