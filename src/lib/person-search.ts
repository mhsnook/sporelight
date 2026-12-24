import type { Question } from '../../shared/schema.ts'
import type { Tracker } from './build-tracker.ts'

// Someone a person picker offers.
export type PersonOption = {
  id: string
  name: string
  other_names: string[]
  // Their seat and party, where there is a body to give them.
  detail: string
}

// Everyone a question is put to, with the seat and party they are asked it through.
export const rosterOptions = (tracker: Pick<Tracker, 'rosterOf' | 'roleIn' | 'seatById'>, question: Question): PersonOption[] =>
  tracker.rosterOf(question).map(({ id, name, other_names }) => {
    const role = tracker.roleIn(question, id)
    return { id, name, other_names, detail: [role && tracker.seatById.get(role.seat_id)?.label, role?.affiliation].filter(Boolean).join(' · ') }
  })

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

// Finds people by the words typed: names that start with them first, then
// people for whom each word starts a word of a name, seat or party, then those
// with the typed text inside a word. Within each, people keep the order given.
export function personSearch(people: PersonOption[]): (typed: string) => PersonOption[] {
  const indexed = people.map((person) => ({
    person,
    // The database checks that other_names is a list, not that it holds text.
    texts: [person.name, ...person.other_names.filter((n) => typeof n === 'string'), person.detail].map(indexText),
  }))
  return (typed) => {
    const words = wordsOf(typed)
    const joined = words.join('')
    if (!joined) return people
    const ranks: PersonOption[][] = [[], [], []]
    for (const { person, texts } of indexed) {
      if (texts[0].joined.startsWith(joined)) ranks[0].push(person)
      else if (words.every((word) => texts.some((t) => t.starts.some((at) => t.joined.startsWith(word, at))))) ranks[1].push(person)
      else if (texts.some((t) => t.words.some((w) => w.includes(joined)))) ranks[2].push(person)
    }
    return ranks.flat()
  }
}
