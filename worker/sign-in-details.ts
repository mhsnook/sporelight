import { SIGN_IN_DETAILS_DAYS } from '../shared/instance.ts'
import { auth } from './auth.ts'

const DAY_MS = 86_400_000

// Clears the IP address and browser kept with each sign-in older than the limit.
// The session stays, so nobody is signed out, and /admin can still say when they
// were last seen. Better Auth deletes a rate-limit count, whose key holds an IP
// address, only when the same address comes back, so old ones are deleted here.
export async function clearSignInDetails(env: Env, now: Date): Promise<{ sessions: number; rate_limits: number }> {
  const limit = new Date(now.getTime() - SIGN_IN_DETAILS_DAYS * DAY_MS)
  const { adapter } = await auth(env).$context
  const sessions = await adapter.updateMany({
    model: 'session',
    where: [
      { field: 'createdAt', operator: 'lt', value: limit },
      { field: 'ipAddress', operator: 'ne', value: null, connector: 'OR' },
      { field: 'userAgent', operator: 'ne', value: null, connector: 'OR' },
    ],
    update: { ipAddress: null, userAgent: null },
  })
  const rate_limits = await adapter.deleteMany({ model: 'rateLimit', where: [{ field: 'lastRequest', operator: 'lt', value: limit.getTime() }] })
  return { sessions, rate_limits }
}
