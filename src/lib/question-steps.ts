import type { FramedQuestion } from '../../shared/framing.ts'
import type { NearbyQuestion, Tracker } from './build-tracker.ts'

export type Step = { question: FramedQuestion; kind: Exclude<NearbyQuestion['kind'], 'main_question'> }

// What a question's page lists under it: its measures and asks put to the body
// viewed, then the questions linked to it. An archived measure or ask stays,
// marked as archived; an archived linked question is left out.
export function stepsUnder(tracker: Pick<Tracker, 'measuresIn' | 'asksOf' | 'appliesIn' | 'relatedTo' | 'isListed'>, question: FramedQuestion, bodyId: string): Step[] {
  const under: Step[] = [
    ...tracker.measuresIn(question, bodyId).map((q) => ({ question: q, kind: 'measure' as const })),
    ...(tracker.asksOf.get(question.id) ?? []).filter((a) => tracker.appliesIn(a, bodyId)).map((q) => ({ question: q, kind: 'ask' as const })),
  ]
  const shown = new Set([question.id, ...under.map((s) => s.question.id)])
  for (const linked of tracker.relatedTo(question)) {
    if (shown.has(linked.question.id) || !tracker.isListed(linked.question)) continue
    shown.add(linked.question.id)
    under.push(linked)
  }
  return under
}

const STEP_LABEL: Record<Step['kind'], string> = {
  measure: 'Measure',
  ask: 'Ask',
  smaller_step: 'Smaller step',
  fuller_proposal: 'Fuller proposal',
  related: 'Related question',
}

// "Measure", "Ask · Council president". An ask names the offices it is put to in the body viewed whether or not
// anyone holds them, then the people it is put to there by name.
export function stepLabel(tracker: Pick<Tracker, 'questionOffices' | 'offices' | 'questionDeciders' | 'deciderById' | 'everyRoleByDecider' | 'seatById'>, { kind, question }: Step, bodyId: string): string {
  if (kind !== 'ask') return STEP_LABEL[kind]
  const officeIds = new Set(tracker.questionOffices.filter((l) => l.question_id === question.id).map((l) => l.office_id))
  const isSeated = (deciderId: string) => tracker.everyRoleByDecider.get(deciderId)?.some((r) => tracker.seatById.get(r.seat_id)?.body_id === bodyId)
  const askedOf = [
    ...new Set([
      ...tracker.offices.filter((o) => officeIds.has(o.id) && (o.body_id === null || o.body_id === bodyId)).map((o) => o.label),
      ...tracker.questionDeciders.filter((l) => l.question_id === question.id && isSeated(l.decider_id)).flatMap((l) => l.role_label ?? tracker.deciderById.get(l.decider_id)?.name ?? []),
    ]),
  ]
  if (askedOf.length === 0) return STEP_LABEL.ask
  const named = askedOf.length > 2 ? [askedOf[0], `${askedOf.length - 1} more`] : askedOf
  return `${STEP_LABEL.ask} · ${named.join(' and ')}`
}
