import type { FoundPublishedOn, Proposal, ProposalDraft, ProposalItem, UnreadReason } from '../shared/schema.ts'

export type RosterEntry = { id: string; name: string; sort_name: string; other_names: string[] }
export type SearchHit = { url: string; title: string; description?: string; lastModifiedDate?: string }

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/'s$/, '')

// An office, directly before a last name. Honorifics anyone can carry (Mr, Dr,
// Shri, Smt) are left out: "Dr. Adams" is rarely the Adams on the roster.
const TITLES = new Set([
  'rep', 'representative', 'congressman', 'congresswoman', 'sen', 'senator', 'gov', 'governor', 'mayor',
  'councilmember', 'councillor', 'councilor', 'coun', 'cllr', 'mla', 'mlc', 'minister', 'cm',
]) // prettier-ignore
// Titles written with a full stop, which then does not end a sentence.
const ABBREVIATED_TITLES = new Set(['rep', 'sen', 'gov', 'coun', 'cllr'])
const NAME_SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv'])
// Words that are not a middle name, for a headline that capitalises every word.
const NOT_A_MIDDLE_NAME = new Set(['and', 'or', 'of', 'the', 'to', 'for', 'with', 'vs', 'in', 'on', 'at', 'by', 'from', 'as', 'says', 'said'])
// A person known by one of these alone is found only directly after a title.
const COMMON_WORDS = new Set([
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'north', 'south', 'east', 'west', 'new', 'old', 'young', 'long', 'white', 'black', 'brown', 'green', 'gray', 'grey', 'rose',
  'will', 'bill', 'mark', 'grace', 'hope', 'faith', 'joy', 'art', 'rich', 'frank', 'guy', 'pat', 'sue', 'rob', 'don', 'chance', 'summer', 'page', 'price',
  'house', 'senate', 'council', 'congress', 'state', 'city', 'county', 'government', 'party', 'court', 'justice', 'judge', 'speaker', 'chief', 'president',
  'king', 'queen', 'prince', 'bishop', 'major', 'general', 'labor', 'labour', 'liberal', 'conservative', 'democrat', 'republican', 'independent', 'union',
  ...TITLES,
]) // prettier-ignore
// Capitalised before a last name alone, these do not make it someone else's
// name: honorifics, offices that are not in TITLES, parties,
// days, and words that open a sentence. "Will", "April" and the like are first names.
const NOT_A_FIRST_NAME = new Set([
  ...TITLES, ...NOT_A_MIDDLE_NAME, 'mr', 'mrs', 'ms', 'mx', 'dr', 'shri', 'smt',
  'president', 'chair', 'chairman', 'chairwoman', 'chairperson', 'speaker', 'commissioner', 'supervisor', 'member', 'delegate', 'secretary', 'leader', 'whip', 'alderman', 'alderwoman', 'assemblymember', 'assemblyman', 'assemblywoman', 'councilman', 'councilwoman',
  'judge', 'justice', 'republican', 'democrat', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'but', 'when', 'while', 'after', 'before', 'however', 'although', 'though', 'if', 'then', 'so', 'because', 'since', 'yet', 'still', 'meanwhile', 'also', 'asked', 'that', 'this', 'where', 'what', 'why', 'how', 'did', 'does', 'has', 'is', 'was', 'can', 'should',
]) // prettier-ignore
const MAX_MIDDLE_NAMES = 2
// Two capital letters are more often an abbreviation (US, PM) than a name.
const MIN_ONE_WORD = 3

// `joined`: only a space or a hyphen separates the word from the one before, or
// the full stop of an initial or an abbreviated title. A comma, a line break or
// the end of a sentence between two words means they are not one name.
// `start` and `end` are where it sits in the text.
type Word = { word: string; capital: boolean; joined: boolean; initials: boolean; start: number; end: number }

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu
const SPACE = '[ \\t\\u00a0]'
// A quote mark or bracket may open or close a nickname: Earl "Buddy" Carter.
const ONLY_SPACE = new RegExp(`^["”)]?${SPACE}+["“(]?$`)
const STOP_THEN_SPACE = new RegExp(`^\\.${SPACE}*$`)
const BETWEEN_INITIALS = new RegExp(`^\\.?${SPACE}*$`)

// Splits text into folded words. Capital initials in a row become one word,
// so "D.K.", "D. K." and "DK" all read as "dk".
function wordsOf(text: string): Word[] {
  const words: Word[] = []
  let gapStart = 0
  for (const found of text.matchAll(WORD)) {
    const raw = found[0]
    const gap = text.slice(gapStart, found.index)
    gapStart = found.index + raw.length
    const before = words.at(-1)
    const initial = /^\p{Lu}$/u.test(raw)
    if (before?.initials && initial && BETWEEN_INITIALS.test(gap)) {
      before.word += fold(raw)
      before.end = gapStart
      continue
    }
    const afterAbbreviation = before !== undefined && (before.initials || ABBREVIATED_TITLES.has(before.word))
    const joined = before !== undefined && (ONLY_SPACE.test(gap) || gap === '-' || (afterAbbreviation && STOP_THEN_SPACE.test(gap)))
    words.push({ word: fold(raw), capital: /^\p{Lu}/u.test(raw), joined, initials: initial, start: found.index, end: gapStart })
  }
  return words
}
const namesOf = (name: string) => wordsOf(name).map((w) => w.word)
const endsWith = (words: string[], end: string[]) => end.length > 0 && words.length > end.length && end.every((w, i) => words[words.length - end.length + i] === w)

// How one person can be written: a first name and a last name, or a name that is matched whole.
type Written = { id: string; first: string | null; last: string[] }

function waysToWrite(r: RosterEntry): Written[] {
  const comma = r.sort_name.indexOf(',')
  const family = namesOf(comma < 0 ? r.sort_name : r.sort_name.slice(0, comma))
  const given = comma < 0 ? [] : namesOf(r.sort_name.slice(comma + 1))
  const ways: Written[] = []
  const add = (first: string | null, last: string[]) => {
    if (last.length > 0 && !ways.some((w) => w.first === first && w.last.join(' ') === last.join(' '))) ways.push({ id: r.id, first, last })
  }
  const one = family.length > 0 ? family : given
  if (family.length > 0 && given.length > 0) add(given[0], family)
  else add(null, one)

  // The shown name is read as an other name is: a senator filed under "Grassley, Charles" is shown as "Chuck Grassley".
  for (const name of [r.name, ...r.other_names]) {
    const words = namesOf(name)
    while (words.length > 1 && NAME_SUFFIXES.has(words.at(-1)!)) words.pop()
    if (words.length < 2 || words.join(' ') === one.join(' ')) add(null, words)
    else if (endsWith(words, family)) add(words[0], family)
    else add(words[0], [words.at(-1)!])
  }
  return ways
}

// `from` and `to` span the words of the name itself, without a title.
type Found = { id: string; from: number; to: number; oneWord: string | null }

// Finds roster members named in a piece of text. A person matches on:
// - a first name then the last name, with at most MAX_MIDDLE_NAMES capitalised
//   words between them. The sort name, the shown name and each other name are
//   each read this way.
// - a title directly before a last name nobody else on the roster has, written
//   with a capital letter: "the senator may" is not Senator May.
// - the whole name, for someone known by one name or an other name of one word.
//   A single word has to be capitalised, MIN_ONE_WORD letters or more and not
//   a common word, unless a title comes directly before it. It does not
//   count when the text also names another roster member who has that word as
//   a first or last name.
// A match that overlaps a longer match of someone else's name is dropped, so
// "Rep. Jordan Smith" is not also the Jordan on the roster.
export function rosterMatcher(roster: RosterEntry[]): (text: string) => string[] {
  const find = nameFinder(roster)
  return (text) => {
    const named = new Set(find(text).map((name) => name.id))
    return roster.filter((r) => named.has(r.id)).map((r) => r.id)
  }
}

// Where a roster member is named in a text.
export type NameAt = { id: string; start: number; end: number }
export type NameFinder = (text: string) => NameAt[]

// Every place a text names someone on the roster, by the rules above. With
// `lastNames`, a last name alone counts too, for someone the text names by
// those rules somewhere, when nobody else on the roster has that last name. It
// has to be capitalised, and a single word must not be a common one.
// Directly beside another capitalised word it is taken for part of another
// name, unless that word is in NOT_A_FIRST_NAME, or follows a bracket or a quote mark:
// "Tom Alpha" and "Alpha Street" are not Ann Alpha; "But Alpha" is.
export function nameFinder(roster: RosterEntry[], { lastNames = false }: { lastNames?: boolean } = {}): NameFinder {
  const ways = roster.flatMap(waysToWrite)
  const lastNameHolders = new Map<string, Set<string>>()
  const firstAndLastNames = new Map<string, Set<string>>()
  const byFirst = new Map<string, Written[]>()
  const byWhole = new Map<string, Written[]>()
  const file = (index: Map<string, Written[]>, key: string, way: Written) => index.set(key, [...(index.get(key) ?? []), way])
  for (const way of ways) {
    const last = way.last.join(' ')
    lastNameHolders.set(last, (lastNameHolders.get(last) ?? new Set()).add(way.id))
    if (way.first === null) file(byWhole, way.last[0], way)
    else {
      file(byFirst, way.first, way)
      firstAndLastNames.set(way.id, (firstAndLastNames.get(way.id) ?? new Set()).add(way.first))
      for (const w of way.last) firstAndLastNames.get(way.id)!.add(w)
    }
  }
  const byTitledLast = new Map<string, Written[]>()
  for (const way of ways) if (lastNameHolders.get(way.last.join(' '))!.size === 1 && !byTitledLast.get(way.last[0])?.some((w) => w.last.join(' ') === way.last.join(' '))) file(byTitledLast, way.last[0], way)

  // Drops what turns out to be part of someone else's name.
  const settle = (found: Found[]) => {
    const longest = found.filter((f) => !found.some((g) => g.id !== f.id && g.from < f.to && f.from < g.to && g.to - g.from > f.to - f.from))
    return longest.filter((f) => f.oneWord === null || !longest.some((g) => g.id !== f.id && firstAndLastNames.get(g.id)?.has(f.oneWord!)))
  }

  return (text) => {
    const words = wordsOf(text)
    const follows = (start: number, name: string[]) => name.every((w, i) => words[start + i]?.word === w && words[start + i].joined)
    const found: Found[] = []
    words.forEach(({ word, capital }, i) => {
      for (const way of byFirst.get(word) ?? []) {
        for (let middle = 0; middle <= MAX_MIDDLE_NAMES; middle++) {
          const between = words[i + middle]
          if (middle > 0 && !(between?.joined && between.capital && !NOT_A_MIDDLE_NAME.has(between.word))) break
          if (follows(i + 1 + middle, way.last)) {
            found.push({ id: way.id, from: i, to: i + 1 + middle + way.last.length, oneWord: null })
            break
          }
        }
      }
      for (const way of byWhole.get(word) ?? []) {
        const one = way.last.length === 1
        if (one ? capital && word.length >= MIN_ONE_WORD && !COMMON_WORDS.has(word) : follows(i + 1, way.last.slice(1))) found.push({ id: way.id, from: i, to: i + way.last.length, oneWord: one ? word : null })
      }
      if (TITLES.has(word)) {
        for (const way of byTitledLast.get(words[i + 1]?.word ?? '') ?? []) if (follows(i + 1, way.last) && way.last.some((_, k) => words[i + 1 + k].capital)) found.push({ id: way.id, from: i + 1, to: i + 1 + way.last.length, oneWord: null })
      }
    })
    let named = settle(found)
    if (lastNames) {
      const known = new Set(named.map((f) => f.id))
      const partOfAName = (w: Word) => w.capital && !NOT_A_FIRST_NAME.has(w.word)
      // In "Alpha (D-Ohio)" and "Alpha “We will" the next word is joined to the name, and is not part of it.
      const runsOn = (last: Word, next: Word | undefined) => next?.joined && !/["“(]/.test(text.slice(last.end, next.start)) && !NAME_SUFFIXES.has(next.word) && partOfAName(next)
      words.forEach(({ word, joined, initials }, i) => {
        for (const way of byTitledLast.get(word) ?? []) {
          const to = i + way.last.length
          if (!known.has(way.id) || !follows(i + 1, way.last.slice(1)) || !words.slice(i, to).some((w) => w.capital)) continue
          if (way.last.length === 1 && (initials || COMMON_WORDS.has(word))) continue
          if ((joined && partOfAName(words[i - 1])) || runsOn(words[to - 1], words[to])) continue
          found.push({ id: way.id, from: i, to, oneWord: way.last.length === 1 ? word : null })
        }
      })
      named = settle(found)
    }
    return named.map((f) => ({ id: f.id, start: words[f.from].start, end: words[f.to - 1].end }))
  }
}

const MAX_PEOPLE_PER_HIT = 3

// The roster members a hit names, or nothing if it is not worth a lead. A hit
// that names more people than MAX_PEOPLE_PER_HIT is a roundup, which is no
// one's statement.
export function peopleInHit(hit: SearchHit, match: (text: string) => string[]): string[] {
  if (!/^https?:\/\//.test(hit.url)) return []
  if ((hit.description ?? hit.title).trim().length < 10) return []
  const people = match(`${hit.title}\n${hit.description ?? ''}`)
  return people.length > MAX_PEOPLE_PER_HIT ? [] : people
}

// The search provider's date for a result. It is when the page last changed,
// as far as the provider knows, which is not always when it was published.
export const hitPublished = (hit: SearchHit): FoundPublishedOn | null => {
  const on = hit.lastModifiedDate?.slice(0, 10)
  return on && /^\d{4}-\d{2}-\d{2}$/.test(on) ? { on, from: 'search' } : null
}

// One hit is one proposal, with an item for each person it names. `notRead`
// is given for a lead queued because the article could not be read: its `why`
// is added to the note. `published` is the page's own date when the page gave
// one, or else the search result's.
export function leadFromHit(
  hit: SearchHit,
  questionId: string,
  query: string,
  match: (text: string) => string[],
  notRead?: { unread: UnreadReason; why: string },
  published: FoundPublishedOn | null = hitPublished(hit),
): ProposalDraft | null {
  const people = peopleInHit(hit, match)
  if (people.length === 0) return null
  const quote = (hit.description ?? hit.title).trim().slice(0, 2000)
  const occurred_on = published?.on ?? null
  return {
    source: { url: hit.url, title: hit.title.slice(0, 300) || null, published },
    note: `Search excerpt, not a verified quote. Found by searching: ${query}${notRead ? `\n${notRead.why}` : ''}`,
    unread: notRead?.unread,
    items: people.map((decider_id) => ({ question_id: questionId, decider_id, kind: 'says', occurred_on, quote, reading: null })),
  }
}

// Leads nobody typed in. One an editor turned down stays turned down.
export const isAutomated = (origin: Proposal['origin']) => origin === 'news_search' || origin === 'model'

// An item proposed earlier from the same source. `turnedDown` when its claim's verdict is
// turned down; `quote` is its words, or a lead's excerpt.
export type Proposed = Pick<ProposalItem, 'question_id' | 'decider_id'> & { turnedDown: boolean; quote: string }

// Whether an item already proposed from the same source stands in the way of a
// new one for the same person and question. A search hit or a model's reading
// is the same lead however it is worded, so anything earlier blocks it,
// rejected or not. A person can bring a better quote than one that was turned
// down: theirs is blocked only by an item the editors did not turn down, or by
// the same words.
export function alreadyProposed(earlier: Proposed[], item: Pick<Proposed, 'question_id' | 'decider_id' | 'quote'>, origin: Proposal['origin']): boolean {
  return earlier.some(
    (e) => e.question_id === item.question_id && e.decider_id === item.decider_id && (isAutomated(origin) || !e.turnedDown || e.quote === item.quote),
  )
}
