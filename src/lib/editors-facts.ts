import type { NewsReader } from '../../shared/news-run.ts'
import { EDITORS_ID, dayIn } from '../../shared/schema.ts'
import { useEditorJson } from '../components/NewsSearch.tsx'
import { usePeople } from './auth.ts'
import type { EditorsPage } from './editors-pages.ts'
import { FREQUENCY_NAMES } from './news-trace.ts'
import { countPhrases } from './position.ts'
import { useDates, useTracker } from './tracker.tsx'

// What each page holds or is set to now, by its address. One that has not been read yet is left out.
export function usePageFacts(): Partial<Record<EditorsPage['to'], string>> {
  const { isReady, timeZone } = useTracker()
  const { formatDate } = useDates()
  const { byId, isReady: peopleReady } = usePeople()
  const reader = useEditorJson<NewsReader>('/api/editor/news-reader', 0, () => false).data

  const accounts = [...byId.values()].filter((p) => p.id !== EDITORS_ID && p.deactivated_at === null)
  const people = accounts.filter((p) => p.kind === 'person')
  const editors = people.filter((p) => p.role === 'editor').length
  const frequency = reader?.settings.frequency
  return {
    '/editors/accounts': peopleReady
      ? countPhrases([
          [editors, 'editor', 'editors'],
          [people.length - editors, 'member', 'members'],
          [accounts.length - people.length, 'agent', 'agents'],
        ]).join(', ')
      : undefined,
    '/editors/site': isReady ? `${timeZone}, ${formatDate(dayIn(timeZone))}` : undefined,
    '/editors/news-reader': frequency && (frequency === 'asked' ? 'Searches when an editor asks' : `Searches ${FREQUENCY_NAMES[frequency].toLowerCase()}`),
  }
}
