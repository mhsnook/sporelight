import type { NewsReader } from '../../shared/news-run.ts'
import { EDITORS_ID } from '../../shared/schema.ts'
import { useEditorJson, useRunList } from '../components/NewsSearch.tsx'
import { usePeople } from './auth.ts'
import { FREQUENCY_NAMES } from './news-trace.ts'
import { everyoneOptions } from './person-search.ts'
import { countPhrases, plural } from './position.ts'
import { useProposals } from './start-rows.ts'
import { useDates, useTracker } from './tracker.tsx'

export function useWaiting() {
  return useProposals()?.rows.filter((p) => p.status === 'pending').length
}

// What each admin page holds or is set to now, by its address. One not read yet is left out.
export function useAdminFacts(): Record<string, string | undefined> {
  const { tracker, isReady, timeZone } = useTracker()
  const { formatDate, formatTime } = useDates()
  const people = [...usePeople().byId.values()].filter((p) => p.id !== EDITORS_ID && p.deactivated_at === null)
  const waiting = useWaiting()
  const reader = useEditorJson<NewsReader>('/api/editor/news-reader', 0, () => false).data
  const runs = useRunList().data?.runs
  const questions = tracker.questions.filter((q) => !q.parent_id)
  const editors = people.filter((p) => p.role === 'editor').length
  const agents = people.filter((p) => p.kind === 'agent').length
  return {
    '/admin/questions': isReady ? `${plural(questions.length, 'question', 'questions')}, ${questions.filter((q) => q.is_hot).length} in the news` : undefined,
    '/admin/bodies': isReady ? `${plural(tracker.bodiesInOrder.length, 'body', 'bodies')}, ${plural(tracker.seats.length, 'seat', 'seats')}` : undefined,
    '/admin/people': isReady ? `${everyoneOptions(tracker).length} on file` : undefined,
    '/news/review': waiting === undefined ? undefined : `${waiting} waiting`,
    '/admin/news-reader': reader && (reader.settings.frequency === 'asked' ? 'Searches when asked' : `Searches ${FREQUENCY_NAMES[reader.settings.frequency].toLowerCase()}`),
    '/admin/news-runs': runs && (runs[0] ? `Last on ${formatTime(runs[0].started_at)}` : 'None yet'),
    '/admin/accounts': countPhrases([
      [editors, 'editor', 'editors'],
      [people.length - editors - agents, 'member', 'members'],
      [agents, 'agent', 'agents'],
    ]).join(', '),
    '/admin/site': isReady ? `${timeZone}, ${formatDate(new Date().toISOString().slice(0, 10))}` : undefined,
  }
}
