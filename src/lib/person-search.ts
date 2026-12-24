import type { Decider, Question, Role } from '../../shared/schema.ts'
import type { Tracker } from './build-tracker.ts'
import { personChoices } from './role-form.ts'

// Someone a person picker offers.
export type PersonOption = {
  id: string
  slug: string
  name: string
  sort_name: string
  other_names: string[]
  // Their seat and party.
  detail: string
}

const seatsAndParties = (tracker: Pick<Tracker, 'seatById'>, roles: Role[]) => {
  const list = (texts: (string | null | undefined)[]) => [...new Set(texts.filter(Boolean))].join(', ')
  return [list(roles.map((r) => tracker.seatById.get(r.seat_id)?.label)), list(roles.map((r) => r.affiliation))].filter(Boolean).join(' · ')
}

// Everyone a question is put to, with the seat and party they are asked it
// through, then anyone in `also` who is not among them.
export function rosterOptions(tracker: Pick<Tracker, 'rosterOf' | 'roleIn' | 'seatById'>, question: Question, also: Decider[] = []): PersonOption[] {
  const roster = tracker.rosterOf(question)
  const seated = new Set(roster.map((d) => d.id))
  return [...roster, ...also.filter((d) => !seated.has(d.id))].map(({ id, slug, name, sort_name, other_names }) => {
    const role = tracker.roleIn(question, id)
    return { id, slug, name, sort_name, other_names, detail: role ? seatsAndParties(tracker, [role]) : '' }
  })
}

// Everyone on file, with every seat they have a role on.
export const everyoneOptions = (tracker: Pick<Tracker, 'deciders' | 'everyRoleByDecider' | 'seatById'>): PersonOption[] =>
  personChoices(tracker.deciders).map(({ text, decider: { id, slug, sort_name, other_names } }) => ({
    id,
    slug,
    name: text,
    sort_name,
    other_names,
    detail: seatsAndParties(tracker, tracker.everyRoleByDecider.get(id) ?? []) || 'No seat',
  }))

const wordsOf = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []

// The words of a text run together, and where each starts, so "ut kh", "u.t.kh" and "utkh" all find "U. T. Kh…".
function indexText(text: string) {
  const words = wordsOf(text)
  const starts: number[] = []
  let joined = ''
  for (const word of words) {
    starts.push(joined.length)
    joined += word
  }
  return { words, joined, starts }
}

type Indexed = ReturnType<typeof indexText>
const startsWord = (text: Indexed, word: string) => text.starts.some((at) => text.joined.startsWith(word, at))
const inWord = (text: Indexed, joined: string) => text.words.some((w) => w.includes(joined))

// Finds people by the words typed: names that start with them first, then
// people for whom each word starts a word of a name, seat or party, then those
// with the typed text inside a word. Within each, people keep the order given.
// `otherNames` holds, by person id, the other name the text was found in.
export function personSearch(people: PersonOption[]): (typed: string) => { found: PersonOption[]; otherNames: Map<string, string> } {
  const indexed = people.map((person) => {
    const name = indexText(person.name)
    // The database checks that other_names is a list, not that it holds text.
    const others = person.other_names.filter((n) => typeof n === 'string').map((text) => ({ text, ...indexText(text) }))
    return { person, name, others, texts: [name, indexText(person.sort_name), ...others, indexText(person.detail)] }
  })
  return (typed) => {
    const words = wordsOf(typed)
    const joined = words.join('')
    const otherNames = new Map<string, string>()
    if (!joined) return { found: people, otherNames }
    const ranks: PersonOption[][] = [[], [], []]
    for (const { person, name, others, texts } of indexed) {
      const byWord = words.every((word) => texts.some((t) => startsWord(t, word)))
      if (name.joined.startsWith(joined)) ranks[0].push(person)
      else if (byWord) ranks[1].push(person)
      else if (texts.some((t) => inWord(t, joined))) ranks[2].push(person)
      else continue
      const other = others.find((o) => (byWord ? words.some((word) => startsWord(o, word)) : inWord(o, joined)))
      if (other) otherNames.set(person.id, other.text)
    }
    return { found: ranks.flat(), otherNames }
  }
}
