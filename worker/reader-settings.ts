import { frequencyOf, type ReaderSettings } from '../shared/news-run.ts'

export async function readerSettings(db: D1Database): Promise<ReaderSettings> {
  const row = await db.prepare(`SELECT frequency, name_near_quote FROM reader_settings WHERE id = 'reader'`).first<{ frequency: string; name_near_quote: number }>()
  return { frequency: frequencyOf(row?.frequency), name_near_quote: row?.name_near_quote === 1 }
}

// Changes only the settings given, so two editors changing different ones do not undo each other.
export async function saveReaderSettings(db: D1Database, { frequency, name_near_quote }: Partial<ReaderSettings>) {
  const saved = db
    .prepare(`UPDATE reader_settings SET frequency = COALESCE(?, frequency), name_near_quote = COALESCE(?, name_near_quote) WHERE id = 'reader'`)
    .bind(frequency ?? null, name_near_quote === undefined ? null : Number(name_near_quote))
  // A reader trial's answer is reused for a day, and one given under the other rule would no longer say what the reader keeps.
  // Without its row, a trial still running stores nothing when it ends.
  const forgetTrials = db.prepare(`DELETE FROM tool_runs WHERE tool = 'read_article'`)
  await db.batch(name_near_quote === undefined ? [saved] : [saved, forgetTrials])
}
