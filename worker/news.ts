import { fetchArticle } from './article.ts'
import { hitPublished, leadFromHit, nameFinder, peopleInHit, rosterMatcher, type NameFinder, type RosterEntry, type SearchHit } from './leads.ts'
import { draftFromReading, listDropped, MODEL, readArticle, readingContext, type ArticleRef, type Dropped, type ModelAct, type ReadingContext } from './reader.ts'
import type { Dates } from '../shared/dates.ts'
import { dayIn, issueText, latestDayAnywhere, sourceAddress, takesEvidenceOn, takesNoEvidence, type FoundPublishedOn, type Proposal, type ProposalDraft, type Question, type UnreadReason } from '../shared/schema.ts'
import { isOnSite, pastMonths, pastSearchSchema, searchIsDue, type Frequency, type NewsReader, type NewsReport, type NewsRun, type NewsStep, type PastSearch, type ReadOutcome, type RunOutcome, type RunStarter } from '../shared/news-run.ts'
import { openSql, takesEvidenceSql } from './question-rules.ts'
import { readerSettings } from './reader-settings.ts'
import { siteDay, siteSettings } from './record.ts'
import type { SubmitResult } from './tracker.ts'

export const PROVIDER = 'exa'
const RESULTS_PER_QUERY = 10
// Articles fetched and sent to the model in one run; the rest wait for the next
// run. A failed model call also ends reading for the run, since the usual
// causes (the gateway's spending limit, a rate limit, an outage) would fail the
// rest too. Each read is one outside fetch (plus any redirects), one conversion and
// one model call. On the Workers Free plan a run may make 50 outside requests.
export const MAX_READS_PER_RUN = 15
// Must match an entry in wrangler.jsonc. It fires as often as the most frequent setting asks for, and `searchIsDue` decides which firings search.
export const NEWS_CRON = '17 * * * *'

export type SearchedQuestion = { id: string; short_title: string; body_id: string }
type HotQuestion = SearchedQuestion & { slug: string; body_name: string }

export type Submitter = {
  propose(draft: ProposalDraft, origin: Proposal['origin']): Promise<SubmitResult>
  catalogue(source: ProposalDraft['source']): Promise<string>
}

const QUERY_ENDINGS = [(month: string) => `statement ${month}`, () => 'announces support', () => 'opposes', () => 'cosponsor OR endorses OR votes']

const queriesFor = (question: HotQuestion, month: string) => QUERY_ENDINGS.map((ending) => `"${question.short_title}" ${question.body_name} ${ending(month)}`)

// Everyone who can be read on a question: those with a seat, at any time, in a body it is put to.
// For an ask, only those it is put to by name or through an office, as the tracker takes evidence.
async function roster(db: D1Database, question: { id: string; body_id: string }): Promise<RosterEntry[]> {
  const rows = await db
    .prepare(
      `SELECT DISTINCT d.id, d.name, d.sort_name, d.other_names
       FROM roles r JOIN seats s ON s.id = r.seat_id JOIN deciders d ON d.id = r.decider_id
       WHERE (s.body_id = ?1 OR s.body_id IN (SELECT body_id FROM question_bodies WHERE question_id = ?2))
         AND (
           (NOT EXISTS (SELECT 1 FROM question_deciders l WHERE l.question_id = ?2) AND NOT EXISTS (SELECT 1 FROM question_offices l WHERE l.question_id = ?2))
           OR d.id IN (SELECT l.decider_id FROM question_deciders l WHERE l.question_id = ?2)
           OR d.id IN (SELECT h.decider_id FROM question_offices l JOIN office_holders h ON h.office_id = l.office_id WHERE l.question_id = ?2)
         )`,
    )
    .bind(question.body_id, question.id)
    .all<Omit<RosterEntry, 'other_names'> & { other_names: string }>()
  // The room does not check what an editor writes into the list.
  return rows.results.map((row) => ({ ...row, other_names: (JSON.parse(row.other_names) as unknown[]).filter((n) => typeof n === 'string') }))
}

// Finds the names a quote has to be near, when editors ask for that. Everyone on the roster counts, not only
// those the article is read for: a last name alone is one person's only if nobody else on the roster has it.
const speakerFinder = async (db: D1Database, members: RosterEntry[]) => ((await readerSettings(db)).name_near_quote ? nameFinder(members, { lastNames: true }) : null)

export type ArticleOutcome =
  | { outcome: 'acts'; context: ReadingContext; acts: ModelAct[]; dropped: Dropped[]; draft: ProposalDraft }
  | { outcome: 'no_acts'; context: ReadingContext; dropped: Dropped[]; published: FoundPublishedOn | null; canonical: string | null }
  // `published` is the page's own date and `canonical` its own address, when the page was fetched and gave one.
  | { outcome: 'not_read'; reason: string; unread: UnreadReason; modelCallFailed?: boolean; published?: FoundPublishedOn | null; canonical?: string | null }

// Fetches one article and has the model read it for these people on this
// question. Writes nothing. The page's own publish date, when it has one,
// takes the place of the date the article came with, and its own address goes
// with the outcome so the source is stored under it.
export async function readOneArticle(
  env: Env,
  given: ArticleRef,
  questionId: string,
  people: RosterEntry[],
  today: string,
  latestDay: string,
  query: string | null,
  { articleText, pastCoverage = false, findNames }: { articleText?: string; pastCoverage?: boolean; findNames: NameFinder | null },
): Promise<ArticleOutcome> {
  let body = articleText
  let pageDated: FoundPublishedOn | null = null
  let canonical = given.canonical ?? null
  if (body === undefined) {
    const fetched = await fetchArticle(env, given.url, latestDay)
    pageDated = fetched.published ?? null
    if (!fetched.ok) return { outcome: 'not_read', reason: fetched.reason, unread: fetched.unread, published: pageDated }
    canonical = fetched.canonical
    body = fetched.text
  }
  const article = { ...given, published: pageDated ?? given.published, canonical }
  const context = await readingContext(env.DB, questionId, people, today, pastCoverage)
  if (!context) return { outcome: 'not_read', reason: 'The question no longer exists.', unread: 'model_failed', published: pageDated, canonical }
  const reading = await readArticle(env, context, { ...article, text: body }, today, findNames)
  if (!reading.ok) return { outcome: 'not_read', reason: reading.reason, unread: 'model_failed', modelCallFailed: reading.callFailed, published: pageDated, canonical }
  if (reading.acts.length === 0) return { outcome: 'no_acts', context, dropped: reading.dropped, published: article.published, canonical }
  return { outcome: 'acts', context, acts: reading.acts, dropped: reading.dropped, draft: draftFromReading(article, reading.acts, reading.dropped, query, reading.mentions) }
}

// A hit is skipped once its article has been looked at for the question, or
// once anything from it has been proposed on the question or a sub-question of
// it, which is how hits queued before the read log existed are recognised.
// `url` is a source's address or another address remembered for it.
async function alreadyHandled(db: D1Database, url: string, questionId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `WITH found AS (SELECT id FROM sources WHERE url = ?1 UNION SELECT source_id FROM source_addresses WHERE url = ?1)
       SELECT 1 FROM article_reads r WHERE r.source_id IN (SELECT id FROM found) AND r.question_id = ?2
       UNION ALL
       SELECT 1 FROM proposal_items i JOIN proposals p ON p.id = i.proposal_id JOIN questions q ON q.id = i.question_id
       WHERE p.source_id IN (SELECT id FROM found) AND (q.id = ?2 OR q.parent_id = ?2)
       LIMIT 1`,
    )
    .bind(url, questionId)
    .first()
  return row !== null
}

function recordRead(db: D1Database, sourceId: string, questionId: string, now: Date, outcome: 'queued' | 'no_acts' | 'not_read', model: string | null, detail: string | null) {
  return db
    .prepare(`INSERT OR REPLACE INTO article_reads (source_id, question_id, read_at, outcome, model, detail) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(sourceId, questionId, now.toISOString(), outcome, model, detail?.slice(0, 2000) ?? null)
    .run()
}

const droppedDetail = (dropped: Dropped[]) => (dropped.length ? dropped.map((d) => `${d.act.person_id} on ${d.act.question_id}: "${d.act.quote.slice(0, 120)}" ${d.why}`).join('\n') : null)

// What a run has done so far, across the questions it searches.
type RunSoFar = {
  report: NewsReport
  reads: number
  modelDown: boolean
  deferred: Set<string>
  // Every query of a question returns many of the same hits. A hit tried this
  // run and left unrecorded is not tried again until the next run.
  tried: Set<string>
}

const newRun = (): RunSoFar => ({ report: { questions: [], deferred: 0 }, reads: 0, modelDown: false, deferred: new Set(), tried: new Set() })

// Makes one question's searches. Each hit that names someone on the roster is
// fetched and read by a model, which queues the acts the article records, each
// with words checked against the article text. An article the model finds
// nothing in queues nothing. One that cannot be fetched or read falls back to
// a lead with the search excerpt. Answers false when the run has to stop.
// For a search of past coverage, only results on its site are read, and the
// articles may be from before a question closed or a person left: see `readingContext`.
async function searchQuestion(
  env: Env,
  tracker: Submitter,
  now: Date,
  onStep: (step: NewsStep) => void,
  run: RunSoFar,
  question: SearchedQuestion,
  queries: string[],
  past: PastSearch | null = null,
): Promise<boolean> {
  const today = await siteDay(env.DB, now)
  const latestDay = latestDayAnywhere(now)
  const { report } = run
  const members = await roster(env.DB, question)
  const byId = new Map(members.map((m) => [m.id, m]))
  const match = rosterMatcher(members)
  const findNames = await speakerFinder(env.DB, members)
  const tally = { question: question.short_title, hits: 0, read: 0, queued: 0, failed: 0 }
  const stop = (error: string) => {
    report.error = error
    report.questions.push(tally)
    onStep({ kind: 'stopped', reason: error })
    return false
  }

  for (const query of queries) {
    const response = await env.AI.websearch({ gatewayId: env.AI_GATEWAY, provider: PROVIDER, query, limit: RESULTS_PER_QUERY }).catch((e: unknown) => e)
    if (!(response instanceof Response) || !response.ok) {
      const detail = response instanceof Response ? `${response.status}: ${(await response.text()).slice(0, 200)}` : String(response).slice(0, 200)
      return stop(`Web search failed (${detail})`)
    }
    const found = ((await response.json()) as { items: SearchHit[] }).items
    const site = past?.site
    const items = site ? found.filter((hit) => isOnSite(hit.url, site)) : found
    tally.hits += items.length
    const named = items.map((hit) => ({ hit, people: peopleInHit(hit, match) })).filter((h) => h.people.length > 0)
    onStep({ kind: 'searched', question: question.short_title, query, hits: items.length, named: named.length })
    for (const { hit, people } of named) {
      const url = sourceAddress(hit.url)
      const key = `${url} ${question.id}`
      if (run.tried.has(key) || (await alreadyHandled(env.DB, url, question.id))) continue
      if (run.reads >= MAX_READS_PER_RUN || run.modelDown) {
        run.deferred.add(key)
        report.deferred = run.deferred.size
        continue
      }
      run.reads++
      tally.read++
      run.tried.add(key)

      const article: ArticleRef = { url, title: hit.title || null, published: hitPublished(hit) }
      const finished = (outcome: ReadOutcome, queued: number, detail: string | null) =>
        onStep({ kind: 'read', question: question.short_title, url, title: article.title, outcome, queued, detail })
      onStep({ kind: 'reading', question: question.short_title, url, title: article.title })
      const result = await readOneArticle(env, article, question.id, people.map((id) => byId.get(id)!), today, latestDay, query, { pastCoverage: past !== null, findNames })
      let draft: ProposalDraft | null
      let origin: Proposal['origin']
      if (result.outcome === 'acts') {
        draft = result.draft
        origin = 'model'
      } else if (result.outcome === 'no_acts') {
        const catalogued = await tracker.catalogue({ url, title: article.title, published: result.published, canonical: result.canonical }).catch((e: unknown) => new Error(String(e).slice(0, 200)))
        // Not recorded, so the next run reads it again.
        if (catalogued instanceof Error) {
          tally.failed++
          finished('failed', 0, catalogued.message)
          continue
        }
        await recordRead(env.DB, catalogued, question.id, now, 'no_acts', MODEL, droppedDetail(result.dropped))
        finished('nothing', 0, result.dropped.length ? `Left out: ${listDropped(result.dropped)}` : null)
        continue
      } else {
        if (result.modelCallFailed) {
          run.modelDown = true
          report.error = `Stopped reading articles: ${result.reason}`
          onStep({ kind: 'stopped_reading', reason: result.reason })
        }
        draft = leadFromHit(hit, question.id, query, match, { unread: result.unread, why: `The article was not read: ${result.reason}` }, result.published ?? undefined)
        if (draft) draft.source.canonical = result.canonical
        origin = 'news_search'
      }
      if (!draft) {
        finished('nothing', 0, result.outcome === 'not_read' ? result.reason : null)
        continue
      }
      const submitted = await tracker.propose(draft, origin).catch((e: unknown): SubmitResult => ({ ok: false, status: 500, error: String(e).slice(0, 200) }))
      if (!submitted.ok && submitted.status === 429) return stop(submitted.error)
      // Not recorded, so the next run reads it again.
      if (!submitted.ok) {
        tally.failed++
        finished('failed', 0, submitted.error)
        continue
      }
      tally.queued += submitted.queued
      if (result.outcome !== 'acts') {
        await recordRead(env.DB, submitted.source_id, question.id, now, 'not_read', null, result.reason)
        finished('lead', submitted.queued, result.reason)
      } else if (submitted.queued > 0) {
        await recordRead(env.DB, submitted.source_id, question.id, now, 'queued', MODEL, droppedDetail(result.dropped))
        finished('queued', submitted.queued, null)
      } else {
        const alreadyProposed = 'Nothing found could be queued: each act was already proposed from this source, or its question is archived or not put to that person.'
        await recordRead(env.DB, submitted.source_id, question.id, now, 'no_acts', MODEL, alreadyProposed)
        finished('nothing', 0, alreadyProposed)
      }
    }
  }
  report.questions.push(tally)
  return true
}

// The questions the news search covers: marked as in the news, still open, not of a demo body, and not under a closed or archived question.
async function questionsInTheNews(db: D1Database, today: string): Promise<HotQuestion[]> {
  const hot = await db
    .prepare(
      `SELECT q.id, q.slug, q.short_title, q.body_id, b.name AS body_name
       FROM questions q JOIN bodies b ON b.id = q.body_id JOIN questions root ON root.id = COALESCE(q.parent_id, q.id)
       WHERE q.is_hot = 1 AND b.is_demo = 0 AND ${openSql('q', '?1')} AND ${takesEvidenceSql('q', 'root', '?1')}`,
    )
    .bind(today)
    .all<HotQuestion>()
  return hot.results
}

// Searches the news for each question marked as in the news and still open.
// Nothing found is published without review.
export async function searchNews(env: Env, tracker: Submitter, now: Date = new Date(), onStep: (step: NewsStep) => void = () => {}): Promise<NewsReport> {
  const { timeZone, dates } = await siteSettings(env.DB)
  const today = dayIn(timeZone, now)
  const month = dates.formatMonth(today)
  const hot = await questionsInTheNews(env.DB, today)

  const run = newRun()
  onStep({ kind: 'plan', questions: hot.map((q) => q.short_title), queriesPerQuestion: hot.length ? QUERY_ENDINGS.length : 0, maxReads: MAX_READS_PER_RUN })
  for (const question of hot) {
    if (!(await searchQuestion(env, tracker, now, onStep, run, question, queriesFor(question, month)))) break
  }
  return run.report
}

type PlannedPastSearch = { ok: true; question: SearchedQuestion; search: PastSearch } | { ok: false; status: 400 | 404; error: string }

// Checks what was asked for a search of past coverage: the question it is for,
// whatever its status, and the search to make, or why it is refused.
export async function planPastSearch(db: D1Database, asked: unknown, today: string): Promise<PlannedPastSearch> {
  const parsed = pastSearchSchema.safeParse(asked)
  if (!parsed.success) return { ok: false, status: 400, error: issueText(parsed.error) }
  const search = parsed.data
  if (pastMonths(search, today).length === 0) return { ok: false, status: 400, error: 'from: The first day is after today.' }
  const question = await db
    .prepare(
      `SELECT q.id, q.short_title, q.body_id, q.archived_at,
         root.id AS root_id, root.short_title AS root_short_title, root.archived_at AS root_archived_at, root.status AS root_status, root.closed_on AS root_closed_on
       FROM questions q JOIN questions root ON root.id = COALESCE(q.parent_id, q.id) WHERE q.id = ?`,
    )
    .bind(search.question_id)
    .first<SearchedQuestion & Pick<Question, 'archived_at'> & { root_id: string; root_short_title: string; root_archived_at: string | null; root_status: Question['status']; root_closed_on: string | null }>()
  if (!question) return { ok: false, status: 404, error: 'Unknown question.' }
  const root = { id: question.root_id, short_title: question.root_short_title, archived_at: question.root_archived_at, status: question.root_status, closed_on: question.root_closed_on }
  if (!takesEvidenceOn(question, root, today)) return { ok: false, status: 400, error: takesNoEvidence(question, root) }
  return { ok: true, question: { id: question.id, short_title: question.short_title, body_id: question.body_id }, search }
}

// One search for each month of the range, named in the query, since the search provider takes no dates.
const pastQueries = (search: PastSearch, today: string, { formatMonth }: Dates) =>
  pastMonths(search, today).map((month) => `${search.terms} ${formatMonth(month)}${search.site ? ` ${search.site}` : ''}`)

// Searches past coverage for one question an editor chose, open or closed,
// with the same reading, checks and limits as the news search. A run reads
// MAX_READS_PER_RUN articles at most and skips what an earlier run read, so
// the same search run again carries on from where the last one stopped.
export async function searchPast(
  env: Env,
  tracker: Submitter,
  question: SearchedQuestion,
  search: PastSearch,
  now: Date = new Date(),
  onStep: (step: NewsStep) => void = () => {},
): Promise<NewsReport> {
  const { timeZone, dates } = await siteSettings(env.DB)
  const queries = pastQueries(search, dayIn(timeZone, now), dates)
  const run = newRun()
  onStep({ kind: 'plan', questions: [question.short_title], queriesPerQuestion: queries.length, maxReads: MAX_READS_PER_RUN, past: search })
  await searchQuestion(env, tracker, now, onStep, run, question, queries, search)
  return run.report
}

// What reading one article for one question would queue, for an editor to try
// the model against a real page. Nothing is written. Everyone on the question's
// roster named anywhere in the article is read for, up to DRY_RUN_PEOPLE.
const DRY_RUN_PEOPLE = 8

export async function dryRunArticle(env: Env, url: string, questionId: string, now: Date = new Date()) {
  const today = await siteDay(env.DB, now)
  const question = await env.DB.prepare(`SELECT id, body_id FROM questions WHERE id = ?`).bind(questionId).first<{ id: string; body_id: string }>()
  if (!question) return { error: 'Unknown question.' }
  const latestDay = latestDayAnywhere(now)
  const fetched = await fetchArticle(env, url, latestDay)
  if (!fetched.ok) return { outcome: 'not_read' as const, reason: fetched.reason, unread: fetched.unread, model: MODEL }
  const members = await roster(env.DB, question)
  const match = rosterMatcher(members)
  const byId = new Map(members.map((m) => [m.id, m]))
  const people = match(fetched.text)
    .slice(0, DRY_RUN_PEOPLE)
    .map((id) => byId.get(id)!)
  const article = { chars: fetched.text.length, truncated: fetched.truncated, opening: fetched.text.slice(0, 600) }
  if (people.length === 0) return { outcome: 'no_people' as const, model: MODEL, article }
  const result = await readOneArticle(env, { url: sourceAddress(url), title: null, published: fetched.published, canonical: fetched.canonical }, question.id, people, today, latestDay, null, { articleText: fetched.text, findNames: await speakerFinder(env.DB, members) })
  return { ...result, model: MODEL, article, people: people.map((p) => p.name) }
}

// An editor's run does not put off the next scheduled one.
const lastScheduledRun = (db: D1Database) => db.prepare(`SELECT started_at FROM news_runs WHERE started_by = 'cron' ORDER BY started_at DESC LIMIT 1`).first<string>('started_at')

// Runs the news search if editors' choice of how often makes one due at this
// firing of the cron. A firing that is not due records nothing.
export async function runScheduledSearch(env: Env, tracker: Submitter, now: Date): Promise<NewsReport | { skipped: string } | { not_due: Frequency }> {
  const [{ frequency }, lastRunAt] = await Promise.all([readerSettings(env.DB), lastScheduledRun(env.DB)])
  return searchIsDue(frequency, lastRunAt, now) ? runNewsSearch(env, tracker, 'cron', now) : { not_due: frequency }
}

// Runs the news search and records it in `news_runs`, with each step in `news_run_steps` as it goes.
export async function runNewsSearch(env: Env, tracker: Submitter, startedBy: RunStarter, now: Date = new Date(), runId: string = crypto.randomUUID()): Promise<NewsReport | { skipped: string }> {
  if (startedBy === 'cron') {
    const queue = await queueState(env.DB, now)
    if (!queue.attended) {
      const skipped = `${queue.waiting} automated ${queue.waiting === 1 ? 'proposal is' : 'proposals are'} waiting, and ${queue.reviewedAt ? `the last was reviewed at ${queue.reviewedAt}` : 'none has been reviewed'}.`
      await recordSkip(env.DB, runId, now, skipped)
      return { skipped }
    }
  }
  const log = runLog(env.DB, runId, now, startedBy)
  // Without its row this run would still be due an hour from now, and at every hour after that.
  if (startedBy === 'cron' && !(await log.begun)) throw new Error('The scheduled search could not be recorded, so it did not run.')
  return recorded(log, (onStep) => searchNews(env, tracker, now, onStep))
}

// One row stands for all the skips of a pause: a skip that follows another moves
// that row to now. Its time is still the last scheduled run's, so whether the
// next search is due is worked out as if each skip had a row.
async function recordSkip(db: D1Database, runId: string, now: Date, why: string) {
  const at = now.toISOString()
  const moved = await db
    .prepare(
      `UPDATE news_runs SET started_at = ?1, finished_at = ?1, detail = ?2
       WHERE outcome = 'skipped' AND id = (SELECT id FROM news_runs WHERE started_by = 'cron' ORDER BY started_at DESC LIMIT 1)`,
    )
    .bind(at, why)
    .run()
  if (moved.meta.changes > 0) return
  await db.prepare(`INSERT INTO news_runs (id, started_at, started_by, outcome, finished_at, detail) VALUES (?1, ?2, 'cron', 'skipped', ?2, ?3)`).bind(runId, at, why).run()
}

// Runs a search of past coverage and records it like any other run. Only an editor starts one.
export function runPastSearch(env: Env, tracker: Submitter, question: SearchedQuestion, search: PastSearch, now: Date = new Date(), runId: string = crypto.randomUUID()): Promise<NewsReport> {
  return recorded(runLog(env.DB, runId, now, 'editor'), (onStep) => searchPast(env, tracker, question, search, now, onStep))
}

async function recorded(log: ReturnType<typeof runLog>, search: (onStep: (step: NewsStep) => void) => Promise<NewsReport>): Promise<NewsReport> {
  try {
    const report = await search(log.step)
    await log.finish(report.error ? 'stopped' : 'searched', JSON.stringify(report))
    return report
  } catch (e) {
    await log.finish('failed', String(e))
    throw e
  }
}

// Writes the run's row when it starts, each step as it comes, and the outcome
// at the end. The writes go one after another in the background, so a step
// never waits on the database. An editor's run that cannot be recorded still
// runs: the log has the same report. `begun` is whether the run has its row.
function runLog(db: D1Database, runId: string, now: Date, startedBy: RunStarter) {
  let seq = 0
  let writes: Promise<boolean> = Promise.resolve(true)
  const write = (statement: D1PreparedStatement) => {
    writes = writes
      .then(() => statement.run())
      .then(() => true)
      .catch((e: unknown) => (console.error('could not record the news run', String(e)), false))
    return writes
  }
  const begun = write(db.prepare(`INSERT INTO news_runs (id, started_at, started_by, outcome) VALUES (?, ?, ?, 'running')`).bind(runId, now.toISOString(), startedBy))
  return {
    begun,
    step: (step: NewsStep) => write(db.prepare(`INSERT INTO news_run_steps (run_id, seq, at, step) VALUES (?, ?, ?, ?)`).bind(runId, seq++, new Date().toISOString(), JSON.stringify(step))),
    finish: async (outcome: Exclude<RunOutcome, 'running' | 'skipped'>, detail: string) => {
      write(db.prepare(`UPDATE news_runs SET outcome = ?, finished_at = ?, detail = ? WHERE id = ?`).bind(outcome, new Date().toISOString(), detail, runId))
      await writes
    },
  }
}

const RUNS_LISTED = 60

// A run's plan is the first step it records, and a search of past coverage says what it searched for there.
const RUN_ROWS = `SELECT r.id, r.started_at, r.started_by, r.outcome, r.finished_at, r.detail, json_extract(p.step, '$.past') AS past
  FROM news_runs r LEFT JOIN news_run_steps p ON p.run_id = r.id AND p.seq = 0`
type RunRow = Omit<NewsRun, 'past'> & { past: string | null }
const runOf = (row: RunRow): NewsRun => ({ ...row, past: row.past ? (JSON.parse(row.past) as PastSearch) : null })

// The latest runs, newest first, for the editors' past searches. With a
// question, only the searches of past coverage made for it.
export async function listRuns(db: D1Database, pastOfQuestion: string | null = null): Promise<NewsRun[]> {
  const rows = await db
    .prepare(`${RUN_ROWS} WHERE ?1 IS NULL OR (r.started_by = 'editor' AND json_extract(p.step, '$.past.question_id') = ?1) ORDER BY r.started_at DESC LIMIT ?2`)
    .bind(pastOfQuestion, RUNS_LISTED)
    .all<RunRow>()
  return rows.results.map(runOf)
}

export async function runWithSteps(db: D1Database, runId: string): Promise<{ run: NewsRun; steps: NewsStep[] } | null> {
  const [run, steps] = await db.batch([db.prepare(`${RUN_ROWS} WHERE r.id = ?`).bind(runId), db.prepare(`SELECT step FROM news_run_steps WHERE run_id = ? ORDER BY seq`).bind(runId)])
  const found = run.results[0] as RunRow | undefined
  return found ? { run: runOf(found), steps: (steps.results as { step: string }[]).map((r) => JSON.parse(r.step) as NewsStep) } : null
}

const REVIEW_LASTS_HOURS = 24

// Whether a scheduled search that is due should run: when nothing it queued earlier
// is waiting, or when an editor has reviewed something it queued in the last
// day. An unattended queue stops filling, and the first review starts it again
// at the next run.
async function queueState(db: D1Database, now: Date): Promise<{ attended: boolean; waiting: number; reviewedAt: string | null }> {
  const dayAgo = new Date(now.getTime() - REVIEW_LASTS_HOURS * 60 * 60 * 1000).toISOString()
  const { waiting, reviewedAt } = (await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM proposals WHERE status = 'pending' AND origin IN ('news_search', 'model')) AS waiting,
         (SELECT MAX(reviewed_at) FROM proposals WHERE status = 'reviewed' AND origin IN ('news_search', 'model')) AS reviewedAt`,
    )
    .first<{ waiting: number; reviewedAt: string | null }>())!
  return { attended: waiting === 0 || (reviewedAt !== null && reviewedAt > dayAgo), waiting, reviewedAt }
}

export const queueIsAttended = async (db: D1Database, now: Date) => (await queueState(db, now)).attended

// The settings the news search and the article reader run with, and whether the scheduled search is paused.
export async function newsReader(env: Env, now: Date = new Date()): Promise<NewsReader> {
  const [questions, queue, settings, searched] = await Promise.all([
    siteDay(env.DB, now).then((today) => questionsInTheNews(env.DB, today)),
    queueState(env.DB, now),
    readerSettings(env.DB),
    env.DB.prepare(`SELECT 1 FROM news_runs WHERE outcome = 'searched' AND json_array_length(detail, '$.questions') > 0 LIMIT 1`).first(),
  ])
  return {
    gateway: env.AI_GATEWAY,
    model: MODEL,
    search_provider: PROVIDER,
    schedule: NEWS_CRON,
    max_reads: MAX_READS_PER_RUN,
    searches_per_question: QUERY_ENDINGS.length,
    settings,
    has_searched: searched !== null,
    questions: questions.map(({ slug, short_title, body_name }) => ({ slug, short_title, body_name })),
    queue: { paused: !queue.attended, waiting: queue.waiting, reviewed_at: queue.reviewedAt, review_lasts_hours: REVIEW_LASTS_HOURS },
  }
}
