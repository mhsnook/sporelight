import { defaultAc } from 'better-auth/plugins/admin/access'
import type { AccountRole } from './schema.ts'

// Anything but exactly 'editor' is a member.
export const roleOf = (user: { role?: string | null }): AccountRole => (user.role === 'editor' ? 'editor' : 'member')

// What each role may do through Better Auth's admin routes. An editor changes
// roles and deactivates people, and nothing else: listing or getting users would
// hand them email addresses, and impersonating would let them write as someone else.
export const ROLE_RIGHTS = {
  member: defaultAc.newRole({ user: [], session: [] }),
  editor: defaultAc.newRole({ user: ['set-role', 'ban'], session: [] }),
} satisfies Record<AccountRole, unknown>

// What an editor chooses for someone's reviews when deactivating them, and when
// reactivating them. Sent beside the user id to Better Auth's ban and unban
// routes, which ignore it; the Worker's hooks read it.
export const ON_DEACTIVATE = ['keep', 'stop'] as const
export const ON_REACTIVATE = ['restore', 'leave'] as const
export type ReviewsOnDeactivate = (typeof ON_DEACTIVATE)[number]
export type ReviewsOnReactivate = (typeof ON_REACTIVATE)[number]
