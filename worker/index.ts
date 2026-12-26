import { getServerByName, routePartykitRequest } from 'partyserver'
import { ARCHIVE_CRON, archiveNow, archiveSources, type Archiver } from './archive.ts'
import { commentInputSchema, displayNameSchema, issueText, latestDayAnywhere, proposalInputSchema, sourceAddress, type AccountDates, type AccountRole, type Person } from '../shared/schema.ts'
import { contactInputSchema } from '../shared/instance.ts'
import { readerSettingsChangeSchema, RUN_ID } from '../shared/news-run.ts'
import { saveReaderSettings } from './reader-settings.ts'
import { siteDay } from './record.ts'
import { fetchPageFacts } from './article.ts'
import { hasMailbox, sendToMaintainers } from './contact.ts'
import { auth, carriesKey, grantFirstEditor, hasActiveEditor, KeyRefused, signedInAccount, signedInPerson } from './auth.ts'
import { handleMcp } from './mcp.ts'
import { describeInstance } from './instance.ts'
import { claimRun, dropRun, finishRun } from './tool-runs.ts'
import { atomResponse } from './feed.ts'
import { clearSignInDetails } from './sign-in-details.ts'
import { dryRunArticle, listRuns, NEWS_CRON, newsReader, planPastSearch, runNewsSearch, runPastSearch, runScheduledSearch, runWithSteps, type Submitter } from './news.ts'
import type { Tracker } from './tracker.ts'

export { Tracker } from './tracker.ts'

export const ROOM = 'main'

const tracker = (env: Env) => getServerByName<Env, Tracker>(env.Tracker, ROOM)

// For runs that last minutes. The room is evicted from memory while they read,
// and a call on a stub taken before that reaches a fresh instance without
// running onStart, so its write path is not set up. getServerByName runs
// onStart first, so each write asks for the room afresh.
const roomForLongRun = (env: Env): Submitter & Archiver => ({
  propose: async (...args) => (await tracker(env)).propose(...args),
  catalogue: async (source) => (await tracker(env)).catalogue(source),
  setArchiveUrl: async (...args) => (await tracker(env)).setArchiveUrl(...args),
})

// What an editor's browser sent to start a run, or the refusal. The browser
// names the run, so it can follow the run's steps while the request stays open.
async function runRequest(req: Request): Promise<{ asked: unknown; runId: string | undefined } | Response> {
  const asked = (await req.json().catch(() => null)) as { run_id?: unknown } | null
  const runId = asked?.run_id
  if (runId === undefined || (typeof runId === 'string' && RUN_ID.test(runId))) return { asked, runId }
  return Response.json({ error: 'Expected a run_id that is a UUID.' }, { status: 400 })
}

// The request is what keeps the Worker running.
async function answerWhenRun(run: Promise<unknown>, ctx: ExecutionContext): Promise<Response> {
  ctx.waitUntil(run.catch(() => {}))
  return Response.json(await run)
}

async function startNewsSearch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const sent = await runRequest(req)
  if (sent instanceof Response) return sent
  return answerWhenRun(runNewsSearch(env, roomForLongRun(env), 'editor', new Date(), sent.runId), ctx)
}

// A search of past coverage for one question, open or closed. Nothing is searched for a request that is refused.
async function startPastSearch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const sent = await runRequest(req)
  if (sent instanceof Response) return sent
  const now = new Date()
  // A 500 tells the page the run was recorded and holds its own outcome, so a check that failed before the run began answers 503.
  const planned = await planPastSearch(env.DB, sent.asked, await siteDay(env.DB, now)).catch((e: unknown) => ({ ok: false as const, status: 503, error: `The search could not be checked: ${String(e).slice(0, 200)}` }))
  if (!planned.ok) return Response.json({ error: planned.error }, { status: planned.status })
  return answerWhenRun(runPastSearch(env, roomForLongRun(env), planned.question, planned.search, now, sent.runId), ctx)
}

// Answers with what the change itself returned: another read that failed would say a saved change was not saved.
async function changeReaderSettings(req: Request, env: Env): Promise<Response> {
  const parsed = readerSettingsChangeSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: issueText(parsed.error) }, { status: 400 })
  return Response.json({ settings: await saveReaderSettings(env.DB, parsed.data) })
}

async function handleSetup(req: Request, env: Env): Promise<Response> {
  const person = await signedInPerson(req, env)
  if (!person) return new Response('unauthorized', { status: 401 })
  if (person.kind !== 'person' || carriesKey(req.headers)) return Response.json({ error: 'An agent cannot be an editor.' }, { status: 403 })
  if (!(await grantFirstEditor(env, person.id))) {
    return (await hasActiveEditor(env))
      ? Response.json({ error: 'This site already has an editor.' }, { status: 409 })
      : Response.json({ error: 'This site is being set up for a different email address.' }, { status: 403 })
  }
  await (await tracker(env)).syncAccount(person.id, 'editor', false)
  return Response.json({ ok: true })
}

// The two tools anyone signed in may start, which call the archive or the model.
// Editors are not held to the per-person limit or to an archive back-off.
async function toolUser(req: Request, env: Env): Promise<{ id: string; role: AccountRole } | Response> {
  const person = await signedInAccount(req, env)
  if (!person) return new Response('unauthorized', { status: 401 })
  if (person.role !== 'editor' && !(await env.TOOL_LIMITER.limit({ key: person.id })).success) {
    return Response.json({ error: 'That is a lot of requests in a short time. Give it a minute.' }, { status: 429 })
  }
  return person
}

const BUSY = 'This is already being done for someone. Try again in a minute.'

async function handleReadArticle(req: Request, env: Env): Promise<Response> {
  const person = await toolUser(req, env)
  if (person instanceof Response) return person
  const body = (await req.json().catch(() => null)) as { url?: unknown; question_id?: unknown } | null
  const target = typeof body?.url === 'string' && /^https?:\/\//.test(body.url) ? sourceAddress(body.url) : null
  if (!target || typeof body?.question_id !== 'string') return Response.json({ error: 'Expected a url and a question_id.' }, { status: 400 })
  const key = `${body.question_id} ${target}`
  const claim = await claimRun(env.DB, 'read_article', key)
  if (!claim.claimed) return claim.running ? Response.json({ error: BUSY }, { status: 409 }) : Response.json({ ...(claim.result as object), reused_from: claim.finished_at })
  try {
    const result = await dryRunArticle(env, target, body.question_id)
    await finishRun(env.DB, 'read_article', key, 'error' in result ? null : result)
    return Response.json(result, { status: 'error' in result ? 404 : 200 })
  } catch (e) {
    await dropRun(env.DB, 'read_article', key)
    throw e
  }
}

async function handleArchive(req: Request, env: Env): Promise<Response> {
  const person = await toolUser(req, env)
  if (person instanceof Response) return person
  const body = (await req.json().catch(() => null)) as { source_id?: unknown } | null
  if (typeof body?.source_id !== 'string') return Response.json({ error: 'Expected a source_id.' }, { status: 400 })
  const claim = await claimRun(env.DB, 'archive', body.source_id)
  if (!claim.claimed) return Response.json({ error: BUSY }, { status: 409 })
  try {
    const result = await archiveNow(env, roomForLongRun(env), body.source_id, new Date(), undefined, { respectBackOff: person.role !== 'editor' })
    return 'error' in result ? Response.json({ error: result.error }, { status: result.status }) : Response.json(result)
  } finally {
    await dropRun(env.DB, 'archive', body.source_id)
  }
}

const tooMany = () => Response.json({ error: 'That is a lot of posts in a short time. Give it a minute.' }, { status: 429 })
const overLimit = async (req: Request, env: Env) => !(await env.POST_LIMITER.limit({ key: req.headers.get('cf-connecting-ip') ?? 'unknown' })).success

// Shared front door for anything a reader can post. Only a signed-in person may.
async function readerPost(req: Request, env: Env): Promise<{ body: Record<string, unknown>; person: Person } | Response> {
  if (await overLimit(req, env)) return tooMany()
  const person = await signedInPerson(req, env)
  if (!person) return Response.json({ error: 'Sign in to post.' }, { status: 401 })
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return Response.json({ error: 'Expected a JSON body.' }, { status: 400 })
  // Honeypot: the form hides this field, so only a bot fills it in. Pretend it worked.
  if (body.website) return Response.json({ ok: true })
  return { body, person }
}

async function handleComment(req: Request, env: Env): Promise<Response> {
  const posted = await readerPost(req, env)
  if (posted instanceof Response) return posted
  const parsed = commentInputSchema.safeParse(posted.body)
  if (!parsed.success) return Response.json({ error: issueText(parsed.error) }, { status: 400 })
  const result = await (await tracker(env)).comment(parsed.data, posted.person)
  return result.ok ? Response.json({ ok: true }) : Response.json({ error: result.error }, { status: result.status })
}

async function handleProposal(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const posted = await readerPost(req, env)
  if (posted instanceof Response) return posted
  const parsed = proposalInputSchema.safeParse(posted.body)
  if (!parsed.success) return Response.json({ error: issueText(parsed.error) }, { status: 400 })
  const { source_url, source_title, submitter_note, ...item } = parsed.data
  const result = await (await tracker(env)).propose({ source: { url: source_url, title: source_title }, note: submitter_note, items: [item] }, 'reader', posted.person.id)
  if (result.ok && result.undated) ctx.waitUntil(dateReaderSource(env, source_url))
  return result.ok
    ? Response.json({ ok: true, duplicate: result.queued === 0, proposal_id: result.proposal_id })
    : Response.json({ error: result.error }, { status: result.status })
}

async function dateReaderSource(env: Env, url: string) {
  const facts = await fetchPageFacts(url, latestDayAnywhere()).catch(() => null)
  if (facts?.published || facts?.canonical) await (await tracker(env)).notePageFacts(url, facts)
}

// Open to anyone, signed in or not: someone named on the record may have no account. Nothing sent here is written to the database.
async function handleContact(req: Request, env: Env): Promise<Response> {
  if (!hasMailbox(env)) return Response.json({ error: 'This site has no mailbox for messages.' }, { status: 503 })
  if (await overLimit(req, env)) return tooMany()
  const site = new URL(req.url).origin
  // With no session to ask for, any page could otherwise have each of its visitors' browsers send a message, past the limit per address.
  if ((req.headers.get('origin') ?? site) !== site) return Response.json({ error: 'Send this from the site itself.' }, { status: 400 })
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return Response.json({ error: 'Expected a JSON body.' }, { status: 400 })
  // Honeypot, as in readerPost.
  if (body.website) return new Response(null, { status: 204 })
  const parsed = contactInputSchema.safeParse(body)
  if (!parsed.success) return Response.json({ error: issueText(parsed.error) }, { status: 400 })
  const sender = await signedInAccount(req, env)
  const sent = await sendToMaintainers(env, parsed.data, site, sender?.id ?? null)
  return sent ? new Response(null, { status: 204 }) : Response.json({ error: 'The message could not be sent. Try again later.' }, { status: 503 })
}

async function handleDisplayName(req: Request, env: Env): Promise<Response> {
  const person = await signedInPerson(req, env)
  if (!person) return new Response('unauthorized', { status: 401 })
  const body = (await req.json().catch(() => null)) as { display_name?: unknown } | null
  const parsed = displayNameSchema.safeParse(body?.display_name)
  if (!parsed.success) return Response.json({ error: `display_name: ${parsed.error.issues[0].message}` }, { status: 400 })
  await (await tracker(env)).setDisplayName(person.id, parsed.data)
  return Response.json({ ok: true })
}

async function route(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url)
  // The anonymous plugin's own routes. Agents sign up only through /mcp, which names them and hands out their key.
  if (url.pathname === '/api/auth/sign-in/anonymous' || url.pathname === '/api/auth/delete-anonymous-user') return new Response('not found', { status: 404 })
  if (url.pathname.startsWith('/api/auth/')) {
    // Each code sent is an email from our domain, so sending one counts as a post.
    if (url.pathname === '/api/auth/email-otp/send-verification-otp' && (await overLimit(req, env))) return tooMany()
    // Better Auth's own routes would act for a deactivated agent's key; this throws KeyRefused for one.
    if (carriesKey(req.headers)) await signedInAccount(req, env)
    return auth(env).handler(req)
  }
  if (url.pathname === '/api/me/name' && req.method === 'POST') return handleDisplayName(req, env)
  if (url.pathname === '/feed.xml' && req.method === 'GET') return atomResponse(req, env, ctx)
  if (url.pathname === '/api/proposals' && req.method === 'POST') return handleProposal(req, env, ctx)
  if (url.pathname === '/api/comments' && req.method === 'POST') return handleComment(req, env)
  if (url.pathname === '/api/instance' && req.method === 'GET') return Response.json(describeInstance(env), { headers: { 'cache-control': 'public, max-age=300' } })
  if (url.pathname === '/api/contact' && req.method === 'POST') return handleContact(req, env)
  if (url.pathname === '/mcp') return handleMcp(req, env)
  if (url.pathname === '/api/setup' && req.method === 'GET') return Response.json({ needed: !(await hasActiveEditor(env)) }, { headers: { 'cache-control': 'no-store' } })
  if (url.pathname === '/api/setup' && req.method === 'POST') return handleSetup(req, env)
  if (url.pathname.startsWith('/api/editor/')) {
    const person = await signedInAccount(req, env)
    if (!person) return new Response('unauthorized', { status: 401 })
    if (person.role !== 'editor') return Response.json({ error: 'Only editors can do this.' }, { status: 403 })
    if (url.pathname === '/api/editor/news-search' && req.method === 'POST') return startNewsSearch(req, env, ctx)
    if (url.pathname === '/api/editor/past-search' && req.method === 'POST') return startPastSearch(req, env, ctx)
    if (url.pathname === '/api/editor/news-runs' && req.method === 'GET') return Response.json({ runs: await listRuns(env.DB, url.searchParams.get('past_of')) })
    if (url.pathname === '/api/editor/news-reader' && req.method === 'GET') return Response.json(await newsReader(env))
    if (url.pathname === '/api/editor/news-reader' && req.method === 'POST') return changeReaderSettings(req, env)
    // For /editors/accounts: when each account was made, which is not public, and when its latest session was last used. A session ends when its person signs out, so the second can be missing.
    if (url.pathname === '/api/editor/account-dates' && req.method === 'GET') {
      const dates = await env.DB.prepare(
        `SELECT u.id, u."createdAt" AS joined, MAX(s."updatedAt") AS last_seen FROM auth_users u LEFT JOIN auth_sessions s ON s."userId" = u.id GROUP BY u.id`,
      ).all<{ id: string } & AccountDates>()
      return Response.json({ accounts: Object.fromEntries(dates.results.map(({ id, ...rest }) => [id, rest])) })
    }
    const runPath = url.pathname.match(/^\/api\/editor\/news-runs\/([^/]+)$/)
    if (runPath && req.method === 'GET') {
      const found = await runWithSteps(env.DB, runPath[1])
      return found ? Response.json(found) : Response.json({ error: 'No run has that id yet.' }, { status: 404 })
    }
    return new Response('not found', { status: 404 })
  }
  if (url.pathname === '/api/read-article' && req.method === 'POST') return handleReadArticle(req, env)
  if (url.pathname === '/api/archive' && req.method === 'POST') return handleArchive(req, env)
  return (await routePartykitRequest(req, env)) ?? new Response('not found', { status: 404 })
}

export default {
  async fetch(req, env, ctx) {
    try {
      return await route(req, env, ctx)
    } catch (e) {
      if (e instanceof KeyRefused) return Response.json({ error: e.message }, { status: e.status })
      throw e
    }
  },

  // Awaited, not left to waitUntil: a run reads articles or waits on capture
  // jobs for minutes, and waitUntil only promises a short time after the
  // handler returns. Each cron in wrangler.jsonc runs one of the
  // two passes, and both first clear old sign-in details, which takes a moment.
  async scheduled(controller, env) {
    const now = new Date(controller.scheduledTime)
    console.log('sign-in details', await clearSignInDetails(env.DB, now).catch((e: unknown) => ({ error: String(e).slice(0, 200) })))
    if (controller.cron === ARCHIVE_CRON) return console.log('archiving', await archiveSources(env, roomForLongRun(env), now))
    if (controller.cron !== NEWS_CRON) return console.error(`no pass runs on the cron "${controller.cron}"`)
    // Before the search, so its duplicate checks meet stored addresses in the form they look up.
    console.log('source addresses', await (await tracker(env)).readdressSources().catch((e: unknown) => ({ error: String(e).slice(0, 200) })))
    console.log('news search', await runScheduledSearch(env, roomForLongRun(env), now))
  },
} satisfies ExportedHandler<Env>
