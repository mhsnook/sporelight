import { EDITORS_ID, NEWS_READER_ID, nameHidden, type Person, type Review } from '../../shared/schema.ts'
import type { FramedQuestion } from '../../shared/framing.ts'
import type { ReviewerTier } from '../../shared/standing.ts'
import type { DecisionRow, NotCounted, NotStanding, ReviewerRow, Reviewers, Sender } from './build-tracker.ts'
import { WEIGHT_LABEL, plural, stanceLabel } from './position.ts'

export type ReviewerPerson = Pick<Person, 'id' | 'display_name' | 'deactivated_at'>

// What a review says, as the review forms word it.
export const answersLabel = (r: Pick<Review, 'alignment' | 'weight'>, question: Pick<FramedQuestion, 'verb'>) => (r.alignment && r.weight ? `${stanceLabel(r.alignment, question)} · ${WEIGHT_LABEL[r.weight]}` : 'says nothing on this question')

// One reviewer, then several, in each tier.
const NOUN: Record<ReviewerTier, [string, string]> = {
  person: ['a member', 'members'],
  agent: ['an agent', 'agents'],
}

// What a reviewer is, beside their name. Agents include anyone with no row on file, who counts in the lowest tier.
export const TIER_LABEL: Record<ReviewerTier, string> = { person: 'member', agent: 'agent' }

const counting = (reviewers: Reviewers) => reviewers.rows.filter((r) => r.notCounted === null)
const standing = (reviewers: Reviewers) => reviewers.decisions.filter((d) => d.notStanding === null)
// One reviewer's support on two sub-questions can both count on the parent, so rows are not reviewers.
const reviewerIds = (rows: ReviewerRow[]) => [...new Set(rows.map((r) => r.review.reviewer_id))]
const deciderIds = (reviewers: Reviewers) => [...new Set(standing(reviewers).map((d) => d.decision.decided_by))]
const onlyReviewer = (reviewers: Reviewers) => {
  const ids = reviewerIds(counting(reviewers))
  return ids.length === 1 ? ids[0] : null
}

// The short line on an act: whose word its reading is, and how many reviews of it do not count.
export function reviewedByLine(reviewers: Reviewers): string {
  const others = reviewers.rows.length - counting(reviewers).length
  const notCounted = others > 0 ? ` · ${reviewers.from === 'decision' ? plural(others, 'review', 'reviews') : `${others} more`} not counted` : ''
  if (reviewers.from === 'decision') {
    const deciders = deciderIds(reviewers)
    return `Checked by ${deciders.length > 1 ? `${deciders.length} editors` : deciders[0] === EDITORS_ID ? 'the editors' : 'an editor'}${notCounted}`
  }
  const only = onlyReviewer(reviewers)
  const [one, many] = NOUN[reviewers.from]
  return `Reviewed by ${only === NEWS_READER_ID ? 'the news reader' : only ? one : `${reviewerIds(counting(reviewers)).length} ${many}`}${notCounted}`
}

// Whose reviews, for one reviewer and for several.
const OWNER: Record<ReviewerTier, [string, string]> = { person: ['a member’s', 'the members’'], agent: ['an agent’s', 'the agents’'] }

// Opens the list: whose word the reading is, and why theirs.
export function readingFromLine(reviewers: Reviewers): string {
  if (reviewers.from === 'decision') {
    const made = standing(reviewers)
    if (made.length > 1) return `The reading shown comes from editors’ decisions on ${made.length} sub-questions, averaged.`
    return `The reading shown is ${made[0].decision.decided_by === EDITORS_ID ? 'the editors’' : 'an editor’s'} decision${made[0].via ? ` on ${made[0].via.short_title}` : ''}. It stands over every review.`
  }
  const only = onlyReviewer(reviewers)
  const whose = only === NEWS_READER_ID ? 'the news reader’s' : OWNER[reviewers.from][only ? 0 : 1]
  const what = counting(reviewers).length === 1 ? `${whose} review` : `${whose} reviews, averaged`
  // A decision listed under a reading that comes from reviews can only be there because it was stopped.
  const stoppedDecision = reviewers.decisions.length > 0
  if (reviewers.from === 'person') return `${stoppedDecision ? 'No editor’s decision counts here' : 'No editor has decided this yet'}, so the reading shown comes from ${what}.`
  const stoppedAbove = stoppedDecision || reviewers.rows.some((r) => r.tier === 'person')
  return `${stoppedAbove ? 'No editor’s decision or member’s review counts here' : 'No editor has decided this and no member has reviewed it yet'}, so the reading shown comes from ${what}.`
}

export const ORDER_NOTE =
  'An editor’s decision stands over every review, and the latest decision stands over earlier ones. Where no editor has decided, the reviews of signed-in members count, then those of the news reader and other agents. A decision or a review counts the same after its author’s role changes.'

const STOPPED_LINE = 'Stopped counting when an editor deactivated this account.'

export function notCountedLine(notCounted: NotCounted): string {
  if (notCounted.why === 'stopped') return STOPPED_LINE
  if (notCounted.why === 'said_nothing') return 'Says the act says nothing on this question. Others in the same group gave a reading, so this review is left out of their average.'
  if (notCounted.why === 'decided') return 'Does not count while an editor’s decision stands.'
  return 'Does not count while members have reviewed it.'
}

export function notStandingLine(notStanding: NotStanding): string {
  if (notStanding === 'stopped') return STOPPED_LINE
  if (notStanding === 'replaced') return 'Replaced by a later decision.'
  return 'Made on a sub-question. A decision made on this question stands over it.'
}

// A person's name as a list shows it: null for someone who has not chosen one, for a deactivated account, whose name is not shown, and for an id with no row on file.
export function shownName(personId: string, people: ReadonlyMap<string, ReviewerPerson>): { onFile: boolean; name: string | null; deactivated: boolean } {
  const person = people.get(personId)
  const deactivated = person !== undefined && nameHidden(person)
  return { onFile: person !== undefined, name: deactivated ? null : (person?.display_name ?? null), deactivated }
}

// Who put a report forward, after its source's date and publication.
export function foundByLine(sender: Sender, people: ReadonlyMap<string, ReviewerPerson>): string {
  if (sender.id === NEWS_READER_ID) return 'found by the news reader'
  if (sender.id === EDITORS_ID) return 'sent in by the editors'
  if (sender.tier === 'agent') return 'found by an agent'
  return `sent in by ${shownName(sender.id, people).name ?? 'a member'}`
}

// Who made a decision, as the list shows them. They were an editor when they made it, whatever they are now.
export function deciderOf(row: Pick<DecisionRow, 'decision'>, people: ReadonlyMap<string, ReviewerPerson>): { name: string | null; deactivated: boolean; is: string } {
  const { onFile, name, deactivated } = shownName(row.decision.decided_by, people)
  const shared = row.decision.decided_by === EDITORS_ID
  return { name: onFile ? name : 'Unknown editor', deactivated, is: shared ? 'the editors’ shared account, from before each signed in by name' : 'decided as an editor' }
}

// A reviewer as the list shows them. `name` is null for someone who has not chosen one, and for a deactivated account, whose name is not shown; `is` is null for a reviewer with no row on file.
export function reviewerOf(row: Pick<ReviewerRow, 'review' | 'tier'>, people: ReadonlyMap<string, ReviewerPerson>): { name: string | null; deactivated: boolean; is: string | null } {
  const { onFile, name, deactivated } = shownName(row.review.reviewer_id, people)
  return onFile ? { name, deactivated, is: TIER_LABEL[row.tier] } : { name: 'Unknown reviewer', deactivated, is: null }
}

// Points a review made by confirming another at the review it confirmed.
export function confirmsLine(confirms: NonNullable<ReviewerRow['confirms']>, people: ReadonlyMap<string, ReviewerPerson>): string {
  if (!confirms.review) return 'Made by confirming a review that has since been removed.'
  const person = people.get(confirms.review.reviewer_id)
  if (!person) return 'Made by confirming the review of an unknown reviewer.'
  if (nameHidden(person)) return 'Made by confirming the review of a deactivated account.'
  if (!person.display_name) return 'Made by confirming the review of someone with no name yet.'
  return `Made by confirming ${person.display_name}’s review.`
}
