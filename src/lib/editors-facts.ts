import { eq, useLiveQuery } from '@tanstack/react-db'
import type { NewsReader } from '../../shared/news-run.ts'
import { EDITORS_ID, dayIn } from '../../shared/schema.ts'
import { useEditorJson, useRunList } from '../components/NewsSearch.tsx'
import { usePeople } from './auth.ts'
import { db } from './db.ts'
import type { EditorsPage } from './editors-pages.ts'
import { FREQUENCY_NAMES } from './news-trace.ts'
import { everyoneOptions } from './person-search.ts'
import { countPhrases, plural } from './position.ts'
import { useDates, useTracker } from './tracker.tsx'

// How many proposals wait for an editor, once they have arrived. Only signed-in people are sent them, so what uses this is keyed on `useSyncGeneration`.
export function useWaiting(): number | undefined {
  const { data, isReady } = useLiveQuery((q) => q.from({ row: db.proposals }).where(({ row }) => eq(row.status, 'pending')))
  return isReady ? data.length : undefined
}

// What each page holds or is set to now, by its address. One that has not been read yet is left out.
export function usePageFacts(): Partial<Record<EditorsPage['to'], string>> {
  const { tracker, isReady, timeZone } = useTracker()
  const { formatDate, formatTime } = useDates()
  const { byId, isReady: peopleReady } = usePeople()
  const waiting = useWaiting()
  const reader = useEditorJson<NewsReader>('/api/editor/news-reader', 0, () => false).data
  const runs = useRunList().data?.runs

  const accounts = [...byId.values()].filter((p) => p.id !== EDITORS_ID && p.deactivated_at === null)
  const people = accounts.filter((p) => p.kind === 'person')
  const editors = people.filter((p) => p.role === 'editor').length
  const questions = tracker.questions.filter((q) => !q.parent_id && tracker.isListed(q))
  const frequency = reader?.settings.frequency
  return {
    '/news/review': waiting === undefined ? undefined : `${waiting} waiting`,
    '/editors/accounts': peopleReady
      ? countPhrases([
          [editors, 'editor', 'editors'],
          [people.length - editors, 'member', 'members'],
          [accounts.length - people.length, 'agent', 'agents'],
        ]).join(', ')
      : undefined,
    '/editors/site': isReady ? `${timeZone}, ${formatDate(dayIn(timeZone))}` : undefined,
    '/editors/news-reader': frequency && (frequency === 'asked' ? 'Searches when an editor asks' : `Searches ${FREQUENCY_NAMES[frequency].toLowerCase()}`),
    '/editors/news-runs': runs && (runs[0] ? `Last on ${formatTime(runs[0].started_at)}` : 'None yet'),
    '/editors/questions': isReady ? `${plural(questions.length, 'question', 'questions')}, ${questions.filter((q) => q.is_hot).length} in the news` : undefined,
    '/editors/bodies': isReady ? `${plural(tracker.bodiesInOrder.length, 'body', 'bodies')}, ${plural(tracker.seats.length, 'seat', 'seats')}` : undefined,
    '/editors/people': isReady ? `${everyoneOptions(tracker).length} on file` : undefined,
  }
}
