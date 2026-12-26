import type { WriteBatch, WriteEvent } from 'party-db'
import type { D1AdapterOptions, PartyCollection, WriteIdentity } from 'party-db/server'
import { UNKNOWN_PAIR, evidenceRefusal } from '../src/lib/evidence.ts'
import { PublicRows } from './public-rows.ts'
import { currentTracker, type RecordTracker } from './record.ts'

type Row = Record<string, unknown>

// The column that names who made a row, where only editors may write the table, and which writes set it.
const SIGNED: Record<string, { column: string; signs: (row: Row) => boolean }> = {
  decisions: { column: 'decided_by', signs: () => true },
  same_acts: { column: 'marked_by', signs: () => true },
  proposals: { column: 'reviewed_by', signs: (row) => row.status === 'reviewed' },
}

// A review keeps the time it was first stored, and its act and question. One written at the same time as a
// report on its act names who sent the report in (`senderOf`), so changing either could claim someone else's.
function signedReview(op: WriteEvent): WriteEvent {
  if (op.type === 'delete') return op
  const { created_at: _sent, ...row } = op.value
  if (op.type === 'insert') return { ...op, value: { ...row, created_at: new Date().toISOString() } }
  const { act_id: _act, question_id: _question, ...answers } = row
  return { ...op, value: answers }
}

// New reviews one person may store in an hour.
export const MAX_REVIEWS_AN_HOUR = 200
const HOUR_MS = 60 * 60 * 1000

class RefusedReview extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const refusalOf = (tracker: RecordTracker, { act_id, question_id }: Row) =>
  evidenceRefusal(tracker, { question_id: String(question_id), decider_id: tracker.actById.get(String(act_id))?.decider_id ?? '' })

// Sets who wrote a row, and when a decision, a same-act mark or a review was made, from the session and the
// Worker's clock, whatever the browser sent. party-db's 'owner' rule stamps an
// author only on a table any signed-in person may write; for a role it takes
// the author the browser names. It calls the adapter after it has checked the
// access rules and one write at a time, so the time of the latest decision
// read here is still the latest when the new one is stored.
//
// A write with no session comes from the Worker itself and is kept as it is.
export class SignedWrites extends PublicRows {
  constructor(
    private db: D1Database,
    collections: PartyCollection<any>[],
    options?: D1AdapterOptions,
  ) {
    super(db, collections, options)
  }

  async write(batches: WriteBatch[], identity?: WriteIdentity) {
    const writer = identity?.claims?.sub
    if (typeof writer !== 'string') return super.write(batches)
    await this.checkReviews(batches, writer)
    return super.write(await this.signed(batches, writer))
  }

  // How the room answers a write refused here. The database's own refusals are left to party-db.
  classifyError(e: unknown) {
    return e instanceof RefusedReview ? { error: e.message, channel: 'reviews', status: e.status } : null
  }

  // A review counts as soon as it is stored, so a new one is held to what a report is held to: the question takes
  // evidence and is put to the person. A review on file can still be changed or removed.
  private async checkReviews(batches: WriteBatch[], writer: string) {
    const added = batches.filter((b) => b.channel === 'reviews').flatMap((b) => b.ops.flatMap((op) => (op.type === 'insert' ? [op.value] : [])))
    if (added.length === 0) return
    const lately = await this.db
      .prepare(`SELECT COUNT(*) AS n FROM reviews WHERE reviewer_id = ? AND created_at > ?`)
      .bind(writer, new Date(Date.now() - HOUR_MS).toISOString())
      .first<{ n: number }>()
    if ((lately?.n ?? 0) + added.length > MAX_REVIEWS_AN_HOUR) throw new RefusedReview(429, `One person can add ${MAX_REVIEWS_AN_HOUR} reviews in an hour. Try again later.`)
    const refusalIn = (tracker: RecordTracker) => added.map((row) => refusalOf(tracker, row)).find((why) => why !== null)
    let refusal = refusalIn(await currentTracker(this.db))
    // The kept record misses rows written past party-db's log, such as a seed.
    if (refusal === UNKNOWN_PAIR) refusal = refusalIn(await currentTracker(this.db, true))
    if (refusal) throw new RefusedReview(400, refusal)
  }

  private async signed(batches: WriteBatch[], writer: string): Promise<WriteBatch[]> {
    const nextTime = await this.decisionTimes(batches)
    return batches.map((batch) => {
      if (batch.channel === 'reviews') return { ...batch, ops: batch.ops.map(signedReview) }
      const signed = SIGNED[batch.channel]
      if (!signed) return batch
      const sign = (op: WriteEvent): WriteEvent => {
        if (op.type === 'delete') return op
        // A name the browser sent is dropped, also from a write that sets none, so it cannot replace or clear the one on file.
        const { [signed.column]: _named, ...row } = op.value
        if (signed.signs(row)) row[signed.column] = writer
        if (batch.channel === 'decisions') row.decided_at = nextTime(row)
        if (batch.channel === 'same_acts') row.marked_at = new Date().toISOString()
        return { ...op, value: row }
      }
      return { ...batch, ops: batch.ops.map(sign) }
    })
  }

  // Gives each new decision the time now, or one millisecond after the latest on its act and question if that is later.
  private async decisionTimes(batches: WriteBatch[]): Promise<(row: Row) => string> {
    const pairOf = (row: Row) => [String(row.act_id), String(row.question_id)]
    const made = batches.filter((b) => b.channel === 'decisions').flatMap((b) => b.ops.map((op) => pairOf(op.value)))
    const pairs = new Map(made.map((pair) => [JSON.stringify(pair), pair]))
    const latestOn = this.db.prepare(`SELECT MAX(decided_at) AS at FROM decisions WHERE act_id = ? AND question_id = ?`)
    const found = pairs.size ? await this.db.batch<{ at: string | null }>([...pairs.values()].map((pair) => latestOn.bind(...pair))) : []
    const latest = new Map([...pairs.keys()].map((key, i) => [key, Date.parse(found[i].results[0].at ?? '')]))
    const now = Date.now()
    return (row) => {
      const key = JSON.stringify(pairOf(row))
      const before = latest.get(key)!
      const at = before >= now ? before + 1 : now
      latest.set(key, at)
      return new Date(at).toISOString()
    }
  }
}
