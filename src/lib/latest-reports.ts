import type { Decider } from '../../shared/schema.ts'
import type { RecordEntry, SeatRow } from './build-tracker.ts'

// `others` counts the other people here whose latest act comes from the same source.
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
  const bySource = new Map<string, { entry: RecordEntry; decider: Decider; people: Set<string> }>()
  for (const { entry, decider } of newest) {
    const key = entry.reports[0]?.source.id ?? entry.act.id
    const first = bySource.get(key)
    if (first) first.people.add(decider.id)
    else bySource.set(key, { entry, decider, people: new Set([decider.id]) })
  }
  return [...bySource.values()].slice(0, limit).map(({ people, ...first }) => ({ ...first, others: people.size - 1 }))
}
