import { isWebAddress, type Decider } from '../../shared/schema.ts'
import type { Write } from './review-plan.ts'
import { changedFields, chooseSlug, orNull, textField } from './form-input.ts'

export type PersonInput = { name: string; sort_name: string | null; other_names: string[]; url: string | null }

export const PERSON_LIMITS = { name: 120, sort_name: 120, other_names: 10 } as const

// `prefix` tells apart the person fields of the role form, which can add someone new beside the role.
export function readPersonForm(f: FormData, prefix = ''): PersonInput {
  return {
    name: textField(f, `${prefix}name`),
    sort_name: orNull(textField(f, `${prefix}sort_name`)),
    other_names: otherNamesIn(textField(f, `${prefix}other_names`)),
    url: orNull(textField(f, `${prefix}url`)),
  }
}

// One name to a line. A name typed twice, or the same as another but for capitals, is kept once.
export function otherNamesIn(typed: string): string[] {
  const names = new Map<string, string>()
  for (const line of typed.split('\n')) {
    const name = line.trim().replace(/\s+/g, ' ')
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name)
  }
  return [...names.values()]
}

export function personProblems(input: PersonInput): string[] {
  const problems: string[] = []
  if (!input.name) problems.push('The person needs a name.')
  else if (input.name.length > PERSON_LIMITS.name) problems.push(`The name is longer than ${PERSON_LIMITS.name} characters.`)
  if (input.sort_name && input.sort_name.length > PERSON_LIMITS.sort_name) problems.push(`The sort name is longer than ${PERSON_LIMITS.sort_name} characters.`)
  if (input.other_names.length > PERSON_LIMITS.other_names) problems.push(`There are more than ${PERSON_LIMITS.other_names} other names.`)
  if (input.other_names.some((n) => n.length > PERSON_LIMITS.name)) problems.push(`An other name is longer than ${PERSON_LIMITS.name} characters.`)
  if (input.other_names.some((n) => n.toLowerCase() === input.name.toLowerCase())) problems.push('An other name is the same as the name.')
  if (input.url !== null && !isWebAddress(input.url)) problems.push('The link must be a web address starting with http:// or https://.')
  return problems
}

// What a list sorted by family name files someone under when no sort name is
// given: the last word of the name first, as the seed does.
export function sortNameOf(name: string): string {
  const words = name.trim().split(/\s+/)
  return words.length < 2 ? words.join('') : `${words.at(-1)}, ${words.slice(0, -1).join(' ')}`
}

// A new person gets a random id, so re-running the seed, which writes its own
// ids, never replaces them. Their slug is their page address and never changes.
export function newPerson(input: PersonInput, deciders: readonly Decider[], newId: () => string = () => crypto.randomUUID()): Decider {
  return {
    id: newId(),
    slug: chooseSlug(input.name, new Set(deciders.map((d) => d.slug)), undefined, 'person'),
    name: input.name,
    sort_name: input.sort_name ?? sortNameOf(input.name),
    other_names: input.other_names,
    external_id: null,
    url: input.url,
  }
}

export const personInputOf = (decider: Decider | null): PersonInput => ({ name: decider?.name ?? '', sort_name: decider?.sort_name ?? null, other_names: decider?.other_names ?? [], url: decider?.url ?? null })

// The slug and the external id are left as they are: one is in page addresses,
// the other is the seed's link to the outside roster.
export function personEdits(decider: Decider, input: PersonInput): Write[] {
  const sameOtherNames = input.other_names.length === decider.other_names.length && input.other_names.every((n, i) => n === decider.other_names[i])
  const changes = changedFields(
    decider,
    { name: input.name, sort_name: input.sort_name ?? sortNameOf(input.name), other_names: sameOtherNames ? decider.other_names : input.other_names, url: input.url },
    ['name', 'sort_name', 'other_names', 'url'],
  )
  return changes ? [{ on: 'deciders', type: 'update', id: decider.id, changes }] : []
}
