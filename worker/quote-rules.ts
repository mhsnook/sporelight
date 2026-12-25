import { NAME_NEAR_CHARS } from '../shared/news-run.ts'
import type { ActKind } from '../shared/schema.ts'
import type { NameAt } from './leads.ts'

// Whether the last character of a text that starts inside quote marks comes
// after they have closed. A straight mark closes when a space follows it.
function isOutsideQuoteMarks(text: string): boolean {
  const last = [...text.slice(0, -1).matchAll(/["\u201C\u201D]/g)].at(-1)
  return last !== undefined && (last[0] === '\u201D' || (last[0] === '"' && /\s/.test(text[last.index + 1])))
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
    return kind !== 'says' || isOutsideQuoteMarks(articleText.slice(quote.start, name.start + 1))
  })
}
