import type { Decider } from '../../shared/schema.ts'
import type { RecordEntry, SeatRow } from './build-tracker.ts'

// `others` counts the other people here with an act in any source of this one.
export type LatestReport = { entry: RecordEntry; decider: Decider; others: number }

// The newest acts on a question by the people with a claim on these seats, one per source, so a roll call
// or a letter many people signed takes one place. An act with no date yet comes after every dated one.
export function latestReports(rows: SeatRow[], limit: number): LatestReport[] {
  const seen = new Set<string>()
  const newest = rows
    .flatMap((r) => [...(r.incumbent ? [r.incumbent] : []), ...r.alternates, ...r.upcoming])
    .flatMap(({ decider, record }) => record.map((entry) => ({ entry, decider })))
    // Someone can have a claim on one seat now and another later.
    .filter(({ entry }) => !seen.has(entry.act.id) && seen.add(entry.act.id))
    .sort((a, b) => (b.entry.act.occurred_on ?? '').localeCompare(a.entry.act.occurred_on ?? '') || b.entry.act.created_at.localeCompare(a.entry.act.created_at) || a.decider.sort_name.localeCompare(b.decider.sort_name))
  const sharesSource = (a: RecordEntry, b: RecordEntry) => a.reports.some((r) => b.reports.some((other) => other.source.id === r.source.id))
  const shown: typeof newest = []
  for (const next of newest) {
    if (shown.length === limit) break
    if (!shown.some((s) => sharesSource(s.entry, next.entry))) shown.push(next)
  }
  return shown.map((first) => ({ ...first, others: new Set(newest.filter((n) => n.decider.id !== first.decider.id && sharesSource(n.entry, first.entry)).map((n) => n.decider.id)).size }))
}
