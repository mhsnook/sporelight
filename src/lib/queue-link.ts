import { linkOptions } from '@tanstack/react-router'
import type { Tracker } from './build-tracker.ts'
import type { WaitingStory } from './feed.ts'
import { topQuestionsOf } from './queue-filter.ts'

// Where an editor reviews a waiting story: its own card, on the review page of a question the story shows a claim on.
// One whose claims shown are all on unlisted questions is still reviewed under any listed question it has an item on.
export function queueCardLink(tracker: Tracker, story: WaitingStory) {
  const shown = story.items.flatMap(({ claims }) => claims.map((c) => c.item))
  const question = topQuestionsOf(tracker, [...shown, ...story.proposed]).find(tracker.isListed)
  const search = { proposal: story.proposal.id }
  return question ? linkOptions({ to: '/q/$slug/review', params: { slug: question.slug }, search }) : linkOptions({ to: '/news/review/other', search })
}
