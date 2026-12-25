import { NAME_NEAR_CHARS } from '../shared/news-run.ts'
import type { ActKind } from '../shared/schema.ts'
import type { NameAt } from './leads.ts'

// Marks that end a quoted part, and marks that begin one. A straight mark ends
// one when a space or punctuation follows it. An apostrophe looks like a single
// mark, so single marks are read only for a quote that opens with one, and end
// a part only after punctuation.
const DOUBLE_MARKS = /(?<ends>\u201D|"(?=[\s,.;:\u2013\u2014-]))|["\u201C]/g
const SINGLE_MARKS = /(?<ends>[,.!?]['\u2019](?=\s))|\u2018|(?<=\s)'(?=\S)/g

// Whether the speaker's words, which begin at `start`, have closed by `at`.
function hasClosedBefore(articleText: string, start: number, at: number): boolean {
  const marks = /['\u2018]/.test(articleText[start - 1] ?? '') ? SINGLE_MARKS : DOUBLE_MARKS
  return [...articleText.slice(start, at).matchAll(marks)].at(-1)?.groups?.ends !== undefined
}

// Whether the person a quote is given to is named near it: some part of the
// article that names them starts or ends within NAME_NEAR_CHARS characters of
// the quote. A name inside the quote counts for a commitment or a use of office,
// where the quote is the article's own sentence. For a statement it is someone
// the speaker mentions, unless the speaker's words have closed before it, as in
// "I will," Alpha said, "and soon".
export function isNamedNear(articleText: string, names: NameAt[], personId: string, kind: ActKind, quote: { start: number; end: number }): boolean {
  return names.some((name) => {
    if (name.id !== personId) return false
    if (name.end <= quote.start) return quote.start - name.end <= NAME_NEAR_CHARS
    if (name.start >= quote.end) return name.start - quote.end <= NAME_NEAR_CHARS
    return kind !== 'says' || hasClosedBefore(articleText, quote.start, name.start)
  })
}
