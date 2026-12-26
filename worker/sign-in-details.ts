import { SIGN_IN_DETAILS_DAYS } from '../shared/instance.ts'

const DAY_MS = 86_400_000

// Clears the IP address and browser kept with each sign-in older than the limit.
// The session stays, so nobody is signed out. Better Auth's own adapter would
// set updatedAt on every row it cleared, which /editors/accounts shows as last seen, so
// this is SQL. Better Auth deletes a rate-limit count, whose key holds an IP
// address, only when the same address comes back, so old ones are deleted here.
export async function clearSignInDetails(db: D1Database, now: Date): Promise<{ sessions: number; rate_limits: number }> {
  const limit = new Date(now.getTime() - SIGN_IN_DETAILS_DAYS * DAY_MS)
  const [sessions, counts] = await db.batch([
    db
      .prepare(`UPDATE auth_sessions SET "ipAddress" = NULL, "userAgent" = NULL WHERE "createdAt" < ? AND ("ipAddress" IS NOT NULL OR "userAgent" IS NOT NULL)`)
      .bind(limit.toISOString()),
    db.prepare(`DELETE FROM auth_rate_limits WHERE "lastRequest" < ?`).bind(limit.getTime()),
  ])
  return { sessions: sessions.meta.changes, rate_limits: counts.meta.changes }
}
