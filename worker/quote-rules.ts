import { NAME_NEAR_CHARS } from '../shared/news-run.ts'
import type { ActKind } from '../shared/schema.ts'
import type { NameAt } from './leads.ts'

// Whether the person a quote is given to is named near it: some part of the
// article that names them starts or ends within NAME_NEAR_CHARS characters of
// the quote. A name inside the quoted words counts for a commitment or a use of
// office, where the quote is the article's own sentence, and not for a
// statement, where it is someone the speaker mentions.
export function isNamedNear(names: NameAt[], personId: string, kind: ActKind, quote: { start: number; end: number }): boolean {
  return names.some((name) => {
    if (name.id !== personId) return false
    if (name.end <= quote.start) return quote.start - name.end <= NAME_NEAR_CHARS
    if (name.start >= quote.end) return name.start - quote.end <= NAME_NEAR_CHARS
    return kind !== 'says'
  })
}
