import { holdsOn, isParty, pairId, type Bloc, type BlocMember, type BlocQuestion, type Body, type Decider, type GroupSpeaker, type Seat } from '../../shared/schema.ts'
import type { FramedQuestion } from '../../shared/framing.ts'
import type { Tracker } from './build-tracker.ts'
import type { Write } from './review-plan.ts'
import { changedFields } from './form-input.ts'
import { byLabel } from './role-form.ts'

export const BLOC_LIMITS = { name: 80 } as const

// Someone sitting in a body on the day viewed, with every seat they hold there.
export type Sitting = { person: Decider; seats: Seat[]; affiliations: string[] }

export function sittingIn(bodyId: string, rows: Pick<Tracker, 'asOf' | 'seatsByBody' | 'rolesBySeat' | 'deciderById'>): Sitting[] {
  const found = new Map<string, Sitting>()
  for (const seat of rows.seatsByBody.get(bodyId) ?? []) {
    for (const role of rows.rolesBySeat.get(seat.id) ?? []) {
      const person = rows.deciderById.get(role.decider_id)
      if (!person || !holdsOn(role, rows.asOf)) continue
      const sitting = found.get(person.id) ?? { person, seats: [], affiliations: [] }
      sitting.seats.push(seat)
      if (role.affiliation && !sitting.affiliations.includes(role.affiliation)) sitting.affiliations.push(role.affiliation)
      found.set(person.id, sitting)
    }
  }
  return [...found.values()].sort((a, b) => a.person.sort_name.localeCompare(b.person.sort_name) || a.person.id.localeCompare(b.person.id))
}

type Party = { affiliation: string; members: Sitting[]; speakers: GroupSpeaker[] }

// The parties of a body, largest first. One nobody sits for any more is listed
// while someone is still recorded as speaking for it, so that can be removed.
export function partiesIn(bodyId: string, sitting: readonly Sitting[], speakers: readonly GroupSpeaker[]): Party[] {
  const here = speakers.filter((s) => s.body_id === bodyId)
  const names = new Set([...sitting.flatMap((s) => s.affiliations.filter(isParty)), ...here.flatMap((s) => s.affiliation ?? [])])
  return [...names]
    .map((affiliation) => ({
      affiliation,
      members: sitting.filter((s) => s.affiliations.includes(affiliation)),
      speakers: here.filter((s) => s.affiliation === affiliation),
    }))
    .sort((a, b) => b.members.length - a.members.length || a.affiliation.localeCompare(b.affiliation))
}

export type SpokenGroup = { bloc: Bloc } | { body: Pick<Body, 'id'>; affiliation: string }

export const newSpeaker = (group: SpokenGroup, deciderId: string): GroupSpeaker =>
  'bloc' in group
    ? { id: pairId(group.bloc.id, deciderId), decider_id: deciderId, bloc_id: group.bloc.id, body_id: null, affiliation: null }
    : { id: pairId(`${group.body.id}:${group.affiliation}`, deciderId), decider_id: deciderId, bloc_id: null, body_id: group.body.id, affiliation: group.affiliation }

export function speakerProblems(typed: string, picked: Pick<Decider, 'id' | 'name'> | undefined, speakers: readonly GroupSpeaker[]): string[] {
  if (!picked) return [typed ? `Nobody on the list is called “${typed}”. Choose a name from it.` : 'Choose who speaks for them.']
  return speakers.some((s) => s.decider_id === picked.id) ? [`${picked.name} already speaks for them.`] : []
}

export const newBloc = (name: string, bodyId: string, newId: () => string = () => crypto.randomUUID()): Bloc => ({ id: newId(), body_id: bodyId, name })

export function blocEdits(bloc: Bloc, wanted: Pick<Bloc, 'name'>): Write[] {
  const changes = changedFields(bloc, wanted, ['name'])
  return changes ? [{ on: 'blocs', type: 'update', id: bloc.id, changes }] : []
}

// `others` are the body's other blocs. Two of one name could not be told apart on a question's page.
export function blocProblems(name: string, others: readonly Bloc[]): string[] {
  if (!name) return ['The bloc needs a name.']
  if (name.length > BLOC_LIMITS.name) return [`The name is longer than ${BLOC_LIMITS.name} characters.`]
  return others.some((b) => b.name.toLowerCase() === name.toLowerCase()) ? [`There is already a bloc called ${name} here.`] : []
}

// The people or questions an editor has ticked or unticked and not yet saved, by id.
export type Ticks = ReadonlyMap<string, boolean>

// Who is in a bloc, who speaks for it and the questions it is limited to.
export type BlocRows = { members: BlocMember[]; speakers: GroupSpeaker[]; questions: BlocQuestion[] }

export const blocRowsOf = (bloc: Pick<Bloc, 'id'>, rows: { blocMembers: readonly BlocMember[]; groupSpeakers: readonly GroupSpeaker[]; blocQuestions: readonly BlocQuestion[] }): BlocRows => ({
  members: rows.blocMembers.filter((m) => m.bloc_id === bloc.id),
  speakers: rows.groupSpeakers.filter((s) => s.bloc_id === bloc.id),
  questions: rows.blocQuestions.filter((l) => l.bloc_id === bloc.id),
})

// What saving the ticks writes: a row for each one newly ticked, and the removal of each saved row unticked.
function tickWrites<Row extends { id: string }>(on: 'bloc_members' | 'bloc_questions', saved: readonly Row[], idOf: (row: Row) => string, ticks: Ticks, insert: (id: string) => Write): Write[] {
  const rowOf = new Map(saved.map((row) => [idOf(row), row]))
  return [...ticks].flatMap(([id, wanted]): Write[] => {
    const row = rowOf.get(id)
    if (wanted === Boolean(row)) return []
    return [row ? { on, type: 'delete', id: row.id } : insert(id)]
  })
}

export const memberWrites = (bloc: Pick<Bloc, 'id'>, members: readonly BlocMember[], ticks: Ticks): Write[] =>
  tickWrites(
    'bloc_members',
    members,
    (m) => m.decider_id,
    ticks,
    (id) => ({ on: 'bloc_members', type: 'insert', row: { id: pairId(bloc.id, id), bloc_id: bloc.id, decider_id: id } }),
  )

export const questionWrites = (bloc: Pick<Bloc, 'id'>, listed: readonly BlocQuestion[], ticks: Ticks): Write[] =>
  tickWrites(
    'bloc_questions',
    listed,
    (l) => l.question_id,
    ticks,
    (id) => ({ on: 'bloc_questions', type: 'insert', row: { id: pairId(bloc.id, id), bloc_id: bloc.id, question_id: id } }),
  )

// The questions of a body that a bloc can be limited to, each followed by the
// ones under it. One nothing can be presumed on is listed for those under it.
export const blocQuestionChoices = (bodyId: string, tracker: Pick<Tracker, 'questionsIn' | 'measuresIn' | 'takesPresumption'>): FramedQuestion[] =>
  tracker.questionsIn(bodyId).flatMap((question) => {
    const under = tracker.measuresIn(question, bodyId).filter(tracker.takesPresumption)
    return under.length > 0 || tracker.takesPresumption(question) ? [question, ...under] : []
  })

// The bloc goes last: the other rows refer to it.
export const blocRemoval = (bloc: Pick<Bloc, 'id'>, { members, speakers, questions }: BlocRows): Write[] => [
  ...speakers.map((s): Write => ({ on: 'group_speakers', type: 'delete', id: s.id })),
  ...members.map((m): Write => ({ on: 'bloc_members', type: 'delete', id: m.id })),
  ...questions.map((l): Write => ({ on: 'bloc_questions', type: 'delete', id: l.id })),
  { on: 'blocs', type: 'delete', id: bloc.id },
]

export const seatsText = ({ seats, affiliations }: Sitting) =>
  [...affiliations, ...[...seats].sort((a, b) => byLabel(a.label, b.label)).map((s) => [s.label, s.region].filter(Boolean).join(', '))].join(' · ')

// Everyone whose name, party, seat or region has every word typed.
export function findSitting(sitting: readonly Sitting[], typed: string): Sitting[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  return sitting.filter((s) => {
    const text = [s.person.name, ...s.person.other_names, seatsText(s)].join(' ').toLowerCase()
    return words.every((w) => text.includes(w))
  })
}
