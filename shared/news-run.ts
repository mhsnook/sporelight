// A news search run as it is recorded, and the steps it records as it goes.
// The Worker writes both; the editor's pages read them.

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

export const RUN_ID = /^[0-9a-f-]{36}$/

// One run searches each month of the range once, so this is also the most searches a run of past coverage makes.
export const MAX_PAST_MONTHS = 12

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

// The months from one day to another, each as its first day, earliest first.
// Nothing unless both are dates: the schema's checks run even on a day that did not parse.
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = []
  if (!ISO_DAY.test(from) || !ISO_DAY.test(to)) return months
  let year = Number(from.slice(0, 4))
  let month = Number(from.slice(5, 7))
  for (;;) {
    const firstDay = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`
    if (!(firstDay <= to)) return months
    months.push(firstDay)
    if (month === 12) year++
    month = (month % 12) + 1
  }
}

// A site as an editor may give it: a host name, or the address of any page on it.
function hostOf(text: string): string | null {
  try {
    const host = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`).hostname.toLowerCase().replace(/^www\./, '')
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null
  } catch {
    return null
  }
}

export const isOnSite = (url: string, site: string) => {
  const host = hostOf(url)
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
      .trim()
      .nullish()
      .transform((text) => text || null),
  })
  .refine((search) => search.site === null || hostOf(search.site) !== null, { path: ['site'], message: 'Give the site as a host name, such as example.com, or the address of a page on it.' })
  .refine((search) => !ISO_DAY.test(search.from) || !ISO_DAY.test(search.to) || search.from <= search.to, { path: ['to'], message: 'The last day is before the first.' })
  .refine((search) => monthsBetween(search.from, search.to).length <= MAX_PAST_MONTHS, {
    path: ['to'],
    message: `One run covers at most ${MAX_PAST_MONTHS} months. Search a longer stretch as several runs.`,
  })
  .transform((search) => ({ ...search, site: search.site && hostOf(search.site) }))
export type PastSearch = z.infer<typeof pastSearchSchema>
