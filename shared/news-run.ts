// A news search run as it is recorded, the steps it records as it goes, and
// what an editor gives to start a search of past coverage.

import { z } from 'zod'

export type NewsReport = {
  // Set when the run stopped early (the search failed or the queue was full), or stopped reading articles because a model call failed.
  error?: string
  // `failed` counts articles read but not queued because writing the proposal failed. The next run reads them again.
  questions: { question: string; hits: number; read: number; queued: number; failed: number }[]
  // Hits that name someone and were neither read nor recorded, because the run
  // reached MAX_READS_PER_RUN or a model call failed.
  deferred: number
}

export type RunStarter = 'cron' | 'editor'
export type RunOutcome = 'running' | 'skipped' | 'searched' | 'stopped' | 'failed'

// A row of `news_runs`. `detail` is the report's JSON once searched or stopped, and the reason or error otherwise.
// `past` is set for a search of past coverage, from the run's plan.
export type NewsRun = { id: string; started_at: string; started_by: RunStarter; outcome: RunOutcome; finished_at: string | null; detail: string | null; past: PastSearch | null }

// `lead`: the article could not be read, so the search excerpt was queued instead.
export type ReadOutcome = 'queued' | 'lead' | 'nothing' | 'failed'

export type NewsStep =
  | { kind: 'plan'; questions: string[]; queriesPerQuestion: number; maxReads: number; past?: PastSearch }
  | { kind: 'searched'; question: string; query: string; hits: number; named: number }
  | { kind: 'reading'; question: string; url: string; title: string | null }
  | { kind: 'read'; question: string; url: string; title: string | null; outcome: ReadOutcome; queued: number; detail: string | null }
  // The run carries on searching. The articles it finds from here on are left for the next run: none is read and none is queued.
  | { kind: 'stopped_reading'; reason: string }
  | { kind: 'stopped'; reason: string }

// How often the scheduled search runs. `asked` is only when an editor starts one.
export const FREQUENCIES = ['hourly', 'six_hourly', 'twice_daily', 'daily', 'asked'] as const
export type Frequency = (typeof FREQUENCIES)[number]
export const DEFAULT_FREQUENCY: Frequency = 'daily'
// The frequency on file, or the default for one this code does not know.
export const frequencyOf = (stored: unknown): Frequency => FREQUENCIES.find((frequency) => frequency === stored) ?? DEFAULT_FREQUENCY

const HOUR_MS = 60 * 60 * 1000
const HOURS_BETWEEN: Record<Exclude<Frequency, 'asked'>, number> = { hourly: 1, six_hourly: 6, twice_daily: 12, daily: 24 }
// The hour, in UTC, a daily search is due. The other frequencies count from it.
const DAILY_HOUR = 14

// The hours of the day, in UTC, a search is due.
export const searchHours = (frequency: Frequency): number[] =>
  frequency === 'asked' ? [] : Array.from({ length: 24 }, (_, hour) => hour).filter((hour) => (hour - DAILY_HOUR) % HOURS_BETWEEN[frequency] === 0)

// Whether a scheduled search is due: one of its hours has begun since the last
// scheduled run, whatever came of that run. An hour the schedule missed is made
// up at the next firing, once however many were missed.
export function searchIsDue(frequency: Frequency, lastRunAt: string | null, now: Date): boolean {
  if (frequency === 'asked') return false
  if (lastRunAt === null) return true
  const hour = Math.floor(now.getTime() / HOUR_MS)
  const latestDue = hour - ((hour - DAILY_HOUR) % HOURS_BETWEEN[frequency])
  return Date.parse(lastRunAt) < latestDue * HOUR_MS
}

// How far from a quote its speaker's name may be, in characters of the article's text, when editors ask for it to be near.
export const NAME_NEAR_CHARS = 300

// What editors choose about the news reader.
const readerSettingsSchema = z.strictObject({
  frequency: z.enum(FREQUENCIES),
  // Keep a quote only if the person it is given to is named within NAME_NEAR_CHARS of it.
  name_near_quote: z.boolean(),
})
export type ReaderSettings = z.infer<typeof readerSettingsSchema>
export const readerSettingsChangeSchema = readerSettingsSchema.partial().refine((change) => Object.keys(change).length > 0, 'Give at least one setting to change.')

// How the news reader is set up, for the page editors read and change it on.
export type NewsReader = {
  gateway: string
  model: string
  search_provider: string
  // A cron expression, in UTC: when the Worker looks at whether a search is due.
  schedule: string
  max_reads: number
  searches_per_question: number
  settings: ReaderSettings
  // Whether any search, of the news or of past coverage, has ever finished. A run with no question to search for does not count.
  has_searched: boolean
  // The questions the scheduled search covers today.
  questions: { slug: string; short_title: string; body_name: string }[]
  // `paused` is whether a scheduled search would be skipped if it were due now. With proposals waiting,
  // a review keeps it going for `review_lasts_hours`, which can end before the next run.
  // `waiting` and `reviewed_at` count only proposals from a news search, scheduled or started by an editor.
  queue: { paused: boolean; waiting: number; reviewed_at: string | null; review_lasts_hours: number }
}

const PROVIDER_NAME: Record<string, string> = { exa: 'Exa' }
export const providerName = (id: string) => PROVIDER_NAME[id] ?? id

export const RUN_ID = /^[0-9a-f-]{36}$/

// One run searches each month of the range once, so this is also the most searches a run of past coverage makes.
export const MAX_PAST_MONTHS = 12

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const monthNumber = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1

// How many months a range of days touches. Nothing unless both are dates:
// the schema's checks run even on a day that did not parse.
export const monthSpan = (from: string, to: string) => (ISO_DAY.test(from) && ISO_DAY.test(to) ? Math.max(0, monthNumber(to) - monthNumber(from) + 1) : 0)

// A site as an editor may give it: a host name, or the address of any page on it.
function siteHost(text: string): string | null {
  try {
    const host = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`).hostname.toLowerCase().replace(/^www\./, '')
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null
  } catch {
    return null
  }
}

export const isOnSite = (url: string, site: string) => {
  const host = siteHost(url)
  return host !== null && (host === site || host.endsWith(`.${site}`))
}

// A search of past coverage for one question, as an editor asks for it. The
// search provider cannot filter by date, so each month of the range is searched
// for by name. With a `site`, only results on it are read.
export const pastSearchSchema = z
  .object({
    question_id: z.string().min(1),
    terms: z.string().trim().min(3, 'Give at least three characters to search for.').max(300, 'The search words are longer than 300 characters.'),
    from: z.iso.date('Give the first day as a date.'),
    to: z.iso.date('Give the last day as a date.'),
    site: z
      .string()
      .nullish()
      .transform((given, ctx) => {
        const text = given?.trim()
        if (!text) return null
        const host = siteHost(text)
        if (!host) ctx.addIssue({ code: 'custom', message: 'Give the site as a host name, such as example.com, or the address of a page on it.' })
        return host
      }),
  })
  .refine((search) => !ISO_DAY.test(search.from) || !ISO_DAY.test(search.to) || search.from <= search.to, { path: ['to'], message: 'The last day is before the first.' })
  .refine((search) => monthSpan(search.from, search.to) <= MAX_PAST_MONTHS, {
    path: ['to'],
    message: `One run covers at most ${MAX_PAST_MONTHS} months. Search a longer stretch as several runs.`,
  })
export type PastSearch = z.infer<typeof pastSearchSchema>

// The months a search of past coverage searches, each as its first day, earliest first.
// A month that has not begun is not searched.
export function pastMonths(search: Pick<PastSearch, 'from' | 'to'>, today: string): string[] {
  const first = monthNumber(search.from)
  const span = Math.min(monthSpan(search.from, search.to < today ? search.to : today), MAX_PAST_MONTHS)
  return Array.from({ length: span }, (_, i) => `${String(Math.floor((first + i) / 12)).padStart(4, '0')}-${String(((first + i) % 12) + 1).padStart(2, '0')}-01`)
}
