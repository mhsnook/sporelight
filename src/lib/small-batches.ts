import type { WriteBatch } from 'party-db'

// The room logs each batch in one statement, which binds up to three values a
// row, and D1 allows 100. All the batches of one message commit together.
export const OPS_PER_BATCH = 10

export const inSmallBatches = (batches: readonly WriteBatch[]): WriteBatch[] =>
  batches.flatMap(({ channel, ops }) => Array.from({ length: Math.ceil(ops.length / OPS_PER_BATCH) }, (_, i) => ({ channel, ops: ops.slice(i * OPS_PER_BATCH, (i + 1) * OPS_PER_BATCH) })))
