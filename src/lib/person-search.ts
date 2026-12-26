import { framedText } from '../../shared/framing.ts'
import { holdsOn, type Decider, type Question, type Role } from '../../shared/schema.ts'
import type { Tracker } from './build-tracker.ts'
import { personChoices } from './role-form.ts'

// What a box offers to choose or find by typing: a person, or a question or a body in the same form.
export type FinderOption = {
  id: string
  slug: string
  name: string
  sort_name: string
  other_names: string[]
  // For a person, their seat and party.
  detail: string
  // Shown after the detail. The search does not read it.
  note?: string
}
export type PersonOption = FinderOption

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

// Everyone on file, with every seat they have a role on, and a note on those who hold none of them on the day viewed.
export const everyoneOptions = (tracker: Pick<Tracker, 'deciders' | 'everyRoleByDecider' | 'seatById' | 'asOf'>): PersonOption[] =>
  personChoices(tracker.deciders).map(({ text, decider: { id, slug, sort_name, other_names } }) => {
    const roles = tracker.everyRoleByDecider.get(id) ?? []
    return {
      id,
      slug,
      name: text,
      sort_name,
      other_names,
      detail: seatsAndParties(tracker, roles) || 'No seat',
      note: roles.length > 0 && !roles.some((r) => holdsOn(r, tracker.asOf)) ? 'holds no seat' : undefined,
    }
  })

// Every question, archived ones too, since their pages still open. One is found by its short name, its title and the bodies it is put to.
// How it is asked is shown in the note, which is not searched: "Whether to support" starts nearly all of them.
export const questionOptions = (tracker: Pick<Tracker, 'questions' | 'bodiesOf'>): FinderOption[] =>
  tracker.questions
    .map((q) => ({
      id: q.id,
      slug: q.slug,
      name: q.short_title,
      sort_name: q.title,
      other_names: [],
      detail: tracker.bodiesOf(q).map((b) => b.name).join(', '),
      note: `${framedText(q)}${q.archived_at === null ? '' : ' · archived'}`,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))

export const bodyOptions = (tracker: Pick<Tracker, 'bodiesInOrder'>): FinderOption[] =>
  tracker.bodiesInOrder.map(({ id, slug, name, jurisdiction, is_demo }) => ({ id, slug, name, sort_name: name, other_names: [], detail: jurisdiction ?? '', note: is_demo ? 'demo data, not real' : undefined }))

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
// `otherNames` holds, by person id, the other name that has the words their
// name, seat and party do not.
export function personSearch(people: PersonOption[]): (typed: string) => { found: PersonOption[]; otherNames: Map<string, string> } {
  const indexed = people.map((person) => ({
    person,
    main: [person.name, person.sort_name, person.detail].map(indexText),
    // The database checks that other_names is a list, not that it holds text.
    others: person.other_names.filter((n) => typeof n === 'string').map((text) => ({ text, ...indexText(text) })),
  }))
  return (typed) => {
    const words = wordsOf(typed)
    const joined = words.join('')
    const otherNames = new Map<string, string>()
    if (!joined) return { found: people, otherNames }
    const ranks: PersonOption[][] = [[], [], []]
    for (const { person, main, others } of indexed) {
      if (main[0].joined.startsWith(joined)) {
        ranks[0].push(person)
        continue
      }
      const missing = words.filter((word) => !main.some((t) => startsWord(t, word)))
      if (missing.every((word) => others.some((o) => startsWord(o, word)))) {
        ranks[1].push(person)
        const has = (o: Indexed) => missing.filter((word) => startsWord(o, word)).length
        if (missing.length) otherNames.set(person.id, others.reduce((best, o) => (has(o) > has(best) ? o : best)).text)
      } else if (main.some((t) => inWord(t, joined))) ranks[2].push(person)
      else {
        const other = others.find((o) => inWord(o, joined))
        if (!other) continue
        ranks[2].push(person)
        otherNames.set(person.id, other.text)
      }
    }
    return { found: ranks.flat(), otherNames }
  }
}
