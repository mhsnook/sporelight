import { linkOptions } from '@tanstack/react-router'
import type { WaitingStory } from './feed.ts'

// Where an editor reviews a waiting story: its own card in the review queue.
export const queueCardLink = (story: WaitingStory) => linkOptions({ to: '/news/review', search: { proposal: story.proposal.id } })
