import { stanceOf, type FramedQuestion, type Verb } from '../../shared/framing.ts'
import type { Dates } from '../../shared/dates.ts'
import { neverHeld, type ActKind, type Position, type Role, type Source, type UnreadReason, type Weight } from '../../shared/schema.ts'

export type Standing = Position | 'unknown'

export const STANDINGS: Standing[] = ['aligned', 'lean_aligned', 'mixed', 'lean_against', 'against', 'unknown']

const STANCE_LABEL: Record<Verb | 'mixed', [string, string]> = {
  support: ['Supports', 'Probably supports'],
  oppose: ['Opposes', 'Probably opposes'],
  mixed: ['Mixed', 'Mixed'],
}

export const isLean = (alignment: Position) => alignment === 'lean_aligned' || alignment === 'lean_against'

// What the wording of a position on a question is worked out from.
export type Worded = Pick<FramedQuestion, 'verb' | 'support_label' | 'oppose_label'>

// What editors call this side of the question, such as "Keep the buffer", or null where they gave no name.
function directionLabel(alignment: Position, question: Worded): string | null {
  const stance = stanceOf(alignment, question.verb)
  return stance === 'mixed' ? null : stance === 'support' ? question.support_label : question.oppose_label
}

// A label after another word. A first word in capitals, such as a name in initials, stays as it is.
const afterWord = (label: string) => label.replace(/^\p{Lu}(?=\p{Ll}|\s)/u, (first) => first.toLowerCase())

// One scale for where someone stands and for what one act shows. It names what
// they think of the thing the question is about, so the same alignment reads
// "Supports" on one question and "Opposes" on another, or as editors named it.
export function stanceLabel(alignment: Position, question: Worded): string {
  const named = directionLabel(alignment, question)
  if (named) return isLean(alignment) ? `Probably ${afterWord(named)}` : named
  return STANCE_LABEL[stanceOf(alignment, question.verb)][Number(isLean(alignment))]
}

// The same for a position presumed from who speaks for someone: "Presumed to probably oppose", "Presumed: keep the buffer".
export function presumedStance(alignment: Position, question: Worded): string {
  const stance = stanceOf(alignment, question.verb)
  if (stance === 'mixed') return 'Presumed mixed'
  const named = directionLabel(alignment, question)
  const probably = isLean(alignment) ? 'probably ' : ''
  return named ? `Presumed: ${probably}${afterWord(named)}` : `Presumed to ${probably}${stance}`
}

export const WEIGHT_LABEL: Record<Weight, string> = {
  presumed: 'Presumed',
  passing: 'Passing',
  clear: 'Clear',
  concrete: 'Concrete',
}

export const WEIGHT_HINT: Record<Weight, string> = {
  presumed: 'Presumed: someone else’s account of where they stand, with no words or act of their own. Lists them as a lean until we have a quote.',
  passing: 'Passing: a remark in passing, or about something next to the question. Shows as a signal.',
  clear: 'Clear: says where they stand on this question in plain terms.',
  concrete: 'Concrete: a vote, a signature, a pledge or another use of office. Puts them on the record.',
}

// An act of each kind, as a noun in a sentence.
export const KIND_NOUN: Record<ActKind, string> = {
  says: 'statement',
  commits: 'commitment',
  does: 'action',
}

export const UNREAD_TEXT: Record<UnreadReason, string> = {
  refused: 'The site turned our reader away',
  unreachable: 'The page could not be reached',
  not_an_article: 'The page is not something our reader can read',
  no_text: 'The page gave our reader almost no text, which usually means a paywall',
  model_failed: 'The model did not return a reading',
}

// What having done it is called on a formal-act question that gives no name of its own.
export const DID_IT: Record<Verb, string> = { support: 'Signed on', oppose: 'Came out against it' }

// On a formal-act question the record says whether they did it, so its absence is a known "no".
export type Labelled = Worded & Pick<FramedQuestion, 'kind' | 'act_label'>
export function standingLabel(standing: Standing, question: Labelled): string {
  if (standing === 'unknown') return question.kind === 'formal_act' ? 'Has not' : 'No record yet'
  if (question.kind === 'formal_act' && standing === 'aligned') return question.act_label ?? DID_IT[question.verb]
  return stanceLabel(standing, question)
}

// Whether the label is one editors gave the direction.
const isNamed = (standing: Standing, question: Labelled) => standing !== 'unknown' && !(standing === 'aligned' && question.kind === 'formal_act') && directionLabel(standing, question) !== null

// The label after a person's name: "supports", "mixed", or a name editors gave as it is written, "at “Keep the buffer”".
export function standingAfterName(standing: Standing, question: Labelled): string {
  const label = standingLabel(standing, question)
  return isNamed(standing, question) ? `at “${label}”` : label.toLowerCase()
}

// What goes between the label and the question's title: "Opposes the amendment", "Mixed on the amendment", "Ratified · the amendment", "Keep the buffer · the buffer".
export function beforeTitle(standing: Standing, question: Labelled): string {
  if (standing === 'unknown' || standing === 'mixed') return 'on'
  return (standing === 'aligned' && question.kind === 'formal_act') || isNamed(standing, question) ? '·' : ''
}

type Titled = Labelled & Pick<FramedQuestion, 'title'>
// What follows the label in `standingSentence`, for a line that styles the two apart.
export const titleAfter = (standing: Standing, question: Titled) => [beforeTitle(standing, question), question.title].filter(Boolean).join(' ')

// Where someone stands, in words that need no question beside them.
export const standingSentence = (standing: Standing, question: Titled) => `${standingLabel(standing, question)} ${titleAfter(standing, question)}`

export const STANDING_BG: Record<Standing, string> = {
  aligned: 'bg-support',
  lean_aligned: 'bg-lean-support',
  mixed: 'bg-mixed',
  lean_against: 'bg-lean-oppose',
  against: 'bg-oppose',
  unknown: 'bg-unknown',
}

export const STANDING_COLOR: Record<Standing, string> = {
  aligned: 'var(--color-support)',
  lean_aligned: 'var(--color-lean-support)',
  mixed: 'var(--color-mixed)',
  lean_against: 'var(--color-lean-oppose)',
  against: 'var(--color-oppose)',
  unknown: 'var(--color-unknown)',
}

// Left to right across a chamber: those aligned with the question, the undecided middle, those against.
export const SPECTRUM: Standing[] = ['aligned', 'lean_aligned', 'mixed', 'unknown', 'lean_against', 'against']

export const KIND_LABEL: Record<ActKind, string> = {
  says: 'Statement',
  commits: 'Commitment',
  does: 'Action',
}

// For the forms, where someone has to pick one.
export const KIND_CHOICE: Record<ActKind, string> = {
  says: 'Said it (a statement, interview or post)',
  commits: 'Committed to it (cosponsored, signed, pledged)',
  does: 'Did it (voted, scheduled, ratified)',
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
// Counts of things as phrases, leaving out what there are none of: "2 seats, 1 office".
export const countPhrases = (counts: [number, string, string][]) => counts.filter(([n]) => n > 0).map(([n, one, many]) => plural(n, one, many))

// The sentences below that hold a date are given `formatDate` in the site's date style, from `useDates` or `datesIn`.
type FormatDate = Dates['formatDate']

// An act's date, or that it has not been found yet.
export const DATE_NOT_FOUND = 'Date not found'
export const actDate = (occurredOn: string | null, formatDate: FormatDate) => (occurredOn ? formatDate(occurredOn) : DATE_NOT_FOUND)

// The first date shown for a source. A date from the search results is not
// called a publish date: it may be when the page last changed.
export function publishedLine(source: Pick<Source, 'published_on' | 'published_on_from'>, formatDate: FormatDate): string {
  if (!source.published_on) return 'Publish date not known'
  return `${source.published_on_from === 'search' ? 'Search result dated' : 'Published'} ${formatDate(source.published_on)}`
}

// A source published at least this long ago says how long ago.
const OLD_SOURCE_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

// "8 years ago", or null under OLD_SOURCE_DAYS.
export function timeAgo(publishedOn: string | null, today: string): string | null {
  if (!publishedOn) return null
  const days = Math.floor((Date.parse(today) - Date.parse(publishedOn)) / DAY_MS)
  if (!(days >= OLD_SOURCE_DAYS)) return null
  const [n, unit] = days >= 365 ? [Math.floor(days / 365.25) || 1, 'year'] : [Math.floor(days / 30.44) || 1, 'month']
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`
}

// Who published a source. Nothing where its address already stands in for a headline, or it has none.
export const publicationOf = (source: { title: string | null; url: string | null; publisher: string | null }) => source.publisher ?? (source.title && source.url ? hostOf(source.url) : null)

// What to call a source in a list or a heading.
export const sourceLabel = (source: { title: string | null; url: string | null }) => source.title ?? (source.url ? hostOf(source.url) : 'A document with no public link')

export function hostOf(url: string | null): string {
  try {
    return url ? new URL(url).hostname : 'No link'
  } catch {
    return url ?? 'No link'
  }
}

type Claim = Pick<Role, 'starts_on' | 'ends_on' | 'certainty' | 'contest'>
const CONTEST: Record<NonNullable<Role['contest']>, string> = { primary: 'primary', general: 'general election', runoff: 'runoff', recount: 'recount' }

// Where someone's claim on a seat stands on a day, in a few words. A sitting
// member, a member-elect, the leader in a recount and a challenger are all
// claims; only the dates, the certainty and the contest differ.
export function claimLabel(role: Claim, day: string, formatDate: FormatDate): string {
  const pending = role.contest ? `, ${CONTEST[role.contest]} pending` : ', not settled'
  if (role.ends_on !== null && role.ends_on <= day) {
    return neverHeld(role) ? `no longer in line for the seat since ${formatDate(role.ends_on)}` : `held the seat until ${formatDate(role.ends_on)}`
  }
  if (role.starts_on !== null && role.starts_on > day) {
    const from = formatDate(role.starts_on)
    if (role.certainty === 'certain') return `takes the seat ${from}`
    if (role.certainty === 'likely') return `likely to take the seat ${from}${pending}`
    return role.contest === 'primary' || role.contest === 'general' ? `running in the ${CONTEST[role.contest]}` : `may take the seat ${from}${pending}`
  }
  if (role.certainty === 'likely') return `likely holds the seat${pending}`
  if (role.certainty === 'possible') return `may hold the seat${pending}`
  return role.ends_on ? `holds the seat until ${formatDate(role.ends_on)}` : 'holds the seat'
}

// The same, as the few words that go before a name in a list under a seat.
export function claimTag(role: Claim, day: string, formatDate: FormatDate): string {
  if (role.certainty === 'possible' && role.contest) return CONTEST[role.contest]
  const upcoming = role.starts_on !== null && role.starts_on > day
  const when = upcoming ? `from ${formatDate(role.starts_on!)}` : 'now'
  return role.certainty === 'certain' ? when : `${role.certainty === 'likely' ? 'likely' : 'possibly'} ${when}`
}


// When a seat or office that is not someone's on a day was or will be theirs, or null while it is.
export function spanOf(held: { starts_on: string | null; ends_on: string | null }, day: string, formatDate: FormatDate): string | null {
  if (held.ends_on && held.ends_on <= day) return `${neverHeld(held) ? 'no longer in line since' : 'until'} ${formatDate(held.ends_on)}`
  if (held.starts_on && held.starts_on > day) return `from ${formatDate(held.starts_on)}`
  return null
}
