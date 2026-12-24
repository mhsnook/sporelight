import { describe, expect, it } from 'vitest'
import { dayIn, isCalendarDay, isTimeZone, latestDayAnywhere, siteSchema } from './schema.ts'

describe('dayIn', () => {
  it('gives the day on the zone’s calendar, which can be the day before or after UTC’s', () => {
    const evening = new Date('2026-11-04T02:30:00.000Z')
    expect(dayIn('UTC', evening)).toBe('2026-11-04')
    expect(dayIn('America/New_York', evening)).toBe('2026-11-03')
    expect(dayIn('America/Los_Angeles', evening)).toBe('2026-11-03')
    expect(dayIn('Pacific/Kiritimati', new Date('2026-11-04T11:00:00.000Z'))).toBe('2026-11-05')
  })

  it('turns the day over at local midnight on both sides of a clock change', () => {
    // New York is UTC-4 until 1 November 2026 and UTC-5 after.
    expect(dayIn('America/New_York', new Date('2026-10-31T03:59:59.000Z'))).toBe('2026-10-30')
    expect(dayIn('America/New_York', new Date('2026-10-31T04:00:00.000Z'))).toBe('2026-10-31')
    expect(dayIn('America/New_York', new Date('2026-11-02T04:59:59.000Z'))).toBe('2026-11-01')
    expect(dayIn('America/New_York', new Date('2026-11-02T05:00:00.000Z'))).toBe('2026-11-02')
  })

  it('pads the month and the day, and crosses a year', () => {
    expect(dayIn('Asia/Tokyo', new Date('2026-12-31T15:00:00.000Z'))).toBe('2027-01-01')
    expect(dayIn('America/Chicago', new Date('2027-01-01T05:59:00.000Z'))).toBe('2026-12-31')
  })

  it('reads a zone it does not know as UTC', () => {
    const at = new Date('2026-11-04T02:30:00.000Z')
    expect(dayIn('Mars/Olympus_Mons', at)).toBe('2026-11-04')
    expect(dayIn('', at)).toBe('2026-11-04')
  })
})

describe('a site’s time zone', () => {
  it('is an IANA name', () => {
    expect(isTimeZone('America/New_York')).toBe(true)
    expect(isTimeZone('UTC')).toBe(true)
    expect(isTimeZone('Eastern')).toBe(false)
    expect(isTimeZone('')).toBe(false)
    expect(siteSchema.safeParse({ id: 'site', time_zone: 'New York' }).success).toBe(false)
    expect(siteSchema.safeParse({ id: 'another', time_zone: 'UTC' }).success).toBe(false)
  })
})

describe('latestDayAnywhere', () => {
  it('is the day at UTC+14, which is UTC’s day or the one after', () => {
    expect(latestDayAnywhere(new Date('2026-03-03T09:59:00.000Z'))).toBe('2026-03-03')
    expect(latestDayAnywhere(new Date('2026-03-03T10:00:00.000Z'))).toBe('2026-03-04')
    expect(latestDayAnywhere(new Date('2026-03-04T01:00:00.000Z'))).toBe('2026-03-04')
  })
})

describe('isCalendarDay', () => {
  it('takes a day that exists, leap days included, and nothing else', () => {
    for (const day of ['2027-01-03', '2028-02-29']) expect(isCalendarDay(day)).toBe(true)
    for (const day of ['2026-13-45', '2026-02-31', '2027-02-29', '2026-1-3', '2026-01-03T00:00:00Z', '']) expect(isCalendarDay(day)).toBe(false)
  })
})
