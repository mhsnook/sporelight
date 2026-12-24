import { sideOf } from './standing.ts'
import type { Position, Question } from './schema.ts'

// A question's title is the thing itself, such as "Medicare for All". The app
// asks whether to support it, or whether to oppose it.
export type Verb = 'support' | 'oppose'
export type FramedQuestion = Question & { verb: Verb }

const OPPOSITE: Record<Verb, Verb> = { support: 'oppose', oppose: 'support' }

// The verb for a question under one asked with `parentVerb`. A top-level question has no parent verb and is always "support".
export const verbUnder = (parentVerb: Verb | undefined, againstParent: boolean): Verb => (parentVerb === undefined ? 'support' : againstParent ? OPPOSITE[parentVerb] : parentVerb)

// The questions over one, nearest first. Stops at a parent already passed, so two that name each other cannot loop.
export function questionsAbove<Q extends Pick<Question, 'id' | 'parent_id'>>(question: Q, questionById: ReadonlyMap<string, Q>): Q[] {
  const above: Q[] = []
  let parent = question.parent_id ? questionById.get(question.parent_id) : undefined
  while (parent && parent.id !== question.id && !above.includes(parent)) {
    above.push(parent)
    parent = parent.parent_id ? questionById.get(parent.parent_id) : undefined
  }
  return above
}

// Each question with its verb, worked out from the top of its tree down, so being
// aligned with any question in a tree is being aligned with the top one. Pass
// every question above the ones asked about: one whose parent is missing is
// taken as top-level.
export function frameQuestions<Q extends Pick<Question, 'id' | 'parent_id' | 'against_parent'>>(questions: readonly Q[]): (Q & { verb: Verb })[] {
  const byId = new Map(questions.map((q) => [q.id, q]))
  return questions.map((q) => {
    const parentVerb = questionsAbove(q, byId).reduceRight<Verb | undefined>((verb, above) => verbUnder(verb, above.against_parent), undefined)
    return { ...q, verb: verbUnder(parentVerb, q.against_parent) }
  })
}

// The question as it is asked: "Whether to oppose the amendment".
export const framedText = (question: Pick<FramedQuestion, 'title' | 'verb'>) => `Whether to ${question.verb} ${question.title}`

// What a position on a question says of the thing it is about: someone aligned
// with "Whether to oppose the amendment" opposes the amendment.
export function stanceOf(alignment: Position, verb: Verb): Verb | 'mixed' {
  const side = sideOf(alignment)
  return side === 0 ? 'mixed' : side > 0 ? verb : OPPOSITE[verb]
}
