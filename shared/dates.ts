import { isCalendarDay, type DateStyle } from './schema.ts'

// Every date the pages and the Worker write for a reader, and every day an
// editor types, goes through here in the site's date style. Stored days stay
// YYYY-MM-DD.

type DateParts = { year: string; month: string; day: string }
type StyleRules = {
  label: string
  // What a day field shows while it is empty.
  placeholder: string
  // The order the parts of a typed day are read in.
  order: (keyof DateParts)[]
  numeric: (p: DateParts) => string
  worded: (p: DateParts) => string
  monthAndYear: (month: string, year: string) => string
}

const STYLES: Record<DateStyle, StyleRules> = {
  day_first: {
    label: 'Day first',
    placeholder: 'DD-MM-YYYY',
    order: ['day', 'month', 'year'],
    numeric: (p) => `${p.day}-${p.month}-${p.year}`,
    worded: (p) => `${p.day} ${p.month} ${p.year}`,
    monthAndYear: (month, year) => `${month} ${year}`,
  },
  month_first: {
    label: 'Month first',
    placeholder: 'MM/DD/YYYY',
    order: ['month', 'day', 'year'],
    numeric: (p) => `${p.month}/${p.day}/${p.year}`,
    worded: (p) => `${p.month} ${p.day}, ${p.year}`,
    monthAndYear: (month, year) => `${month} ${year}`,
  },
  year_first: {
    label: 'Year first',
    placeholder: 'YYYY-MM-DD',
    order: ['year', 'month', 'day'],
    numeric: (p) => `${p.year}-${p.month}-${p.day}`,
    worded: (p) => `${p.year} ${p.month} ${p.day}`,
    monthAndYear: (month, year) => `${year} ${month}`,
  },
}

export type Dates = Pick<StyleRules, 'label' | 'placeholder'> & {
  // A stored day in digits, as a day field shows it: 08/31/2025.
  formatDigits: (day: string) => string
  // A stored day, or the UTC day of a stored time: Aug 31, 2025.
  formatDate: (at: string) => string
  // A stored time in the reader's own time zone: Aug 31, 2025, 3:05 PM.
  formatTime: (at: string) => string
  // The month a day is in: August 2025.
  formatMonth: (day: string) => string
  // The stored form of a day typed in this style, or null if it is not a day that exists.
  parseDay: (typed: string) => string | null
}

// The month names are English whatever the browser's language, as the pages are,
// and only the names and the clock are taken from Intl: the order is the site's.
const wordedParts = { year: 'numeric', month: 'short', day: 'numeric' } as const
const utcDay = new Intl.DateTimeFormat('en', { ...wordedParts, timeZone: 'UTC' })
const localDay = new Intl.DateTimeFormat('en', wordedParts)
const clock = new Intl.DateTimeFormat('en', { timeStyle: 'short' })
const monthName = new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' })

function partsOf(format: Intl.DateTimeFormat, at: Date): DateParts {
  const parts = format.formatToParts(at)
  const part = (type: keyof DateParts) => parts.find((p) => p.type === type)!.value
  return { year: part('year'), month: part('month'), day: part('day') }
}

function digitsOf(day: string): DateParts {
  const [year, month, date] = day.split('-')
  return { year, month, day: date }
}

const TYPED_DAY = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})$/

function parseIn(order: (keyof DateParts)[], typed: string): string | null {
  const parts = TYPED_DAY.exec(typed.trim())?.slice(1)
  if (!parts) return null
  // Four digits at the start can only be a year, so a day copied as YYYY-MM-DD is taken in every style.
  const readAs = parts[0].length === 4 ? STYLES.year_first.order : order
  const { year, month, day } = Object.fromEntries(readAs.map((name, i) => [name, parts[i]])) as DateParts
  const stored = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  return isCalendarDay(stored) ? stored : null
}

function buildDates({ label, placeholder, order, numeric, worded, monthAndYear }: StyleRules): Dates {
  return {
    label,
    placeholder,
    // Nothing stops an odd value reaching the database, and one is shown as it is.
    formatDigits: (day) => (isCalendarDay(day) ? numeric(digitsOf(day)) : day),
    formatDate: (at) => (isCalendarDay(at.slice(0, 10)) ? worded(partsOf(utcDay, new Date(at.slice(0, 10)))) : at),
    formatTime: (at) => {
      const time = new Date(at)
      return Number.isNaN(time.getTime()) ? at : `${worded(partsOf(localDay, time))}, ${clock.format(time)}`
    },
    formatMonth: (day) => monthAndYear(monthName.format(new Date(day)), day.slice(0, 4)),
    parseDay: (typed) => parseIn(order, typed),
  }
}

const built: Record<DateStyle, Dates> = {
  day_first: buildDates(STYLES.day_first),
  month_first: buildDates(STYLES.month_first),
  year_first: buildDates(STYLES.year_first),
}

// Its functions stand alone, so they can be taken out by name.
export const datesIn = (style: DateStyle): Dates => built[style]
