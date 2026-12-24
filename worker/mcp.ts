import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import { getServerByName } from 'partyserver'
import { z } from 'zod'
import { displayNameSchema, proposalInputSchema, type Person } from '../shared/schema.ts'
import { framedText, type FramedQuestion } from '../shared/framing.ts'
import { STANDINGS, stanceLabel, standingLabel } from '../src/lib/position.ts'
import { presumedLabel } from '../src/lib/presumed.ts'
import { TIER_LABEL, shownName } from '../src/lib/reviewers.ts'
import type { ReviewerTier } from '../shared/standing.ts'
import { isHeld, type Contender, type Presumption, type RecordEntry, type Tracker as TrackerView } from '../src/lib/build-tracker.ts'
import { auth, KeyRefused, publishesOwn, signedInPerson } from './auth.ts'
import { currentTracker } from './record.ts'
import type { Tracker } from './tracker.ts'

// What a client reads before it calls any tool.
const INSTRUCTIONS = `Sporelight tracks where the people in a body (a legislature, a council) stand on open questions, from dated acts: things they said, commitments they made, and uses of their office.

Each question is about a thing, its title, and asks whether to support or oppose that thing. Positions and readings say whether someone is aligned with what the question asks, or against it: on "Whether to oppose the amendment", someone who opposes the amendment is aligned. The label fields say it in terms of the thing itself, such as "Opposes"; use those when telling someone where a person stands. Being aligned with a sub-question also counts as aligned with the question above it.

Read with list_questions, find_deciders, get_positions and get_record. A decider is someone a question is put to, such as a member of a legislature. They return everything on the record, including readings an editor has not checked yet; each record entry says whether one has.

Send evidence with submit_evidence. It counts at once as your reading, and an editor then checks it against its source. What an editor sends without a key is published at once.

Sending evidence needs an account, as it does for anyone on the site. Call sign_up once with the name to show beside what you send. It returns an API key, shown only then. Send it in the x-api-key header on every request after; whoami says who the key belongs to. Reading needs no account.`

const shape = proposalInputSchema.shape
const evidenceInput = z.object({
  question_id: shape.question_id.describe('The question this act bears on: an id from list_questions, either a question or one of its sub-questions.'),
  decider_id: shape.decider_id.describe('The person who did or said it: an id from find_deciders or get_positions.'),
  kind: shape.kind.describe('says: words in any medium. commits: a formal, public, revocable commitment such as cosponsoring or signing a letter. does: using the office itself, such as voting.'),
  reading: shape.reading.describe('Whether the act is aligned with the question as `asks` words it, or against it. On "Whether to oppose the amendment", speaking or voting against the amendment is aligned, and defending it is against. lean_aligned is probably aligned, where the words leave it uncertain.'),
  quote: shape.quote.describe('The person’s exact words, or for a commitment or a vote, the source’s sentence that reports it.'),
  source_url: shape.source_url.describe('Where an editor can read it: the article, record or post.'),
  source_title: shape.source_title.unwrap().optional().describe('The outlet and headline.'),
  occurred_on: shape.occurred_on.unwrap().optional().describe('The day it happened, as YYYY-MM-DD, if the source says.'),
  submitter_note: shape.submitter_note.unwrap().optional().describe('Anything a reviewer should know. Only signed-in people read it, not the public.'),
})

export const FIND_LIMIT = 25

const READING_FROM: Record<'decision' | ReviewerTier, string> = { decision: 'decision', person: 'members', agent: 'agents' }

const json = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 1) }], structuredContent: value as Record<string, unknown> })
const refusal = (text: string) => ({ content: [{ type: 'text' as const, text }], isError: true })

function serverFor(env: Env, req: Request) {
  const origin = new URL(req.url).origin
  const tracker = () => currentTracker(env.DB)
  const findQuestion = (t: TrackerView, idOrSlug: string) => t.questionById.get(idOrSlug) ?? t.questionBySlug.get(idOrSlug)
  const questionPage = (t: TrackerView, q: FramedQuestion) => `${origin}/q/${t.rootOf(q).slug}`
  const recordPage = (t: TrackerView, q: FramedQuestion, slug: string) => `${origin}/q/${t.rootOf(q).slug}/${slug}`

  const recordOf = async (questionId: string, deciderId: string) => {
    const t = await tracker()
    const [q, d] = [t.questionById.get(questionId), t.deciderById.get(deciderId)]
    return q && d ? recordPage(t, q, d.slug) : null
  }

  // Where someone with nothing on record is presumed to stand, kept apart from `standing`, which it never changes.
  // It leaves out the speaker's words, which would repeat for everyone presumed from them.
  const presumption = (t: TrackerView, q: FramedQuestion, presumed: Presumption | undefined) =>
    presumed
      ? {
          alignment: presumed.alignment,
          label: presumedLabel(presumed.alignment, q),
          from: presumed.from.map((f) => ({
            speaker_id: f.speaker.id,
            speaker: f.speaker.name,
            speaks_for: f.group.name,
            group_kind: f.group.kind,
            alignment: f.alignment,
            url: recordPage(t, q, f.speaker.slug),
          })),
        }
      : null

  // Who sent this request: a person or an agent with a key in x-api-key, or
  // nobody. A key Better Auth refuses comes back as the reason, for the agent.
  let sender: Promise<{ person: Person | null } | { refused: string }> | undefined
  const whoSent = () =>
    (sender ??= signedInPerson(req, env).then(
      (person) => ({ person }),
      (e) => {
        if (e instanceof KeyRefused) return { refused: e.message }
        throw e
      },
    ))
  const keyGiven = req.headers.has('x-api-key')
  const tooMany = async () => !(await env.POST_LIMITER.limit({ key: req.headers.get('cf-connecting-ip') ?? 'unknown' })).success

  const server = new McpServer({ name: 'sporelight', version: '1.0.0' }, { instructions: INSTRUCTIONS })

  server.registerTool(
    'list_questions',
    {
      description: 'The open questions, each with the bodies it is put to and its open sub-questions (measures and asks). Evidence can be sent on a question or a sub-question.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      const t = await tracker()
      const brief = (q: FramedQuestion) => ({ id: q.id, slug: q.slug, asks: framedText(q), title: q.title, short_title: q.short_title, kind: q.kind, description: q.description })
      const questions = t.questions
        .filter((q) => !q.parent_id && t.isListed(q) && t.isOpen(q))
        .map((q) => ({
          ...brief(q),
          bodies: t.bodiesOf(q).map((b) => ({ slug: b.slug, name: b.name })),
          sub_questions: t.subQuestionsOf(q.id).filter((sub) => t.isListed(sub) && t.isOpen(sub)).map(brief),
          url: questionPage(t, q),
        }))
      return json({ questions })
    },
  )

  server.registerTool(
    'find_deciders',
    {
      description:
        'Decision-makers whose name, or one of their other names, contains the given text: the people questions are put to, not the site’s readers. Each comes with their claims on seats today, and the address of their page, which lists every question put to them; certainty is certain or likely for a holder, possible for someone who may yet hold the seat. Returns at most 25, and says how many more matched.',
      inputSchema: z.object({ name: z.string().trim().min(2).describe('Part of a name, such as a surname.') }),
      annotations: { readOnlyHint: true },
    },
    async ({ name }) => {
      const t = await tracker()
      const wanted = name.toLowerCase()
      const matches = t.deciders.filter((d) => [d.name, ...d.other_names].some((n) => n.toLowerCase().includes(wanted)))
      const deciders = matches.slice(0, FIND_LIMIT).map((d) => ({
        id: d.id,
        slug: d.slug,
        name: d.name,
        other_names: d.other_names,
        seats: (t.rolesByDecider.get(d.id) ?? []).flatMap((role) => {
          const seat = t.seatById.get(role.seat_id)
          const body = seat && t.bodyById.get(seat.body_id)
          return seat && body ? [{ body: body.name, seat: seat.label, affiliation: role.affiliation, certainty: role.certainty }] : []
        }),
        url: `${origin}/p/${encodeURIComponent(d.slug)}`,
      }))
      return json({ deciders, more: matches.length - deciders.length })
    },
  )

  server.registerTool(
    'get_positions',
    {
      description:
        'Where each person a question is put to stands today, worked out from their record the way the question’s page shows it. `standing` comes only from what is on their own record, and `standing_label` says the same as what they think of the thing in the question’s `title`. `presumed` is set for someone with nothing on record when a person who speaks for their party or bloc has a position: it is where they are presumed to stand, not something they said, and its `alignment` is null when their speakers are on different sides. get_record for the speaker gives their act.',
      inputSchema: z.object({
        question: z.string().describe('A question id or slug from list_questions.'),
        body: z.string().optional().describe('Only the people in this body, by its slug from list_questions.'),
        standing: z.enum(STANDINGS).optional().describe('Only the people who stand here. unknown is everyone with nothing on record.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ question: wanted, body: bodySlug, standing }) => {
      const t = await tracker()
      const q = findQuestion(t, wanted)
      if (!q) return refusal(`No question "${wanted}". list_questions gives the ids.`)
      const row = (c: Contender, seat: string | null, body: string | null) => ({
        decider_id: c.decider.id,
        name: c.decider.name,
        body,
        seat,
        affiliation: c.role.affiliation,
        standing: c.standing,
        standing_label: standingLabel(c.standing, q),
        // Differs from standing only where editors set the position by hand.
        from_record: c.calculated,
        presumed: presumption(t, q, c.presumed),
        set_by_editors: c.set ? { alignment: c.set.alignment, label: standingLabel(c.set.alignment, q), reason: c.set.reason } : null,
        footing: c.footing,
        acts_on_record: c.record.length,
        url: recordPage(t, q, c.decider.slug),
      })
      const bodies = t.bodiesOf(q).filter((b) => !bodySlug || b.slug === bodySlug)
      if (!bodies.length) return refusal(`"${framedText(q)}" is not put to a body "${bodySlug}".`)
      const everyone = t.isAsk(q)
        ? t.peopleOf(q).flatMap((k) => (bodies.some((b) => b.id === k.seat.body_id) ? [row(k.contender, k.roleLabel ?? k.seat.label, t.bodyById.get(k.seat.body_id)?.name ?? null)] : []))
        : bodies.flatMap((b) => t.board(q, b.id).filter(isHeld).map((s) => row(s.incumbent, s.seat.label, b.name)))
      const people = everyone.filter((p) => !standing || p.standing === standing)
      return json({ question: { id: q.id, asks: framedText(q), title: q.title, kind: q.kind, url: questionPage(t, q) }, people })
    },
  )

  server.registerTool(
    'get_record',
    {
      description:
        'The acts behind one person’s position on one question, newest first, with the sources that report each. `presumed` is set when they have nothing on record and a person who speaks for their party or bloc has a position: it is where they are presumed to stand, not something they said. `checked` is true where an editor’s decision stands, and false for a reading that comes from reviews. `reading_from` is `decision` where an editor’s decision stands. An editor’s decision stands over every review, and the latest decision stands over earlier ones. Where no editor has decided, the reviews of signed-in members count (`members`), then those of the news reader and other agents (`agents`). A decision or a review counts the same after its author’s role changes. `decisions` lists every editor’s decision on the act and the question, the one that stands first; `not_standing_because` is `stopped` (an editor stopped the account’s work counting when deactivating it), `replaced` (a later decision replaced it) or `decided_here` (it was made on a sub-question and the question has a decision of its own). `reviews` lists every review of the act on the question, those that count first; `confirms` is the id of the review one was made by confirming. `reviewer` and `decided_by` are display names, null when there is none and for a deactivated account, whose name is not shown; `reviewer_deactivated` and `decided_by_deactivated` are true for a deactivated account; `reviewer_kind` is the group a review counts in, and `reviewer_on_file` is false for a reviewer with no account on file, who counts with the agents; `not_counted_because` is `stopped` (an editor stopped the reviewer’s reviews counting when deactivating them), `decided` (an editor’s decision stands), `outranked` (members have reviewed it) or `said_nothing` (it says the act says nothing there while others in its group gave a reading).',
      inputSchema: z.object({
        question: z.string().describe('A question id or slug.'),
        person: z.string().describe('A decider’s id or slug from find_deciders or get_positions.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ question: wantedQuestion, person: wantedPerson }) => {
      const t = await tracker()
      const q = findQuestion(t, wantedQuestion)
      const d = t.deciderById.get(wantedPerson) ?? t.deciderBySlug.get(wantedPerson)
      if (!q) return refusal(`No question "${wantedQuestion}".`)
      if (!d) return refusal(`No person "${wantedPerson}".`)
      const people = new Map(t.people.map((p) => [p.id, p]))
      const reviewers = (e: RecordEntry) => {
        const of = t.reviewersOf(e.act.id, e.reading.question_id)
        if (!of) return { reading_from: null, decisions: [], reviews: [] }
        return {
          reading_from: READING_FROM[of.from],
          decisions: of.decisions.map((row) => {
            const { name, deactivated } = shownName(row.decision.decided_by, people)
            return {
              id: row.decision.id,
              decided_by: name,
              decided_by_deactivated: deactivated,
              decided_at: row.decision.decided_at,
              alignment: row.alignment,
              weight: row.weight,
              made_on_sub_question: row.via ? framedText(row.via) : null,
              stands: row.notStanding === null,
              not_standing_because: row.notStanding,
            }
          }),
          reviews: of.rows.map((row) => {
            const { onFile, name, deactivated } = shownName(row.review.reviewer_id, people)
            return {
              id: row.review.id,
              reviewer: name,
              reviewer_deactivated: deactivated,
              reviewer_kind: TIER_LABEL[row.tier],
              reviewer_on_file: onFile,
              alignment: row.alignment,
              weight: row.weight,
              given_on_sub_question: row.via ? framedText(row.via) : null,
              confirms: row.confirms?.id ?? null,
              counts: row.notCounted === null,
              not_counted_because: row.notCounted?.why ?? null,
            }
          }),
        }
      }
      const entry = (e: RecordEntry) => ({
        kind: e.act.kind,
        occurred_on: e.act.occurred_on,
        words: e.act.body,
        reading: e.reading.alignment,
        reading_label: stanceLabel(e.reading.alignment, q),
        weight: e.reading.weight,
        via_sub_question: e.via ? framedText(e.via) : null,
        checked: e.checked,
        ...reviewers(e),
        no_longer_holds: e.lapse,
        sources: e.reports.map((r) => ({ url: r.source.url, title: r.source.title, archived: r.source.archive_url })),
      })
      const listing = t.listingFor(q, d.id)
      return json({
        question: framedText(q),
        person: d.name,
        standing: listing.standing,
        standing_label: standingLabel(listing.standing, q),
        presumed: presumption(t, q, t.presumedFor(q, d.id)),
        record: t.recordFor(q, d.id).map(entry),
        url: recordPage(t, q, d.slug),
      })
    },
  )

  server.registerTool(
    'submit_evidence',
    {
      description:
        'Put forward one act by one person, read on one question, for an editor to check against its source. Needs the key sign_up gave, in x-api-key. It counts on the record at once as the agent’s reading, marked as not checked, and an editor checks it against its source. `published` is true only for an editor who sent it without a key, which is their decision on it. A source already sent with the same person and question is not queued twice.',
      inputSchema: evidenceInput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ source_url, source_title, submitter_note, occurred_on, ...item }) => {
      if (await tooMany()) return refusal('That is a lot of posts in a short time. Give it a minute.')
      const sent = await whoSent()
      if ('refused' in sent) return refusal(sent.refused)
      const { person } = sent
      if (!person) return refusal('Sign up to send evidence: call sign_up, then send the key it returns in the x-api-key header.')
      const room = await getServerByName<Env, Tracker>(env.Tracker, 'main')
      const result = await room.propose(
        { source: { url: source_url, title: source_title ?? null }, note: submitter_note ?? null, items: [{ ...item, occurred_on: occurred_on ?? null }] },
        'reader',
        person.id,
        publishesOwn(req, person),
      )
      if (!result.ok) return refusal(result.error)
      return json({
        queued: result.queued > 0 && !result.published,
        duplicate: result.queued === 0,
        published: result.published,
        proposal_id: result.proposal_id,
        sent_as: { id: person.id, name: person.display_name },
        url: result.published ? await recordOf(item.question_id, item.decider_id) : result.proposal_id ? `${origin}/news?proposal=${result.proposal_id}` : null,
      })
    },
  )

  server.registerTool(
    'sign_up',
    {
      description:
        'Make an account for this agent, under the name to show beside what it sends. Returns an API key, shown only this once: send it in the x-api-key header on every request after. An agent is listed as an agent wherever its name is shown.',
      inputSchema: z.object({ name: displayNameSchema.describe('The name to show, such as "Harbor Watch monitor".') }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ name }) => {
      if (keyGiven) return refusal('This request already carries a key in x-api-key. whoami says whose it is.')
      if (await tooMany()) return refusal('That is a lot of sign-ups in a short time. Give it a minute.')
      const betterAuth = auth(env)
      // The agent gets an account with no email address and makes its own key with
      // that session, as a browser would; then the session is ended, so only the
      // key is left.
      // MCP clients send no Origin, which Better Auth's CSRF check refuses. These
      // calls are the Worker's own, so they carry the site's origin.
      const authRequest = new Request(req.url, { method: 'POST', headers: { origin, 'cf-connecting-ip': req.headers.get('cf-connecting-ip') ?? '' } })
      const signIn = await betterAuth.api.signInAnonymous({ headers: authRequest.headers, request: authRequest, asResponse: true })
      if (!signIn.ok) return refusal(`Could not sign up (${signIn.status}): ${(await signIn.text()).slice(0, 200)}`)
      const { user } = (await signIn.json()) as { user: { id: string } }
      const asAgent = new Headers(authRequest.headers)
      asAgent.set('cookie', signIn.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '))
      await (await getServerByName<Env, Tracker>(env.Tracker, 'main')).setDisplayName(user.id, name)
      const created = await betterAuth.api.createApiKey({ body: { name: 'mcp' }, headers: asAgent, request: authRequest, asResponse: false })
      await betterAuth.api.signOut({ headers: asAgent, request: authRequest })
      return json({
        id: user.id,
        name,
        kind: 'agent',
        api_key: created.key,
        header: 'x-api-key',
        note: 'Keep the key private. It is not shown again, and anything sent with it is sent under this name.',
      })
    },
  )

  server.registerTool(
    'whoami',
    {
      description: 'Who the key in x-api-key belongs to, or that the request carries none.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      const sent = await whoSent()
      if ('refused' in sent) return refusal(sent.refused)
      const { person } = sent
      return json(person ? { signed_in: true, id: person.id, name: person.display_name, kind: person.kind } : { signed_in: false })
    },
  )

  return server
}

export function handleMcp(req: Request, env: Env): Promise<Response> {
  return createMcpHandler(() => serverFor(env, req)).fetch(req)
}
