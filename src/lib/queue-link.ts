import { linkOptions } from '@tanstack/react-router'
import type { Tracker } from './build-tracker.ts'
import type { WaitingStory } from './feed.ts'
import { topQuestionsOf } from './queue-filter.ts'

// Where an editor reviews a waiting story: its own card, on the review page of its question.
export function queueCardLink(tracker: Tracker, story: WaitingStory) {
  const items = story.items.flatMap(({ claims }) => claims.map((c) => c.item))
  const question = topQuestionsOf(tracker, items).find(tracker.isListed)
  const search = { proposal: story.proposal.id }
  return question ? linkOptions({ to: '/q/$slug/review', params: { slug: question.slug }, search }) : linkOptions({ to: '/news/review/other', search })
}
