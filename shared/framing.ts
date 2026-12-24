import { sideOf } from './standing.ts'
import type { Position, Question } from './schema.ts'

// A question's title is the thing itself, such as "Medicare for All". The app
// asks whether to support it, or whether to oppose it.
export type Verb = 'support' | 'oppose'
export type FramedQuestion = Question & { verb: Verb }

const OPPOSITE: Record<Verb, Verb> = { support: 'oppose', oppose: 'support' }

// The verb for a question under one asked with `parentVerb`. A top-level question has no parent verb and is always "support".
export const verbUnder = (parentVerb: Verb | undefined, againstParent: boolean): Verb => (parentVerb === undefined ? 'support' : againstParent ? OPPOSITE[parentVerb] : parentVerb)

// Each question with its verb, worked out from the top of its tree down, so
// being aligned with any question in a tree is being aligned with the top one.
// Pass every question above the ones asked about: one whose parent is missing
// is taken as top-level.
export function frameQuestions<Q extends Pick<Question, 'id' | 'parent_id' | 'against_parent'>>(questions: readonly Q[]): (Q & { verb: Verb })[] {
  const byId = new Map(questions.map((q) => [q.id, q]))
  const verbs = new Map<string, Verb>()
  const verbOf = (q: Q): Verb => {
    const known = verbs.get(q.id)
    if (known) return known
    // Set before looking up, so parents that point at each other end here instead of recursing for ever.
    verbs.set(q.id, 'support')
    const parent = q.parent_id === null ? undefined : byId.get(q.parent_id)
    const verb = verbUnder(parent && verbOf(parent), q.against_parent)
    verbs.set(q.id, verb)
    return verb
  }
  return questions.map((q) => ({ ...q, verb: verbOf(q) }))
}

// The question as it is asked: "Whether to oppose the amendment".
export const framedText = (question: Pick<FramedQuestion, 'title' | 'verb'>) => `Whether to ${question.verb} ${question.title}`

// What a position on a question says of the thing it is about: someone aligned
// with "Whether to oppose the amendment" opposes the amendment.
export function stanceOf(alignment: Position, verb: Verb): Verb | 'mixed' {
  const side = sideOf(alignment)
  return side === 0 ? 'mixed' : side > 0 ? verb : OPPOSITE[verb]
}
