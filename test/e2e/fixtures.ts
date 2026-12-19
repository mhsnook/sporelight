import { expect, type APIRequestContext, type Browser, type Cookie, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { query } from './db.ts'

// "Today" in the app is the browser's date, and the next-term toggle only shows
// while a body's next term lies ahead. Fixing the clock keeps these flows
// meaning the same thing after the 120th Congress starts on 2027-01-03.
export const TODAY = new Date('2026-11-19T15:00:00Z')

// The editor every flow signs in as. global-setup.ts makes them the first editor and keeps their session here.
export const EDITOR_EMAIL = 'flow-editor@example.org'
export const EDITOR_STATE = fileURLToPath(new URL('../../playwright/.auth/editor.json', import.meta.url))
const editorCookies = () => (JSON.parse(readFileSync(EDITOR_STATE, 'utf8')) as { cookies: Cookie[] }).cookies

// The flows' editor's person id, which their reviews are written under.
export const editorId = () => query<{ id: string }>(`SELECT id FROM auth_users WHERE email = '${EDITOR_EMAIL}'`)[0].id

// A page signed in as the flows' editor, in a context of its own.
export async function editorPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ storageState: EDITOR_STATE })
  return context.newPage()
}

// Signs the page's context in as the editor, then opens the review queue.
export async function signInAsEditor(page: Page) {
  await page.context().addCookies(editorCookies())
  await page.goto('/news/review')
  await expect(page.getByRole('heading', { name: 'Review queue' })).toBeVisible()
}

// Writes batches through the party endpoint, as the editor's browser does.
export const partyWrite = (request: APIRequestContext, data: unknown) =>
  request.post('/parties/tracker/main?proto=party-db', { headers: { cookie: editorCookies().map((c) => `${c.name}=${c.value}`).join('; ') }, data })

// Locally the email binding delivers nothing, so the code is read from where
// Better Auth keeps it: `<code>:<attempts>`, under the address it was sent to.
export const codeFor = (email: string) => query<{ value: string }>(`SELECT value FROM auth_verifications WHERE identifier = 'sign-in-otp-${email}'`)[0].value.split(':')[0]

// Signs a new address in through the sign-in dialog, once something on the page
// has opened it. A first sign-in is then asked for a display name: `name` saves
// one, and without it the dialog is answered "Not now", unless `askedForName` is
// 'leave' for a flow that answers it itself.
export async function signInWithCode(page: Page, email: string, { name, askedForName = 'answer' }: { name?: string; askedForName?: 'answer' | 'leave' } = {}) {
  const signIn = page.getByRole('dialog').filter({ hasText: 'We email you a code' })
  await signIn.getByLabel('Email address').fill(email)
  await signIn.getByRole('button', { name: 'Email me a code' }).click()
  await expect(signIn.getByText('We sent a six-digit code to the address you gave.')).toBeVisible()
  await signIn.getByLabel('Code').fill(codeFor(email))
  await signIn.getByRole('button', { name: 'Sign in' }).click()
  await expect(signIn).toBeHidden()
  if (askedForName === 'leave') return
  const naming = page.getByRole('dialog').filter({ hasText: 'Pick a display name' })
  try {
    await expect(naming).toBeVisible()
  } catch (e) {
    // This has failed in CI and never locally, and CI's page snapshot is an artifact few can open. Print what decides whether the dialog opens.
    console.log('name dialog did not open. people:', JSON.stringify(query(`SELECT id, kind, display_name, created_at FROM people ORDER BY created_at DESC LIMIT 3`)))
    console.log('session:', await page.evaluate(() => fetch('/api/auth/get-session').then((r) => `${r.status} ${r.ok}`)))
    console.log('session storage:', await page.evaluate(() => JSON.stringify({ ...sessionStorage })))
    console.log('dialogs:', await page.locator('dialog[open]').allInnerTexts())
    console.log(
      'browser people:',
      await page.evaluate(async () => {
        const { db } = (await import('/src/lib/db.ts' as string)) as { db: { people: { size: number; status: string; toArray: { id: string; display_name: string | null; created_at: string }[] } } }
        const session = await fetch('/api/auth/get-session').then((r) => r.json() as Promise<{ user?: { id: string } } | null>)
        const rows = db.people.toArray
        return JSON.stringify({ size: db.people.size, status: db.people.status, me: session?.user?.id, hasMe: rows.some((r) => r.id === session?.user?.id), newest: [...rows].sort((x, y) => y.created_at.localeCompare(x.created_at)).slice(0, 3).map((r) => r.id) })
      }),
    )
    throw e
  }
  if (name) {
    await naming.getByLabel('Display name').fill(name)
    await naming.getByRole('button', { name: 'Save' }).click()
  } else {
    await naming.getByRole('button', { name: 'Not now' }).click()
  }
  await expect(naming).toBeHidden()
}
