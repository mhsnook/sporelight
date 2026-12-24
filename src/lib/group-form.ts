import { holdsOn, isParty, pairId, type Bloc, type BlocMember, type Body, type Decider, type GroupSpeaker, type Seat } from '../../shared/schema.ts'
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

// The people an editor has ticked or unticked and not yet saved.
export type Ticks = ReadonlyMap<string, boolean>

// Who is in a bloc and who speaks for it.
export type BlocRows = { members: BlocMember[]; speakers: GroupSpeaker[] }

export const blocRowsOf = (bloc: Pick<Bloc, 'id'>, rows: { blocMembers: readonly BlocMember[]; groupSpeakers: readonly GroupSpeaker[] }): BlocRows => ({
  members: rows.blocMembers.filter((m) => m.bloc_id === bloc.id),
  speakers: rows.groupSpeakers.filter((s) => s.bloc_id === bloc.id),
})

export function memberWrites(bloc: Pick<Bloc, 'id'>, members: readonly BlocMember[], ticks: Ticks): Write[] {
  const rowOf = new Map(members.map((m) => [m.decider_id, m]))
  return [...ticks].flatMap(([deciderId, wanted]): Write[] => {
    const row = rowOf.get(deciderId)
    if (wanted && !row) return [{ on: 'bloc_members', type: 'insert', row: { id: pairId(bloc.id, deciderId), bloc_id: bloc.id, decider_id: deciderId } }]
    if (!wanted && row) return [{ on: 'bloc_members', type: 'delete', id: row.id }]
    return []
  })
}

// The bloc goes last: its members and speakers refer to it.
export const blocRemoval = (bloc: Pick<Bloc, 'id'>, { members, speakers }: BlocRows): Write[] => [
  ...speakers.map((s): Write => ({ on: 'group_speakers', type: 'delete', id: s.id })),
  ...members.map((m): Write => ({ on: 'bloc_members', type: 'delete', id: m.id })),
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
