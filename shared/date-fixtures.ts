import type { DateStyle } from './schema.ts'

// What each style writes, checked in Node and in workerd so the Worker and the pages agree.
export const WRITTEN: Record<DateStyle, { digits: [string, string]; date: [string, string]; ofTime: string; month: string }> = {
  day_first: { digits: ['31-08-2025', '03-01-2027'], date: ['31 Aug 2025', '3 Jan 2027'], ofTime: '9 Dec 2026', month: 'August 2025' },
  month_first: { digits: ['08/31/2025', '01/03/2027'], date: ['Aug 31, 2025', 'Jan 3, 2027'], ofTime: 'Dec 9, 2026', month: 'August 2025' },
  year_first: { digits: ['2025-08-31', '2027-01-03'], date: ['2025 Aug 31', '2027 Jan 3'], ofTime: '2026 Dec 9', month: '2025 August' },
}
export const WRITTEN_DAYS = ['2025-08-31', '2027-01-03']
export const WRITTEN_TIME = '2026-12-09T23:30:00.000Z'
