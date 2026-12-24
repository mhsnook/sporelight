import { describe, expect, it } from 'vitest'
import { WRITTEN, WRITTEN_DAYS, WRITTEN_TIME } from '../../shared/date-fixtures.ts'
import { datesIn } from '../../shared/dates.ts'
import { DATE_STYLES } from '../../shared/schema.ts'

describe('dates in the Worker', () => {
  it.each(DATE_STYLES)('are written %s as the unit tests find them written in Node', (style) => {
    const { formatDigits, formatDate, formatMonth } = datesIn(style)
    expect({ digits: WRITTEN_DAYS.map(formatDigits), date: WRITTEN_DAYS.map(formatDate), ofTime: formatDate(WRITTEN_TIME), month: formatMonth('2025-08-01') }).toEqual(WRITTEN[style])
  })
})
