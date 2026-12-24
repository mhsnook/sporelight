import type { FramedQuestion } from '../../shared/framing.ts'
import type { NearbyQuestion, Tracker } from './build-tracker.ts'
import { plural } from './position.ts'

export type Step = NearbyQuestion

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
  main_question: 'Main question',
  measure: 'Measure',
  ask: 'Ask',
  smaller_step: 'Smaller step',
  fuller_proposal: 'Fuller proposal',
  related: 'Related question',
}

// "Measure", "Ask · Council president". An ask names the office it is put to whether or not anyone holds it.
export function stepLabel(tracker: Pick<Tracker, 'questionOffices' | 'offices' | 'questionDeciders' | 'deciderById'>, { kind, question }: Step): string {
  if (kind !== 'ask') return STEP_LABEL[kind]
  const officeIds = new Set(tracker.questionOffices.filter((l) => l.question_id === question.id).map((l) => l.office_id))
  const askedOf = [
    ...tracker.offices.filter((o) => officeIds.has(o.id)).map((o) => o.label),
    ...tracker.questionDeciders.filter((l) => l.question_id === question.id).flatMap((l) => l.role_label ?? tracker.deciderById.get(l.decider_id)?.name ?? []),
  ]
  if (askedOf.length === 0) return STEP_LABEL.ask
  return `${STEP_LABEL.ask} · ${askedOf.length > 2 ? plural(askedOf.length, 'person', 'people') : askedOf.join(' and ')}`
}
