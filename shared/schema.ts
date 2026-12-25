import { z } from 'zod'
import { definePartyCollection } from 'party-db'

// Where someone stands on a question as the app frames it, "Whether to support …" or
// "Whether to oppose …" (see framing.ts): aligned with it, or against it. Whether
// that is for or against the thing itself depends on the framing.
export const POSITIONS = ['aligned', 'lean_aligned', 'mixed', 'lean_against', 'against'] as const
export const positionSchema = z.enum(POSITIONS)
export type Position = z.infer<typeof positionSchema>

// How much an act binds the person, not where it happened (the source says that).
//   says     words, in any medium
//   commits  a formal, public, revocable commitment: cosponsoring, signing, pledging
//   does     using the office itself: voting, scheduling, ratifying
export const ACT_KINDS = ['says', 'commits', 'does'] as const
export const actKindSchema = z.enum(ACT_KINDS)
export type ActKind = z.infer<typeof actKindSchema>

// Which way one act points on a question. It is four of the five positions:
// an act is aligned, probably aligned (lean_aligned: the words leave it
// uncertain or unclear), mixed, or against. Support for only part of a
// proposal is not one of these: it is read on a smaller step. "lean_against"
// is only ever where a person is listed.
export const DIRECTIONS = ['aligned', 'lean_aligned', 'mixed', 'against'] as const
export const directionSchema = z.enum(DIRECTIONS)
export type Direction = z.infer<typeof directionSchema>

// How much an act counts on the question it is read on.
//   presumed  someone else's account of where they stand, with nothing of their own
//   passing   a remark in passing, or about something next to the question: a signal
//   clear     says where they stand on this question in plain terms
//   concrete  a vote, a signature, a pledge or another use of office
export const WEIGHTS = ['presumed', 'passing', 'clear', 'concrete'] as const
// What a reading of something the person themselves did or said can be.
export const OWN_WEIGHTS = ['passing', 'clear', 'concrete'] as const
// A reading firm enough to say something on a parent question too.
export const carriesUp = (weight: (typeof WEIGHTS)[number]) => weight === 'clear' || weight === 'concrete'
export const weightSchema = z.enum(WEIGHTS)
export type Weight = z.infer<typeof weightSchema>

export const SOURCE_KINDS = ['article', 'press_release', 'official_record', 'transcript', 'social_post'] as const

export const bodySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  jurisdiction: z.string().nullable(),
  description: z.string().nullable(),
  is_demo: z.boolean(),
  sort: z.number(),
  // The day the body next changes over and what it is called from then on.
  next_term_on: z.string().nullable(),
  next_term_label: z.string().nullable(),
})
export type Body = z.infer<typeof bodySchema>

export const deciderSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  sort_name: z.string(),
  // A nickname, a short form, another spelling. The news search matches each as it does the name.
  other_names: z.array(z.string()),
  external_id: z.string().nullable(),
  url: z.string().nullable(),
})
export type Decider = z.infer<typeof deciderSchema>

export const seatSchema = z.object({
  id: z.string(),
  body_id: z.string(),
  chamber: z.string().nullable(),
  region: z.string().nullable(),
  label: z.string(),
  is_voting: z.boolean(),
  next_election_on: z.string().nullable(),
})
export type Seat = z.infer<typeof seatSchema>

// How sure it is that someone holds a seat or an office over its dates. It is
// a fact about the holding, not the person. A seat or office is shown as held
// by its certain or likely holder; possible holders are shown beside them.
export const CERTAINTIES = ['certain', 'likely', 'possible'] as const
export const certaintySchema = z.enum(CERTAINTIES)
export type Certainty = z.infer<typeof certaintySchema>

// A role is one claim on a seat: who, between which dates, and how sure. There
// is no separate kind for a challenger. Someone running for a seat is a possible
// holder from the next term, a member-elect a certain one, and whoever holds
// it today a certain one with no end known.
export const CONTESTS = ['primary', 'general', 'runoff', 'recount'] as const

export const roleSchema = z.object({
  id: z.string(),
  seat_id: z.string(),
  decider_id: z.string(),
  // What the claim still depends on, for one that is not settled.
  contest: z.enum(CONTESTS).nullable(),
  affiliation: z.string().nullable(),
  starts_on: z.string().nullable(),
  ends_on: z.string().nullable(),
  certainty: certaintySchema,
})
export type Role = z.infer<typeof roleSchema>

// Whether an affiliation is a party, which someone can speak for.
export const isParty = (affiliation: string | null): affiliation is string => affiliation !== null && affiliation.trim() !== '' && affiliation.trim().toLowerCase() !== 'independent'

// A named list of people in a body, put together by editors.
export const blocSchema = z.object({
  id: z.string(),
  body_id: z.string(),
  name: z.string(),
})
export type Bloc = z.infer<typeof blocSchema>

export const blocMemberSchema = z.object({
  id: z.string(),
  bloc_id: z.string(),
  decider_id: z.string(),
})
export type BlocMember = z.infer<typeof blocMemberSchema>

// A question a bloc speaks on, and the ones under it. A bloc with none listed speaks on all of them.
export const blocQuestionSchema = z.object({
  id: z.string(),
  bloc_id: z.string(),
  question_id: z.string(),
})
export type BlocQuestion = z.infer<typeof blocQuestionSchema>

// Someone who speaks for a group: a bloc (`bloc_id`), or a party in a body
// (`body_id` and `affiliation`, spelled as `roles.affiliation` has it).
export const groupSpeakerSchema = z.object({
  id: z.string(),
  decider_id: z.string(),
  bloc_id: z.string().nullable(),
  body_id: z.string().nullable(),
  affiliation: z.string().nullable(),
})
export type GroupSpeaker = z.infer<typeof groupSpeakerSchema>

// The colour an editor chose for a party in a body, spelled as `roles.affiliation` has it.
export const partyColorSchema = z.object({
  id: z.string(),
  body_id: z.string(),
  affiliation: z.string(),
  color: z.string().regex(/^#[0-9a-f]{6}$/),
})
export type PartyColor = z.infer<typeof partyColorSchema>

// Whether a dated row holds on a day. A null start is "since before we kept
// track" and a null end is "no end known". The end day itself is excluded, so
// one holder can end on the day the next starts.
export const inEffect = (row: { starts_on: string | null; ends_on: string | null }, day: string) =>
  (row.starts_on === null || row.starts_on <= day) && (row.ends_on === null || day < row.ends_on)

// Whether a claim on a seat or an office makes someone its holder on a day. One who may yet hold it is only possible.
export const holdsOn = (claim: { starts_on: string | null; ends_on: string | null; certainty: Certainty }, day: string) => claim.certainty !== 'possible' && inEffect(claim, day)

// Whether a dated row is still to come on a day. A row can end before it would
// start, as a candidate's claim does when they withdraw; it is not to come once ended.
export const stillAhead = (row: { starts_on: string | null; ends_on: string | null }, day: string) =>
  row.starts_on !== null && row.starts_on > day && (row.ends_on === null || day < row.ends_on)

// Whether a dated row ended before it began, as a candidate's claim does when they withdraw.
export const neverHeld = (row: { starts_on: string | null; ends_on: string | null }) => row.starts_on !== null && row.ends_on !== null && row.ends_on <= row.starts_on

// A key role, such as a committee chair. It outlives its holders.
export const officeSchema = z.object({
  id: z.string(),
  // null is a role held at large: it belongs to its holder in their own right
  // and shows with them in every body they sit in.
  body_id: z.string().nullable(),
  chamber: z.string().nullable(),
  label: z.string(),
  sort: z.number(),
})
export type Office = z.infer<typeof officeSchema>

export const officeHolderSchema = z.object({
  id: z.string(),
  office_id: z.string(),
  decider_id: z.string(),
  starts_on: z.string().nullable(),
  ends_on: z.string().nullable(),
  source_id: z.string().nullable(),
  certainty: certaintySchema,
})
export type OfficeHolder = z.infer<typeof officeHolderSchema>

// Puts a question to a body beyond the one in questions.body_id.
export const questionBodySchema = z.object({
  id: z.string(),
  question_id: z.string(),
  body_id: z.string(),
})
export type QuestionBody = z.infer<typeof questionBodySchema>

// An ask put to whoever holds an office on the day being viewed.
export const questionOfficeSchema = z.object({
  id: z.string(),
  question_id: z.string(),
  office_id: z.string(),
})
export type QuestionOffice = z.infer<typeof questionOfficeSchema>

export const questionSchema = z.object({
  id: z.string(),
  slug: z.string(),
  body_id: z.string(),
  parent_id: z.string().nullable(),
  // 'position' asks where someone stands; 'formal_act' asks whether they did a
  // specific recordable thing (cosponsored, signed, voted), so having no stance
  // there means "has not", not "unknown".
  kind: z.enum(['position', 'formal_act']),
  title: z.string(),
  short_title: z.string(),
  description: z.string().nullable(),
  reference_url: z.string().nullable(),
  chamber: z.string().nullable(),
  is_hot: z.boolean(),
  sort: z.number(),
  // Seats needed to carry the question. null means a simple majority.
  threshold: z.number().int().positive().nullable(),
  act_label: z.string().nullable(),
  // What supporting and opposing the thing in the title are called here, in place of "Supports" and "Opposes".
  support_label: z.string().nullable(),
  oppose_label: z.string().nullable(),
  status: z.enum(['open', 'resolved', 'lapsed']),
  closed_on: z.string().nullable(),
  closed_note: z.string().nullable(),
  // The day a decision is expected, if one is set.
  decides_on: z.string().nullable(),
  // Set while an editor has archived the question: off /questions and out of the news search. Its page still works.
  archived_at: z.string().nullable(),
  // The thing this sub-question is about goes against its parent's, as an
  // amendment that weakens a protection does. It is then asked with the other
  // verb. Never true on a top-level question.
  against_parent: z.boolean(),
})
export type Question = z.infer<typeof questionSchema>

// A question with rows here, or in question_offices, is an ask of those people
// only. One with neither applies to every seat in its body or chamber.
export const questionDeciderSchema = z.object({
  id: z.string(),
  question_id: z.string(),
  decider_id: z.string(),
  role_label: z.string().nullable(),
})
export type QuestionDecider = z.infer<typeof questionDeciderSchema>

// Links a question to a narrower version of it, or to a neighbouring one.
// For a smaller step, `question_id` is the fuller proposal and `related_id`
// the step: supporting the step is not supporting the whole.
export const RELATION_KINDS = ['smaller_step', 'related'] as const
export const questionRelationSchema = z.object({
  id: z.string(),
  question_id: z.string(),
  related_id: z.string(),
  kind: z.enum(RELATION_KINDS),
  sort: z.number(),
})
export type QuestionRelation = z.infer<typeof questionRelationSchema>

// A position editors set by hand. While a row exists the person is listed as
// this, with the reason beside it, and not as their record works out.
export const setPositionSchema = z.object({
  id: z.string(),
  question_id: z.string(),
  decider_id: z.string(),
  alignment: positionSchema,
  reason: z.string(),
  set_at: z.string(),
})
export type SetPosition = z.infer<typeof setPositionSchema>

// Where a source's publish date came from, least sure first: the search
// provider's date for the result, the page's own metadata, or an editor.
export const PUBLISHED_ON_FROM = ['search', 'page', 'editor'] as const
export type PublishedOnFrom = (typeof PUBLISHED_ON_FROM)[number]
// A date found for an article, before any editor has seen it.
export type FoundPublishedOn = { on: string; from: Exclude<PublishedOnFrom, 'editor'> }

// A day that exists, as YYYY-MM-DD: 2026-02-31 is not one.
export const isCalendarDay = (day: string) => z.iso.date().safeParse(day).success

// Before this, a page's metadata date is a placeholder, not when the page was
// published, and an editor's date is a typing mistake.
export const EARLIEST_PUBLISHED = '1991-01-01'
export const isPublishDay = (day: string, today: string) => isCalendarDay(day) && day >= EARLIEST_PUBLISHED && day <= today

// Whether a date from `next` should replace what a source has. An editor's
// word, a date or an empty one, ranks above any automated one.
export const replacesPublishedOn = (next: PublishedOnFrom, current: Pick<Source, 'published_on_from'>) =>
  PUBLISHED_ON_FROM.indexOf(next) > (current.published_on_from === null ? -1 : PUBLISHED_ON_FROM.indexOf(current.published_on_from))

export const sourceSchema = z.object({
  id: z.string(),
  // null for a document that reached us without a public address
  url: z.string().nullable(),
  title: z.string().nullable(),
  publisher: z.string().nullable(),
  published_on: z.string().nullable(),
  // null only while nothing is known. An editor can leave the date empty, which says it is not known and keeps automated dates off it.
  published_on_from: z.enum(PUBLISHED_ON_FROM).nullable(),
  kind: z.enum(SOURCE_KINDS).nullable(),
  archive_url: z.string().nullable(),
  stored_copy: z.string().nullable(),
  created_at: z.string(),
})
export type Source = z.infer<typeof sourceSchema>

export const actSchema = z.object({
  id: z.string(),
  decider_id: z.string(),
  kind: actKindSchema,
  // null until the act's date is found. An undated act does not count toward a position.
  occurred_on: z.string().nullable(),
  body: z.string(),
  // The record of the act itself, as opposed to a source that reports it.
  primary_source_id: z.string().nullable(),
  // Only a commitment can be taken back. Words and uses of office are
  // answered by a later act.
  withdrawn_on: z.string().nullable(),
  created_at: z.string(),
})
export type Act = z.infer<typeof actSchema>

export const reportSchema = z.object({
  id: z.string(),
  source_id: z.string(),
  act_id: z.string(),
  excerpt: z.string().nullable(),
  // The passage of the source the act's words sit in.
  passage: z.string().nullable(),
  created_at: z.string(),
})
export type Report = z.infer<typeof reportSchema>

// The identity everything written with the retired editor token was written as.
// It is an editor who cannot sign in.
export const EDITORS_ID = 'editors'
// The agent the news search reads articles as. What it finds is its review.
export const NEWS_READER_ID = 'news-reader'

// One identity's judgement of what an act shows on a question. Only its author changes it.
export const reviewSchema = z.object({
  id: z.string(),
  reviewer_id: z.string(),
  act_id: z.string(),
  question_id: z.string(),
  // Both null when the reviewer says the act says nothing on this question.
  alignment: directionSchema.nullable(),
  weight: weightSchema.nullable(),
  // The review this one started from, when it was made from someone else's.
  based_on: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
}).refine((r) => (r.alignment === null) === (r.weight === null), 'A review gives both an alignment and a weight, or neither.')
export type Review = z.infer<typeof reviewSchema>

// An editor's decision on what an act shows on a question. It stands over every
// review of the pair, whatever its author's role is later. Only editors can add
// one and nobody changes or removes one, so a row shows that whoever wrote it
// was an editor then. The newest on a pair stands; see `standingAmong`.
export const decisionSchema = z.object({
  id: z.string(),
  act_id: z.string(),
  question_id: z.string(),
  // Both null when the editor decided the act says nothing on this question.
  alignment: directionSchema.nullable(),
  weight: weightSchema.nullable(),
  decided_by: z.string(),
  decided_at: z.string(),
}).refine((d) => (d.alignment === null) === (d.weight === null), 'A decision gives both an alignment and a weight, or neither.')
export type Decision = z.infer<typeof decisionSchema>

// An act an editor has found to be the same real-world act as another. The
// record shows it as the other: its reports there, its reviews counted there.
export const sameActSchema = z.object({
  act_id: z.string(),
  same_as_id: z.string(),
  marked_by: z.string(),
  marked_at: z.string(),
})
export type SameAct = z.infer<typeof sameActSchema>

// What the reviews of an act on a question come to, worked out and never
// stored. Two reviews can average to lean_against, which no review can say.
export type Reading = {
  id: string
  act_id: string
  question_id: string
  alignment: Position
  weight: Weight
  // Set on a reading carried up from a sub-question.
  via_question_id: string | null
}

export const PROPOSAL_ORIGINS = ['reader', 'news_search', 'partner', 'model'] as const

export const UNREAD_REASONS = ['refused', 'unreachable', 'not_an_article', 'no_text', 'model_failed'] as const
export type UnreadReason = (typeof UNREAD_REASONS)[number]

export const proposalSchema = z.object({
  id: z.string(),
  source_id: z.string(),
  origin: z.enum(PROPOSAL_ORIGINS),
  submitted_by: z.string().nullable(),
  status: z.enum(['pending', 'reviewed']),
  // Why a lead's article was not read. null when it was read, or never fetched.
  unread: z.enum(UNREAD_REASONS).nullable(),
  created_at: z.string(),
  reviewed_at: z.string().nullable(),
  reviewed_by: z.string().nullable(),
})
export type Proposal = z.infer<typeof proposalSchema>

// What a proposal put forward: an act, read on one question by whoever sent
// it, or on a search lead, a person the result names and no act.
export const proposalItemSchema = z.object({
  id: z.string(),
  proposal_id: z.string(),
  sort: z.number(),
  decider_id: z.string(),
  question_id: z.string(),
  act_id: z.string().nullable(),
  // On a lead, what the search result said. It is nobody's words.
  excerpt: z.string().nullable(),
})
export type ProposalItem = z.infer<typeof proposalItemSchema>

export const proposalNoteSchema = z.object({
  id: z.string(),
  proposal_id: z.string(),
  proposal_item_id: z.string().nullable(),
  kind: z.enum(['submitter', 'review']),
  body: z.string(),
  created_at: z.string(),
})
export type ProposalNote = z.infer<typeof proposalNoteSchema>

// The text either side of an item's passage in the article it was read from.
export const proposalContextSchema = z.object({
  id: z.string(),
  proposal_id: z.string(),
  proposal_item_id: z.string(),
  before: z.string(),
  after: z.string(),
})
export type ProposalContext = z.infer<typeof proposalContextSchema>

// Someone the article was read for and names, with nothing to record.
export const proposalMentionSchema = z.object({
  id: z.string(),
  proposal_id: z.string(),
  decider_id: z.string(),
  words: z.string(),
})
export type ProposalMention = z.infer<typeof proposalMentionSchema>

// What the archiving pass records about a source in archive_attempts.
export type ArchiveOutcome = 'archived' | 'requested' | 'failed' | 'no_key' | 'gave_up'

// The answer to an editor's POST /api/editor/archive.
export type ArchiveNow =
  | { outcome: 'archived'; archive_url: string }
  | { outcome: Exclude<ArchiveOutcome, 'archived'> | 'no_url'; detail: string | null }
  | { error: string; status: number }

// A link we will put in an href.
export const webAddressSchema = z.url({ protocol: /^https?$/ }).max(2000)
export const isWebAddress = (value: string | null): value is string => value !== null && webAddressSchema.safeParse(value).success

// What the public form may send: one act by one person, read on one question.
export const proposalInputSchema = z.object({
  question_id: z.string().min(1),
  decider_id: z.string().min(1),
  kind: actKindSchema,
  reading: directionSchema,
  quote: z.string().trim().min(10).max(2000),
  source_url: webAddressSchema,
  source_title: z.string().trim().max(300).nullable(),
  occurred_on: z.iso.date().nullable(),
  submitter_note: z.string().trim().max(1000).nullable(),
})
export type ProposalInput = z.infer<typeof proposalInputSchema>

// What the Worker turns into a proposal. Each item is a separate act. An item's
// note is kept in proposal_notes, which only signed-in people read.
export type ProposalDraft = {
  // `canonical` is the address the fetched page gives for itself, already checked by `canonicalAddress`.
  source: { url: string; title: string | null; published?: FoundPublishedOn | null; canonical?: string | null }
  note: string | null
  unread?: UnreadReason
  items: {
    question_id: string
    decider_id: string
    kind: ActKind
    occurred_on: string | null
    // The person's words, or on a lead, what the search result said.
    quote: string
    // null on a lead: a search hit names a person, not a position.
    reading: Direction | null
    weight?: Weight | null
    passage?: string | null
    note?: string | null
    context?: { before: string; after: string }
  }[]
  mentions?: { decider_id: string; words: string }[]
}

// A lead the news search queued without reading its article: it names people and claims nothing.
export const isUnreadLead = (proposal: Pick<Proposal, 'origin'>) => proposal.origin === 'news_search'

// A name as the last part of an address.
export const slugOf = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

// What an act of a kind counts as until someone says otherwise.
export const usualWeight = (kind: ActKind): Weight => (kind === 'says' ? 'clear' : 'concrete')

// Whether a question is still open on a day. A closing date can lie ahead: a
// bill is known to die when its Congress ends.
export const isOpenOn = (question: Pick<Question, 'status' | 'closed_on'>, day: string) =>
  question.status === 'open' || (question.closed_on !== null && question.closed_on > day)

// Site-wide settings, in one row.
export const SITE_ID = 'site'
export const DEFAULT_TIME_ZONE = 'UTC'

export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

// How the site writes dates. `shared/dates.ts` does the writing.
export const DATE_STYLES = ['day_first', 'month_first', 'year_first'] as const
export type DateStyle = (typeof DATE_STYLES)[number]
export const DEFAULT_DATE_STYLE: DateStyle = 'month_first'
// The style on file, or the default for one this code does not know.
export const dateStyleOf = (stored: unknown): DateStyle => DATE_STYLES.find((style) => style === stored) ?? DEFAULT_DATE_STYLE

export const siteSchema = z.object({
  id: z.literal(SITE_ID),
  // An IANA name such as America/New_York. The site's day turns over at midnight there.
  time_zone: z.string().refine(isTimeZone, 'Not a time zone.'),
  // An update is checked with the rest of the stored row, so a style this code does not know must not fail a change of time zone.
  date_style: z.enum(DATE_STYLES).catch(DEFAULT_DATE_STYLE),
})

// The calendar day at a moment in a time zone, as YYYY-MM-DD. A zone this runtime does not know reads as UTC.
export function dayIn(timeZone: string, at: Date = new Date()): string {
  let format = dayFormats.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('en', { timeZone: isTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
    dayFormats.set(timeZone, format)
  }
  const parts = format.formatToParts(at)
  const part = (type: string) => parts.find((p) => p.type === type)!.value
  return `${part('year')}-${part('month')}-${part('day')}`
}
const dayFormats = new Map<string, Intl.DateTimeFormat>()

// The latest calendar day it is anywhere, which is the day at UTC+14. A publisher
// dates a page on its own calendar, which can be ahead of the site's.
export const latestDayAnywhere = (at: Date = new Date()) => dayIn('Pacific/Kiritimati', at)

// Whether evidence is taken on a question on a day. A closed question still takes it: an act found late belongs on the
// record under its own date, and closing only stops the news search. An archived one does not. Closing or archiving a
// question archives everything under it. That is worked out from `root`, the question it sits under or itself, and not
// stored, so reopening brings each one back as it was. worker/question-rules.ts holds the same rule in SQL.
type EvidenceRoot = Pick<Question, 'id' | 'archived_at' | 'status' | 'closed_on'>
export const takesEvidenceOn = (question: Pick<Question, 'id' | 'archived_at'>, root: EvidenceRoot, day: string) =>
  question.archived_at === null && root.archived_at === null && (root.id === question.id || isOpenOn(root, day))
export const takesNoEvidence = (question: Pick<Question, 'id' | 'short_title' | 'archived_at'>, root: Pick<Question, 'id' | 'short_title' | 'archived_at'>) =>
  question.archived_at !== null || root.id === question.id
    ? `"${question.short_title}" is archived, so nothing more is added to its record.`
    : `"${question.short_title}" is under "${root.short_title}", which is ${root.archived_at === null ? 'closed' : 'archived'}, so nothing more is added to its record.`

// The first thing wrong with what was sent, as a refusal names it.
export const issueText = (error: z.ZodError) => `${error.issues[0].path.join('.')}: ${error.issues[0].message}`

// Query parameters that say how a reader arrived and never which page is meant.
// `utm_` is a prefix; the rest are whole names, compared in lower case.
// Google: gclid, gclsrc, dclid, gbraid, wbraid, _ga, _gl. Meta: fbclid, igshid, igsh.
// Microsoft: msclkid. X: twclid, ref_src, ref_url. Many sites: ref. Yandex: yclid. Mailchimp: mc_cid, mc_eid.
// HubSpot: _hsenc, _hsmi, __hstc, __hssc, __hsfp. Marketo: mkt_tok.
const TRACKING_PREFIX = 'utm_'
const TRACKING_PARAMETERS = new Set([
  'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', '_ga', '_gl',
  'fbclid', 'igshid', 'igsh',
  'msclkid',
  'twclid', 'ref', 'ref_src', 'ref_url',
  'yclid',
  'mc_cid', 'mc_eid',
  '_hsenc', '_hsmi', '__hstc', '__hssc', '__hsfp',
  'mkt_tok',
])

function isTracking(parameter: string): boolean {
  const name = (new URLSearchParams(parameter).keys().next().value ?? '').toLowerCase()
  return name.startsWith(TRACKING_PREFIX) || TRACKING_PARAMETERS.has(name)
}

// A source's canonical address, which is its identity: two links to one page
// give the same address, and a source is stored and looked up under nothing
// else. Every caller that stores or compares a source's address goes through here.
//
// `URL` lower-cases the scheme and host, drops a default port and writes an
// empty path as `/`. The fragment and the tracking parameters are removed. All
// other parameters stay, in their order and spelling, because many sites name
// the article in one (`?id=123`). A trailing slash on a longer path stays,
// since `/a` and `/a/` can be different pages. `http` is not made `https`,
// `www.` is not removed and no redirect is followed. An address that does not
// parse as http(s) comes back trimmed.
export function sourceAddress(url: string): string {
  const trimmed = url.trim()
  if (!URL.canParse(trimmed)) return trimmed
  const address = new URL(trimmed)
  if (address.protocol !== 'http:' && address.protocol !== 'https:') return trimmed
  address.hash = ''
  // Not `searchParams.delete`: that writes every kept parameter again in form
  // encoding, so `?12345` becomes `?12345=` and `%20` becomes `+`.
  address.search = address.search
    .slice(1)
    .split('&')
    .filter((parameter) => !isTracking(parameter))
    .join('&')
  return address.href
}

const siteOf = (host: string) => host.replace(/^www\./, '')

// The address a page gives for itself (`rel="canonical"`, or `og:url`), as the
// source's address, or null when it is not to be believed: it must be an
// http(s) address on the site the page was asked for at, or on a subdomain or
// parent domain of it, and must not be the home page of an inner page. A page
// at `/` that a parameter names (`/?p=123`) is an inner page.
export function canonicalAddress(pageUrl: string, stated: string | null | undefined): string | null {
  if (!stated?.trim() || !URL.canParse(pageUrl) || !URL.canParse(stated.trim(), pageUrl)) return null
  const page = new URL(pageUrl)
  const canonical = new URL(stated.trim(), pageUrl)
  if (canonical.protocol !== 'http:' && canonical.protocol !== 'https:') return null
  const [from, to] = [siteOf(page.hostname), siteOf(canonical.hostname)]
  if (from !== to && !from.endsWith(`.${to}`) && !to.endsWith(`.${from}`)) return null
  const address = new URL(sourceAddress(canonical.href))
  const isHome = (at: URL) => at.pathname === '/' && at.search === ''
  if (isHome(address) && !isHome(new URL(sourceAddress(page.href)))) return null
  return address.href
}

// Someone who has signed in. The id is their sign-in account's id; their email
// address is kept with that account and never here, since this table is public.
// An agent signs itself up through the MCP endpoint; a person signs in with an emailed code.
export const PERSON_KINDS = ['person', 'agent'] as const
// Better Auth's admin plugin holds the role; this is the public copy of it.
export const ACCOUNT_ROLES = ['member', 'editor'] as const
export type AccountRole = (typeof ACCOUNT_ROLES)[number]
export const personSchema = z.object({
  id: z.string(),
  kind: z.enum(PERSON_KINDS),
  display_name: z.string().nullable(),
  role: z.enum(ACCOUNT_ROLES),
  deactivated_at: z.string().nullable(),
  // Their reviews written up to this time do not count, nor any of theirs while they are deactivated since then. See `stoppedWork`.
  reviews_stopped_at: z.string().nullable(),
})
export type Person = z.infer<typeof personSchema>

// Sent to editors only, from Better Auth's tables.
export type AccountDates = { joined: string; last_seen: string | null }

// A deactivated account's name is not shown to the public. The editors' retired shared identity is deactivated and keeps its name.
export const nameHidden = (person: Pick<Person, 'id' | 'deactivated_at'>) => person.deactivated_at != null && person.id !== EDITORS_ID

export const displayNameSchema = z.string().trim().min(1).max(60)

// How long a sign-in code sent by email works.
export const SIGN_IN_CODE_MINUTES = 5

export const commentSchema = z.object({
  id: z.string(),
  thread_id: z.string(),
  // Shown under this person's display_name.
  person_id: z.string(),
  body: z.string(),
  created_at: z.string(),
})
export type Comment = z.infer<typeof commentSchema>

export const commentInputSchema = z.object({
  question_id: z.string().min(1),
  decider_id: z.string().min(1),
  body: z.string().trim().min(1).max(2000),
  // Saved as the person's name with their first comment. Ignored once they have one.
  display_name: displayNameSchema.optional(),
})
export type CommentInput = z.infer<typeof commentInputSchema>

// Every signed-in person has a uid in the room, so 'authed' means anyone signed
// in. What only editors may do names the role.
const editors = { roles: ['editor'] } as const
const editorWrites = { read: 'public', insert: editors, update: editors, delete: editors } as const
// For what only signed-in people read about a proposal: they review, so they see what an editor sees.
const reviewerReads = { ...editorWrites, read: 'authed' } as const

export const publicCollections = [
  definePartyCollection({ name: 'bodies', key: 'id', schema: bodySchema, access: editorWrites }),
  definePartyCollection({ name: 'deciders', key: 'id', schema: deciderSchema, access: editorWrites }),
  definePartyCollection({ name: 'seats', key: 'id', schema: seatSchema, access: editorWrites }),
  definePartyCollection({ name: 'roles', key: 'id', schema: roleSchema, access: editorWrites }),
  definePartyCollection({ name: 'questions', key: 'id', schema: questionSchema, access: editorWrites }),
  definePartyCollection({ name: 'question_deciders', key: 'id', schema: questionDeciderSchema, access: editorWrites }),
  definePartyCollection({ name: 'question_bodies', key: 'id', schema: questionBodySchema, access: editorWrites }),
  definePartyCollection({ name: 'offices', key: 'id', schema: officeSchema, access: editorWrites }),
  definePartyCollection({ name: 'office_holders', key: 'id', schema: officeHolderSchema, access: editorWrites }),
  definePartyCollection({ name: 'question_offices', key: 'id', schema: questionOfficeSchema, access: editorWrites }),
  definePartyCollection({ name: 'question_relations', key: 'id', schema: questionRelationSchema, access: editorWrites }),
  definePartyCollection({ name: 'set_positions', key: 'id', schema: setPositionSchema, access: editorWrites }),
  definePartyCollection({ name: 'sources', key: 'id', schema: sourceSchema, access: editorWrites }),
  definePartyCollection({ name: 'acts', key: 'id', schema: actSchema, access: editorWrites }),
  definePartyCollection({ name: 'reports', key: 'id', schema: reportSchema, access: editorWrites }),
  // Only a review's author writes it. An editor who disagrees makes their own.
  definePartyCollection({ name: 'reviews', key: 'id', schema: reviewSchema, ownerColumn: 'reviewer_id', access: { read: 'public', insert: 'owner', update: 'owner', delete: 'owner' } }),
  // Added by editors and never changed or removed: a later decision is a new row. The room sets `decided_by` and `decided_at` itself; see `SignedWrites`.
  definePartyCollection({ name: 'decisions', key: 'id', schema: decisionSchema, access: { read: 'public', insert: editors } }),
  definePartyCollection({ name: 'same_acts', key: 'act_id', schema: sameActSchema, access: editorWrites }),
  definePartyCollection({ name: 'blocs', key: 'id', schema: blocSchema, access: editorWrites }),
  definePartyCollection({ name: 'bloc_members', key: 'id', schema: blocMemberSchema, access: editorWrites }),
  definePartyCollection({ name: 'bloc_questions', key: 'id', schema: blocQuestionSchema, access: editorWrites }),
  definePartyCollection({ name: 'group_speakers', key: 'id', schema: groupSpeakerSchema, access: editorWrites }),
  definePartyCollection({ name: 'party_colors', key: 'id', schema: partyColorSchema, access: editorWrites }),
] as const

// Unreviewed proposals are public. Add no column here that only an editor
// should read; that belongs in proposal_notes.
//
// Both are sliced so a browser loads them only when a page asks: readers, whose
// pages show no proposals, download none, and the editor's unfiltered queries
// load the whole table. The slice columns never change on a row, which party-db
// requires; `status` does, so it cannot be one.
export const proposalsCollection = definePartyCollection({ name: 'proposals', key: 'id', schema: proposalSchema, sliceBy: 'source_id', access: editorWrites })
export const proposalItemsCollection = definePartyCollection({
  name: 'proposal_items',
  key: 'id',
  schema: proposalItemSchema,
  sliceBy: 'proposal_id',
  access: editorWrites,
})

export const proposalNotesCollection = definePartyCollection({
  name: 'proposal_notes',
  key: 'id',
  schema: proposalNoteSchema,
  access: reviewerReads,
})

// Sliced by thread, so a reader loads and hears only the threads they have open.
// Signed-in readers post through the Worker, which stamps and validates the
// row; editors may delete.
export const commentsCollection = definePartyCollection({
  name: 'comments',
  key: 'id',
  schema: commentSchema,
  sliceBy: 'thread_id',
  access: { read: 'public', delete: editors },
})

// Only the Worker writes people: a row when someone first signs in, and their
// display name. Nobody, editors included, writes one through the room.
export const peopleCollection = definePartyCollection({ name: 'people', key: 'id', schema: personSchema, access: { read: 'public' } })

// The migration adds the one row. Editors change it; nobody adds or removes one.
export const siteCollection = definePartyCollection({ name: 'site', key: 'id', schema: siteSchema, access: { read: 'public', update: editors } })

export const proposalContextsCollection = definePartyCollection({ name: 'proposal_contexts', key: 'id', schema: proposalContextSchema, access: reviewerReads })
export const proposalMentionsCollection = definePartyCollection({ name: 'proposal_mentions', key: 'id', schema: proposalMentionSchema, access: reviewerReads })

export const allCollections = [
  ...publicCollections,
  proposalsCollection,
  proposalItemsCollection,
  proposalNotesCollection,
  proposalContextsCollection,
  proposalMentionsCollection,
  commentsCollection,
  peopleCollection,
  siteCollection,
] as const

export const pairId = (questionId: string, deciderId: string) => `${questionId}:${deciderId}`
export function pairOf(pair: string) {
  const split = pair.indexOf(':')
  return { questionId: pair.slice(0, split), deciderId: pair.slice(split + 1) }
}
