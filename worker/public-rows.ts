import { definePartyCollection, type SequencedBatch, type WriteBatch } from 'party-db'
import { D1Adapter, type D1AdapterOptions, type PartyCollection } from 'party-db/server'
import { z } from 'zod'
import { peopleCollection, personSchema } from '../shared/schema.ts'

// The people table as it is stored. When someone first signed in is not public,
// so personSchema leaves it out, but the table needs it on every new row.
const storedPeople = definePartyCollection({ ...peopleCollection, schema: personSchema.extend({ created_at: z.string() }) })
const NOT_SENT: Record<string, string> = { people: 'created_at' }

function withoutPrivateColumns(batch: SequencedBatch): SequencedBatch {
  const column = NOT_SENT[batch.channel]
  if (!column) return batch
  return {
    ...batch,
    ops: batch.ops.map((op) => {
      const { [column]: _notSent, ...value } = op.value
      return { ...op, value }
    }),
  }
}

// party-db reads a table with SELECT *, so a column its schema leaves out is
// still sent on connecting and after each write. All a browser receives comes
// from these three, and the change log also holds rows from before this rule.
export class PublicRows extends D1Adapter {
  constructor(db: D1Database, collections: PartyCollection<any>[], options?: D1AdapterOptions) {
    super(db, collections.map((c) => (c.name === storedPeople.name ? storedPeople : c)), options)
  }

  async write(batches: WriteBatch[]) {
    return (await super.write(batches)).map(withoutPrivateColumns)
  }

  async snapshot(...args: Parameters<D1Adapter['snapshot']>) {
    return (await super.snapshot(...args)).map(withoutPrivateColumns)
  }

  async replaySince(...args: Parameters<D1Adapter['replaySince']>) {
    return (await super.replaySince(...args))?.map(withoutPrivateColumns) ?? null
  }
}
