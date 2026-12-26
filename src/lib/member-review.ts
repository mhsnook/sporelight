import type { FramedQuestion } from '../../shared/framing.ts'
import type { Act, Direction, ProposalItem, Review, Weight } from '../../shared/schema.ts'
import type { Tracker } from './build-tracker.ts'
import { evidenceRefusal } from './evidence.ts'
import { newReview, readingToConfirm, sameAnswers, type Answers } from './own-review.ts'
import type { Write } from './review-plan.ts'

// One thing a card asks a member: what one act shows on one question.
export type Asked = {
  // Names the act as it came in, so an answer begun on the card is still found once the act is shown as another.
  key: string
  item: ProposalItem
  act: Act
  question: FramedQuestion
  // Their review, when they have given one that has not been stopped.
  given: Review | undefined
  // Their row, which can be on file and not count (see `reviewBy`). A second one would be refused, so it is changed.
  onFile: Review | undefined
}

export type AskedOn = Pick<Tracker, 'actById' | 'shownAs' | 'reviewsOn' | 'reviewBy' | 'questionById' | 'deciderById' | 'isListed' | 'rootOf' | 'isPutTo'>

// What a member can answer on a proposal's items, or has answered. A lead names no act, so it asks them nothing.
export function askedOf(tracker: AskedOn, items: ProposalItem[], reviewerId: string): Asked[] {
  const asked: Asked[] = []
  const pairs = new Set<string>()
  for (const item of items) {
    const act = item.act_id ? tracker.actById.get(tracker.shownAs(item.act_id)) : undefined
    const question = tracker.questionById.get(item.question_id)
    if (!act || !question) continue
    const pair = `${act.id} ${question.id}`
    if (pairs.has(pair)) continue
    const given = tracker.reviewsOn(act.id, question.id).find((r) => r.review.reviewer_id === reviewerId && !r.stopped)?.review
    if (!given && evidenceRefusal(tracker, item)) continue
    pairs.add(pair)
    asked.push({ key: `${item.act_id} ${question.id}`, item, act, question, given, onFile: given ?? tracker.reviewBy(reviewerId, act.id, question.id) })
  }
  return asked
}

// Where a member stands with a card: how many answers it still wants of them, and when they last gave one on it.
export function progressOn(asked: Asked[]): { left: number; lastGiven: string | null } {
  const given = asked.flatMap((a) => (a.given ? [a.given.updated_at] : []))
  return { left: asked.length - given.length, lastGiven: given.sort().at(-1) ?? null }
}

// What a member has put down for one thing asked. `saysNothing` keeps the sliders' places, for when they change their mind.
export type AnswerDraft = { alignment: Direction | null; weight: Weight | null; saysNothing: boolean; leftOut: boolean }

// What a card starts from: the member's own answers, else the reading shown.
const startOf = (tracker: Pick<Tracker, 'reviewsOn' | 'decidedAs'>, { act, question, given }: Asked, reviewerId: string) =>
  given ? { answers: given, confirms: null } : readingToConfirm(tracker, act.id, question.id, reviewerId)

export function draftFor(tracker: Pick<Tracker, 'reviewsOn' | 'decidedAs'>, asked: Asked, reviewerId: string): AnswerDraft {
  const { answers } = startOf(tracker, asked, reviewerId)
  return { alignment: answers?.alignment ?? null, weight: answers?.weight ?? null, saysNothing: answers !== null && answers.alignment === null, leftOut: false }
}

// The answers a draft gives, or what it is still missing.
export function answersIn({ alignment, weight, saysNothing }: AnswerDraft): Answers | { missing: string } {
  if (saysNothing) return { alignment: null, weight: null }
  if (!alignment) return { missing: 'which way it points' }
  if (!weight) return { missing: 'how much it counts' }
  return { alignment, weight }
}

export type Reading = { asked: Asked; answers: Answers; confirms: Review | null }

// What pressing the button records: every answer not left out that is new or changed. `missing` names what stops it.
export function readingsIn(tracker: Pick<Tracker, 'reviewsOn' | 'decidedAs'>, asked: Asked[], drafts: Readonly<Record<string, AnswerDraft>>, reviewerId: string): { readings: Reading[]; missing: string | null } {
  const readings: Reading[] = []
  let missing: string | null = null
  for (const a of asked) {
    const draft = drafts[a.key] ?? draftFor(tracker, a, reviewerId)
    if (draft.leftOut) continue
    const answers = answersIn(draft)
    if ('missing' in answers) missing ??= answers.missing
    else if (!a.given || !sameAnswers(a.given, answers)) {
      const { confirms } = startOf(tracker, a, reviewerId)
      readings.push({ asked: a, answers, confirms: confirms && sameAnswers(confirms, answers) ? confirms : null })
    }
  }
  return { readings, missing }
}

// The writes a member's button sends: their own reviews and nothing else.
export const planReadings = (readings: Reading[], reviewerId: string, now: string, newId: () => string = () => crypto.randomUUID()): Write[] =>
  readings.map(({ asked: { act, question, onFile }, answers, confirms }) =>
    onFile
      ? { on: 'reviews', type: 'update', id: onFile.id, changes: { ...answers, updated_at: now } }
      : { on: 'reviews', type: 'insert', row: newReview(reviewerId, act.id, question.id, answers, now, newId(), confirms) },
  )
