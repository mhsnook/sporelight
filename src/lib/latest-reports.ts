import type { Decider } from '../../shared/schema.ts'
import type { RecordEntry, SeatRow } from './build-tracker.ts'

// `others` counts the other people here with an act in a source of this one.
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
  const shown: { entry: RecordEntry; decider: Decider; people: Set<string> }[] = []
  for (const { entry, decider } of newest) {
    const sourceIds = new Set(entry.reports.map((r) => r.source.id))
    const sameSource = shown.find((s) => s.entry.reports.some((r) => sourceIds.has(r.source.id)))
    if (sameSource) sameSource.people.add(decider.id)
    else shown.push({ entry, decider, people: new Set([decider.id]) })
  }
  return shown.slice(0, limit).map(({ people, ...first }) => ({ ...first, others: people.size - 1 }))
}
