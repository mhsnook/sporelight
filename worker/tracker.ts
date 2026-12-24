import { PartyDbServer, type PersistenceAdapter } from 'party-db/server'
import {
  NEWS_READER_ID,
  allCollections,
  sourceAddress,
  pairId,
  replacesPublishedOn,
  takesEvidenceOn,
  takesNoEvidence,
  usualWeight,
  type Act,
  type Comment,
  type CommentInput,
  type Decision,
  type FoundPublishedOn,
  type Person,
  type Proposal,
  type ProposalDraft,
  type ProposalContext,
  type ProposalItem,
  type ProposalMention,
  type ProposalNote,
  type Report,
  type Review,
  type Source,
} from '../shared/schema.ts'
import { roleOf } from '../shared/account-roles.ts'
import { auth, isBanned } from './auth.ts'
import { alreadyProposed, isAutomated, type Proposed } from './leads.ts'
import { currentTracker, type RecordTracker } from './record.ts'
import { SignedWrites } from './signed-writes.ts'
import { claimOf } from '../src/lib/claims.ts'
import { planReview, type EntryVerdict } from '../src/lib/review-plan.ts'

const MAX_PENDING = 500
const MAX_NOTE_CHARS = 4000

// `queued` counts the items that were new. Zero means something already proposed from this source stood in the way of every one.
// Sources `readdressSources` moves in one pass. Each move is a commit of its own, so this bounds the pass; the rest move in later passes.
export const MAX_READDRESSED = 200

// `published` says the sender's own decision was stored with it, so nothing waits. `undated` says the source still has no date as sure as the page's own.
export type SubmitResult = { ok: true; queued: number; published: boolean; proposal_id: string | null; source_id: string; undated: boolean } | { ok: false; status: number; error: string }

type KnownSource = Pick<Source, 'id' | 'published_on_from'> & { url: string }

// The write that gives a source on file a found date, if that date outranks the
// one it has, and moves it to `address` when that is not where it is stored.
function updateOf(known: KnownSource, published: FoundPublishedOn | null, address: string = known.url) {
  const value = {
    ...(published && replacesPublishedOn(published.from, known) ? { published_on: published.on, published_on_from: published.from } : {}),
    ...(address !== known.url ? { url: address } : {}),
  }
  return Object.keys(value).length ? [{ channel: 'sources', ops: [{ type: 'update' as const, value: { id: known.id, ...value } }] }] : []
}

const UNKNOWN = 'Unknown question or decider.'

// Why an item cannot be taken, or null.
function refusalOf(tracker: RecordTracker, item: Pick<ProposalItem, 'question_id' | 'decider_id'>): string | null {
  const question = tracker.questionById.get(item.question_id)
  const decider = tracker.deciderById.get(item.decider_id)
  if (!question || !decider) return UNKNOWN
  if (!takesEvidenceOn(question, tracker.rootOf(question))) return takesNoEvidence(question)
  if (!tracker.isPutTo(question, decider.id)) return `"${question.short_title}" is not put to ${decider.name}.`
  return null
}

export class Tracker extends PartyDbServer<Env> {
  collections = [...allCollections]

  // Everyone signed in has a uid here, and their role. A deactivated person has no session, and a deactivated agent's key is read as nobody.
  auth = async (req: Request) => {
    const session = await auth(this.env).api.getSession({ headers: req.headers, request: req, asResponse: false })
    return session && !isBanned(session.user) ? { claims: { sub: session.user.id, roles: [roleOf(session.user)] } } : null
  }

  // party-db replays its change log to a reconnecting client, and sends entries
  // for a table this room no longer serves to everyone, since no access rule is
  // left to filter them. A table dropped by a migration (submissions held
  // editor-only notes) would be replayed to anonymous readers, so its entries
  // are cleared before the room takes any connection.
  async onStart() {
    await super.onStart()
    const served = this.collections.map((c) => c.name)
    await this.env.DB.prepare(`DELETE FROM _oplog WHERE channel NOT IN (${served.map(() => '?').join(', ')})`)
      .bind(...served)
      .run()
  }

  protected createAdapter(): PersistenceAdapter {
    return new SignedWrites(this.env.DB, this.collections, { oplogRetention: this.oplogRetention })
  }

  private intake: Promise<unknown> = Promise.resolve()

  // Runs `write` after every earlier one has finished. propose and catalogue
  // read what is on file and then commit, and party-db orders only the commit.
  private inTurn<T>(write: () => Promise<T>): Promise<T> {
    const run = this.intake.then(write, write)
    this.intake = run.catch(() => {})
    return run
  }

  // What comes in enters here rather than through CRUD so readers never need
  // write access to the room. Each item with a reading is written as an act,
  // its report in the source and the sender's review of it; a search lead,
  // which names a person and no act, only as an item. `publish` is for an editor
  // sending their own: the acts are published as sent, by their decision, in the
  // same commit. The caller works it out from the session (see `publishesOwn`).
  propose(draft: ProposalDraft, origin: Proposal['origin'], submittedBy: string = NEWS_READER_ID, publish = false): Promise<SubmitResult> {
    return this.inTurn(() => this.proposeInTurn(draft, origin, submittedBy, publish))
  }

  private async proposeInTurn(draft: ProposalDraft, origin: Proposal['origin'], submittedBy: string, publish: boolean, isRetry = false): Promise<SubmitResult> {
    const db = this.env.DB
    const pending = await db.prepare(`SELECT COUNT(*) AS n FROM proposals WHERE status = 'pending'`).first<{ n: number }>()
    if ((pending?.n ?? 0) >= MAX_PENDING) {
      return { ok: false, status: 429, error: 'The review queue is full right now. Please try again later.' }
    }

    const now = new Date().toISOString()
    let tracker = await currentTracker(db)
    let refusals = draft.items.map((item) => refusalOf(tracker, item))
    // The kept record misses rows written past party-db's log, such as a seed.
    if (refusals.includes(UNKNOWN)) {
      tracker = await currentTracker(db, true)
      refusals = draft.items.map((item) => refusalOf(tracker, item))
    }
    // Someone who typed an item in is told why it was refused. The search and the model send many at once, and theirs are left out.
    const refused = refusals.find((why) => why !== null)
    if (refused && !isAutomated(origin)) return { ok: false, status: 400, error: refused }
    let items = draft.items.filter((_, i) => refusals[i] === null)

    const { given, url, known } = await this.filed(draft.source)
    const published = draft.source.published ?? null
    const updated = known ? updateOf(known, published, url) : []
    const takesDate = known !== null && published !== null && replacesPublishedOn(published.from, known)
    const undated = replacesPublishedOn('page', { published_on_from: known && !takesDate ? known.published_on_from : (published?.from ?? null) })
    if (known) {
      const earlier = await db
        .prepare(
          `SELECT i.*, p.submitted_by, p.status AS proposal_status FROM proposal_items i JOIN proposals p ON p.id = i.proposal_id WHERE p.source_id = ?`,
        )
        .bind(known.id)
        .all<ProposalItem & { submitted_by: string | null; proposal_status: Proposal['status'] }>()
      const seen: Proposed[] = earlier.results.map(({ submitted_by, proposal_status, ...item }) => {
        const claim = claimOf(tracker, { source_id: known.id, submitted_by, status: proposal_status }, item)
        return { question_id: item.question_id, decider_id: item.decider_id, turnedDown: claim.verdict === 'turned_down', quote: item.act_id ? claim.quote : (item.excerpt ?? '') }
      })
      items = items.filter((i) => !alreadyProposed(seen, i, origin))
    }
    if (items.length === 0) return { ok: true, queued: 0, published: false, proposal_id: null, source_id: await this.catalogueInTurn(draft.source), undated }

    const source: Source = {
      id: known?.id ?? crypto.randomUUID(),
      url,
      title: draft.source.title,
      publisher: null,
      published_on: published?.on ?? null,
      published_on_from: published?.from ?? null,
      kind: null,
      archive_url: null,
      stored_copy: null,
      created_at: now,
    }
    const proposal: Proposal = { id: crypto.randomUUID(), source_id: source.id, origin, submitted_by: submittedBy, status: 'pending', unread: draft.unread ?? null, created_at: now, reviewed_at: null, reviewed_by: null }
    const acts: Act[] = []
    const reports: Report[] = []
    const reviews: Review[] = []
    const entries: EntryVerdict[] = []
    const rows: ProposalItem[] = items.map((item, sort) => {
      const row: ProposalItem = { id: crypto.randomUUID(), proposal_id: proposal.id, sort, decider_id: item.decider_id, question_id: item.question_id, act_id: null, excerpt: null }
      if (item.reading === null) return { ...row, excerpt: item.quote }
      const act: Act = { id: crypto.randomUUID(), decider_id: item.decider_id, kind: item.kind, occurred_on: item.occurred_on, body: item.quote, primary_source_id: null, withdrawn_on: null, created_at: now }
      acts.push(act)
      reports.push({ id: crypto.randomUUID(), source_id: source.id, act_id: act.id, excerpt: null, passage: item.passage ?? null, created_at: now })
      const weight = item.weight ?? usualWeight(item.kind)
      reviews.push({ id: crypto.randomUUID(), reviewer_id: submittedBy, act_id: act.id, question_id: item.question_id, alignment: item.reading, weight, based_on: null, created_at: now, updated_at: now })
      const claimed: ProposalItem = { ...row, act_id: act.id }
      entries.push({
        decider_id: item.decider_id,
        items: [claimed],
        note: null,
        publish: true,
        act_id: act.id,
        kind: act.kind,
        occurred_on: act.occurred_on ?? '',
        quote: act.body,
        passage: item.passage ?? null,
        weight,
        readings: [{ question_id: item.question_id, reading: item.reading, item: claimed }],
        decision: null,
      })
      return claimed
    })
    // Published by the plan a card is published by. Everything it would change on the acts and reports is already as sent, so what is left is the decisions and the proposal's own row.
    const decisions: Decision[] = []
    if (publish) {
      const onFile = { ...tracker, acts: [...tracker.acts, ...acts], reports: [...tracker.reports, ...reports] }
      for (const write of planReview(onFile, proposal, source, { review_note: null, entries }, submittedBy, now)) {
        if (write.on === 'decisions' && write.type === 'insert') decisions.push(write.row)
        else if (write.on === 'proposals' && write.type === 'update') Object.assign(proposal, write.changes)
        else throw new Error(`Publishing as sent should not write to ${write.on}.`)
      }
    }
    const contexts: ProposalContext[] = items.flatMap((item, i) =>
      item.context ? [{ id: rows[i].id, proposal_id: proposal.id, proposal_item_id: rows[i].id, before: item.context.before, after: item.context.after }] : [],
    )
    const mentions: ProposalMention[] = (draft.mentions ?? []).map((m) => ({ id: crypto.randomUUID(), proposal_id: proposal.id, decider_id: m.decider_id, words: m.words }))
    const noteRow = (body: string, itemId: string | null): ProposalNote => ({
      id: crypto.randomUUID(),
      proposal_id: proposal.id,
      proposal_item_id: itemId,
      kind: 'submitter',
      body: body.slice(0, MAX_NOTE_CHARS),
      created_at: now,
    })
    const notes = [
      ...(draft.note ? [noteRow(draft.note, null)] : []),
      ...items.flatMap((item, i) => (item.note ? [noteRow(item.note, rows[i].id)] : [])),
    ]
    try {
      // In this order: each batch may only point at rows an earlier one wrote.
      await this.commit([
        ...(known ? updated : [{ channel: 'sources', ops: [{ type: 'insert' as const, value: source }] }]),
        ...(acts.length
          ? [
              { channel: 'acts', ops: acts.map((value) => ({ type: 'insert' as const, value })) },
              { channel: 'reports', ops: reports.map((value) => ({ type: 'insert' as const, value })) },
              { channel: 'reviews', ops: reviews.map((value) => ({ type: 'insert' as const, value })) },
            ]
          : []),
        ...(decisions.length ? [{ channel: 'decisions', ops: decisions.map((value) => ({ type: 'insert' as const, value })) }] : []),
        { channel: 'proposals', ops: [{ type: 'insert', value: proposal }] },
        { channel: 'proposal_items', ops: rows.map((value) => ({ type: 'insert' as const, value })) },
        ...(notes.length ? [{ channel: 'proposal_notes', ops: notes.map((value) => ({ type: 'insert' as const, value })) }] : []),
        ...(contexts.length ? [{ channel: 'proposal_contexts', ops: contexts.map((value) => ({ type: 'insert' as const, value })) }] : []),
        ...(mentions.length ? [{ channel: 'proposal_mentions', ops: mentions.map((value) => ({ type: 'insert' as const, value })) }] : []),
      ])
      await this.remember(source.id, url, [given, known?.url])
      return { ok: true, queued: rows.length, published: publish, proposal_id: proposal.id, source_id: source.id, undated }
    } catch (e) {
      const message = String(e)
      // Someone else added this URL between the lookup and the commit. The
      // second pass finds their source.
      if (message.includes('UNIQUE') && !isRetry) return this.proposeInTurn(draft, origin, submittedBy, publish, true)
      if (message.includes('FOREIGN KEY')) return { ok: false, status: 400, error: UNKNOWN }
      throw e
    }
  }

  // Goes through the sync log so open browsers show the archived copy. An
  // address already on the source, such as one an editor pasted, is kept and
  // returned instead.
  async setArchiveUrl(sourceId: string, archiveUrl: string): Promise<string | null> {
    const row = await this.env.DB.prepare(`SELECT archive_url FROM sources WHERE id = ?`).bind(sourceId).first<{ archive_url: string | null }>()
    if (!row || row.archive_url) return row?.archive_url ?? null
    await this.commit([{ channel: 'sources', ops: [{ type: 'update', value: { id: sourceId, archive_url: archiveUrl } }] }])
    return archiveUrl
  }

  // An article read with nothing to queue is still kept as a source, so it is
  // known what was read and when it was published. Returns the source's id.
  catalogue(found: ProposalDraft['source']): Promise<string> {
    return this.inTurn(() => this.catalogueInTurn(found))
  }

  private async catalogueInTurn(found: ProposalDraft['source'], isRetry = false): Promise<string> {
    const { given, url, known } = await this.filed(found)
    const published = found.published ?? null
    if (known) {
      const updated = updateOf(known, published, url)
      try {
        if (updated.length) await this.commit(updated)
      } catch (e) {
        // Someone else added a source at the canonical address between the lookup and the commit.
        if (String(e).includes('UNIQUE') && !isRetry) return this.catalogueInTurn(found, true)
        throw e
      }
      await this.remember(known.id, url, [given, known.url])
      return known.id
    }
    const source: Source = {
      id: crypto.randomUUID(),
      url,
      title: found.title,
      publisher: null,
      published_on: published?.on ?? null,
      published_on_from: published?.from ?? null,
      kind: null,
      archive_url: null,
      stored_copy: null,
      created_at: new Date().toISOString(),
    }
    try {
      await this.commit([{ channel: 'sources', ops: [{ type: 'insert', value: source }] }])
      await this.remember(source.id, url, [given])
      return source.id
    } catch (e) {
      // Someone else added this URL between the lookup and the commit.
      if (String(e).includes('UNIQUE') && !isRetry) return this.catalogueInTurn(found, true)
      throw e
    }
  }

  // For a page a reader sent in, once it has been fetched. The date goes on the
  // source the reader's proposal made. When the page names another address for
  // itself, that source moves there, unless a source is already there: then the
  // two rows stay as they are and the reader's address is remembered for the
  // one at the canonical address, which is how the pair is listed for merging.
  notePageFacts(url: string, facts: { published: FoundPublishedOn | null; canonical: string | null }) {
    return this.inTurn(async () => {
      const given = sourceAddress(url)
      const own = await this.sourceAt(given)
      const { url: address, known } = await this.filed({ url, canonical: facts.canonical })
      const moves = own !== null && known?.id === own.id
      const updated = own ? updateOf(own, facts.published, moves ? address : own.url) : []
      if (updated.length) await this.commit(updated)
      if (known) await this.remember(known.id, moves ? address : known.url, [given, known.url])
    })
  }

  // Where a found page is stored: `url` is its canonical address, the page's own
  // when it gave one, and `known` the source on file, looked up there first and
  // then under the address the page was found at. A source found only under
  // the second is moved to `url` by the caller's write.
  private async filed(found: Pick<ProposalDraft['source'], 'url' | 'canonical'>): Promise<{ given: string; url: string; known: KnownSource | null }> {
    const given = sourceAddress(found.url)
    const canonical = found.canonical ? sourceAddress(found.canonical) : given
    const atCanonical = await this.sourceAt(canonical)
    if (atCanonical) return { given, url: atCanonical.url, known: atCanonical }
    return { given, url: canonical, known: canonical === given ? null : await this.sourceAt(given) }
  }

  // A source stored at the address comes before one the address is only remembered for.
  private sourceAt(url: string) {
    return this.env.DB.prepare(
      `SELECT id, url, published_on_from FROM sources WHERE url = ?1 OR id = (SELECT source_id FROM source_addresses WHERE url = ?1) ORDER BY url = ?1 DESC LIMIT 1`,
    )
      .bind(url)
      .first<KnownSource>()
  }

  // Keeps the other addresses a source was found at, so a later result under one of them finds it.
  private async remember(sourceId: string, storedAt: string, others: (string | undefined)[]) {
    const addresses = [...new Set(others)].filter((address): address is string => address !== undefined && address !== storedAt)
    await this.rememberAll(addresses.map((url) => ({ url, sourceId })))
  }

  private async rememberAll(addresses: { url: string; sourceId: string }[]) {
    const now = new Date().toISOString()
    const insert = this.env.DB.prepare(`INSERT OR IGNORE INTO source_addresses (url, source_id, created_at) VALUES (?, ?, ?)`)
    for (let i = 0; i < addresses.length; i += 50) {
      await this.env.DB.batch(addresses.slice(i, i + 50).map(({ url, sourceId }) => insert.bind(url, sourceId, now)))
    }
  }

  // Brings sources stored before `sourceAddress` normalised addresses to the
  // form it gives. This is not a SQL migration because the form is defined by
  // `URL`, and a second definition in SQL could disagree with it. A source
  // moves when no source holds the address it comes to; of several that come to
  // one free address, the oldest moves. One whose address is held is left as it
  // is, and its address is remembered for the holder, which lists the pair for
  // merging. Nothing is merged here: reports, proposals, article reads and
  // archive attempts point at each row. At most `limit` sources move in one
  // pass, and `left` counts those waiting for the next.
  readdressSources(limit = MAX_READDRESSED): Promise<{ moved: number; clashing: number; left: number }> {
    return this.inTurn(async () => {
      const stored = await this.env.DB.prepare(`SELECT id, url, published_on_from FROM sources WHERE url IS NOT NULL ORDER BY created_at, id`).all<KnownSource>()
      const others = await this.env.DB.prepare(`SELECT url FROM source_addresses`).all<{ url: string }>()
      const holder = new Map(stored.results.map((source) => [source.url, source.id]))
      const remembered = new Set(others.results.map((other) => other.url))
      const clashes: { url: string; sourceId: string }[] = []
      let moved = 0
      let clashing = 0
      let left = 0
      for (const source of stored.results) {
        const address = sourceAddress(source.url)
        if (address === source.url) continue
        const heldBy = holder.get(address)
        if (heldBy !== undefined) {
          if (!remembered.has(source.url)) clashes.push({ url: source.url, sourceId: heldBy })
          clashing++
        } else if (moved >= limit) {
          left++
        } else {
          await this.commit(updateOf(source, null, address))
          holder.delete(source.url)
          holder.set(address, source.id)
          moved++
        }
      }
      await this.rememberAll(clashes)
      return { moved, clashing, left }
    })
  }

  // Two requests from one new session can both find no row and both add it.
  async addPerson(id: string, createdAt: string, kind: Person['kind']) {
    const person: Person = { id, kind, display_name: null, role: 'member', deactivated_at: null, reviews_stopped_at: null }
    try {
      await this.commit([{ channel: 'people', ops: [{ type: 'insert', value: { ...person, created_at: createdAt } }] }])
    } catch (e) {
      if (!String(e).includes('UNIQUE')) throw e
    }
  }

  // Copies a role or a deactivation from Better Auth onto the public row, with
  // the editor's choice for the person's reviews: `stop` stops them counting
  // from the time they are deactivated, `restore` makes them count again, and
  // null leaves them as they are. A socket keeps the identity it connected
  // with, so the person's sockets are closed and come back under their new
  // role, or not at all once deactivated.
  async syncAccount(personId: string, role: Person['role'], deactivated: boolean, reviews: 'stop' | 'restore' | null = null) {
    const row = await this.env.DB.prepare(`SELECT role, deactivated_at, reviews_stopped_at FROM people WHERE id = ?`)
      .bind(personId)
      .first<Pick<Person, 'role' | 'deactivated_at' | 'reviews_stopped_at'>>()
    if (!row) return
    const deactivated_at = deactivated ? (row.deactivated_at ?? new Date().toISOString()) : null
    const reviews_stopped_at = reviews === 'stop' ? (deactivated_at ?? row.reviews_stopped_at) : reviews === 'restore' ? null : row.reviews_stopped_at
    if (row.role === role && row.deactivated_at === deactivated_at && row.reviews_stopped_at === reviews_stopped_at) return
    await this.commit([{ channel: 'people', ops: [{ type: 'update', value: { id: personId, role, deactivated_at, reviews_stopped_at } }] }])
    this.reconnectUser(personId)
  }

  async setDisplayName(personId: string, displayName: string) {
    await this.commit([{ channel: 'people', ops: [{ type: 'update', value: { id: personId, display_name: displayName } }] }])
  }

  // A comment is shown under its person's display_name. Someone without one
  // names themselves with their first comment, in the same write.
  async comment(input: CommentInput, person: Person): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    const naming = person.display_name === null ? input.display_name : undefined
    if (person.display_name === null && !naming) return { ok: false, status: 400, error: 'Choose a display name before you comment.' }
    const known = await this.env.DB.prepare(
      `SELECT 1 FROM questions q, deciders d WHERE q.id = ? AND d.id = ?`,
    )
      .bind(input.question_id, input.decider_id)
      .first()
    if (!known) return { ok: false, status: 400, error: 'Unknown question or decider.' }
    const row: Comment = {
      id: crypto.randomUUID(),
      thread_id: pairId(input.question_id, input.decider_id),
      person_id: person.id,
      body: input.body,
      created_at: new Date().toISOString(),
    }
    await this.commit([
      ...(naming ? [{ channel: 'people', ops: [{ type: 'update' as const, value: { id: person.id, display_name: naming } }] }] : []),
      { channel: 'comments', ops: [{ type: 'insert', value: row }] },
    ])
    return { ok: true }
  }
}
