import { describe, expect, it } from 'vitest'
import type { NewsRun, NewsStep, ReadOutcome } from '../../shared/news-run.ts'
import { dailyMost, pastLine, queueReason, runStatus, runSummary, scheduleText, traceOf, traceTotals } from './news-trace.ts'
import { datesIn } from '../../shared/dates.ts'

const { formatDate, formatTime } = datesIn('month_first')

const reading = (url: string): NewsStep => ({ kind: 'reading', question: 'Ferry', url, title: url })
const read = (url: string, outcome: ReadOutcome, queued = 0, detail: string | null = null): NewsStep => ({ kind: 'read', question: 'Ferry', url, title: url, outcome, queued, detail })

const NOW = new Date('2026-11-20T12:00:00Z')
const run = (over: Partial<NewsRun>): NewsRun => ({ id: 'r', started_at: '2026-11-20T11:55:00Z', started_by: 'editor', outcome: 'running', finished_at: null, detail: null, past: null, ...over })

describe('traceOf', () => {
  it('counts searches against the plan, and articles as they are read', () => {
    const trace = traceOf([
      { kind: 'plan', questions: ['Ferry', 'Berth'], queriesPerQuestion: 4, maxReads: 15 },
      { kind: 'searched', question: 'Ferry', query: 'ferry news', hits: 10, named: 2 },
      reading('a'),
      read('a', 'queued', 2),
      reading('b'),
      read('b', 'failed', 0, 'The room was asleep.'),
      reading('c'),
    ])
    expect(trace).toMatchObject({ searchesTotal: 8, maxReads: 15 })
    expect(traceTotals(trace)).toEqual({ searchesDone: 1, reads: 3, queued: 2, failed: 1 })
  })

  it('turns the open row for an article into its outcome, in place', () => {
    const trace = traceOf([reading('a'), read('a', 'nothing'), reading('b'), read('b', 'lead', 1, 'The site answered 403.')])
    expect(trace.rows.map((r) => (r.kind === 'article' ? [r.url, r.state, r.detail] : r.kind))).toEqual([
      ['a', 'nothing', null],
      ['b', 'lead', 'The site answered 403.'],
    ])
  })

  it('keeps a stop among the steps, in order', () => {
    const trace = traceOf([
      reading('a'),
      { kind: 'stopped_reading', reason: 'The model call failed.' },
      read('a', 'lead', 1),
      { kind: 'searched', question: 'Ferry', query: 'q', hits: 1, named: 0 },
      { kind: 'stopped', reason: 'The review queue is full.' },
    ])
    expect(trace.rows.map((r) => (r.kind === 'article' ? r.state : r.kind))).toEqual(['lead', 'stopped_reading', 'search', 'stopped'])
  })
})

describe('runStatus', () => {
  it('is not finished while the run is starting or running', () => {
    expect(runStatus(null, NOW).finished).toBe(false)
    expect(runStatus(run({}), NOW)).toMatchObject({ finished: false, heading: 'Searching the news' })
  })

  it('gives up on a run still marked running an hour after it started', () => {
    expect(runStatus(run({ started_at: '2026-11-20T10:30:00Z' }), NOW)).toMatchObject({ finished: true, heading: 'The news search did not finish' })
  })

  it('reads the report of a finished run, and says when it stopped early', () => {
    const report = { questions: [{ question: 'Ferry', hits: 3, read: 1, queued: 1, failed: 0 }], deferred: 0 }
    expect(runStatus(run({ outcome: 'searched', detail: JSON.stringify(report) }), NOW)).toEqual({ finished: true, heading: 'The news search finished', report, note: null })
    const stopped = { ...report, error: 'Web search failed (502)' }
    expect(runStatus(run({ outcome: 'stopped', detail: JSON.stringify(stopped) }), NOW)).toMatchObject({ heading: 'The news search stopped early', note: 'Web search failed (502)' })
  })

  it('gives the reason for a skipped run and the error of a failed one', () => {
    expect(runStatus(run({ outcome: 'skipped', detail: '3 automated proposals are waiting.' }), NOW)).toMatchObject({ finished: true, note: '3 automated proposals are waiting.' })
    expect(runStatus(run({ outcome: 'failed', detail: 'Error: D1 is down' }), NOW)).toMatchObject({ finished: true, heading: 'The news search did not finish', note: 'Error: D1 is down' })
  })
})

describe('runSummary', () => {
  const report = (over: Record<string, unknown> = {}) => JSON.stringify({ questions: [{ question: 'Ferry', hits: 9, read: 3, queued: 2, failed: 0 }, { question: 'Berth', hits: 4, read: 1, queued: 0, failed: 1 }], deferred: 0, ...over })

  it('adds up what a finished run read and queued across its questions, and what it could not queue', () => {
    expect(runSummary(run({ outcome: 'searched', detail: report() }), NOW)).toBe('4 read · 2 queued · 1 not queued')
  })

  it('says how many results were left unread, and that the run stopped early', () => {
    expect(runSummary(run({ outcome: 'stopped', detail: report({ deferred: 5, error: 'Web search failed (502)' }) }), NOW)).toBe('4 read · 2 queued · 1 not queued · 5 left to read · stopped early')
  })

  it('says a run is running, or was skipped, when it has no report', () => {
    expect(runSummary(run({}), NOW)).toBe('running')
    expect(runSummary(run({ outcome: 'skipped', detail: '2 automated proposals are waiting.' }), NOW)).toBe('was skipped')
  })
})

describe('pastLine', () => {
  const past = { question_id: 'q', terms: 'Tank Conservation Amendment Bill', from: '2025-08-01', to: '2026-02-18', site: null }

  it('gives the words and the range, and the site when there is one', () => {
    expect(pastLine(past, formatDate)).toBe('Tank Conservation Amendment Bill, Aug 1, 2025 to Feb 18, 2026')
    expect(pastLine({ ...past, site: 'news.example' }, formatDate)).toMatch(/, on news\.example$/)
  })
})

describe('scheduleText', () => {
  it('gives the times searches are due, at the minute the cron fires', () => {
    expect(scheduleText('daily', '5 * * * *')).toBe('Searches at 14:05 UTC.')
    expect(scheduleText('twice_daily', '17 * * * *')).toBe('Searches at 02:17 and 14:17 UTC.')
    expect(scheduleText('six_hourly', '17 * * * *')).toBe('Searches at 02:17, 08:17, 14:17 and 20:17 UTC.')
    expect(scheduleText('hourly', '17 * * * *')).toBe('Searches at 17 minutes past every hour.')
    expect(scheduleText('asked', '17 * * * *')).toMatch(/^No search runs/)
  })
})

describe('dailyMost', () => {
  const question = (slug: string) => ({ slug, short_title: slug, body_name: 'Council' })
  const reader = { questions: [question('a'), question('b')], searches_per_question: 4, max_reads: 15 }

  it('multiplies what one run may do by the runs in a day', () => {
    expect(dailyMost('daily', reader)).toEqual({ searches: 8, modelCalls: 15 })
    expect(dailyMost('hourly', reader)).toEqual({ searches: 192, modelCalls: 360 })
  })

  it('is nothing when no search is scheduled, or no question is in the news', () => {
    const none = { searches: 0, modelCalls: 0 }
    expect(dailyMost('asked', reader)).toEqual(none)
    expect(dailyMost('hourly', { ...reader, questions: [] })).toEqual(none)
  })
})

describe('queueReason', () => {
  it('says how many proposals are waiting and when the last review was, or how long it lasts', () => {
    expect(queueReason({ paused: false, waiting: 0, reviewed_at: '2026-11-01T09:00:00Z', review_lasts_hours: 24 }, formatTime)).toBe('No automated proposal is waiting for review.')
    expect(queueReason({ paused: true, waiting: 1, reviewed_at: null, review_lasts_hours: 24 }, formatTime)).toBe('1 automated proposal is waiting for review, and none has been reviewed yet.')
    expect(queueReason({ paused: true, waiting: 3, reviewed_at: '2026-11-01T09:00:00Z', review_lasts_hours: 24 }, formatTime)).toMatch(/^3 automated proposals are waiting for review, and none has been reviewed since .*2026/)
    expect(queueReason({ paused: false, waiting: 3, reviewed_at: '2026-11-20T09:00:00Z', review_lasts_hours: 24 }, formatTime)).toMatch(/^3 automated proposals are waiting for review\. The search pauses on Nov 21, 2026.*, 24 hours after the last review, unless an editor/)
  })
})
