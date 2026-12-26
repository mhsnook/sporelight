import { expect, test, type Page, type Request, type Route } from '@playwright/test'
import { query } from './db.ts'
import { editorPage, sendCodeBack, signInWithCode } from './fixtures.ts'

// Beside the flows' own editor: a second editor, a deactivated one, a member and an agent.
const stamp = Date.now()
const account = (kind: string, { role = 'member', banned = 0, isAgent = 0 }) => ({ id: `setup-${kind}-${stamp}`, email: `setup-${kind}-${stamp}@example.org`, role, banned, isAgent })
const secondEditor = account('editor', { role: 'editor' })
const deactivated = account('deactivated', { role: 'editor', banned: 1 })
const member = account('member', {})
const accounts = [secondEditor, deactivated, member, account('agent', { isAgent: 1 })]
const ids = accounts.map((a) => `'${a.id}'`).join()

test.beforeAll(() => {
  const now = new Date().toISOString()
  const users = accounts.map((a) => `('${a.id}', '', '${a.email}', 1, '${now}', '${now}', '${a.role}', ${a.banned}, ${a.isAgent})`)
  const people = accounts.map((a) => `('${a.id}', '${a.isAgent ? 'agent' : 'person'}', '${a.id}', '${a.role}', ${a.banned ? `'${now}'` : 'NULL'}, '${now}')`)
  query(`INSERT INTO auth_users (id, name, email, emailVerified, createdAt, updatedAt, role, banned, isAnonymous) VALUES ${users.join()};
    INSERT INTO people (id, kind, display_name, role, deactivated_at, created_at) VALUES ${people.join()}`)
})
test.afterAll(() => {
  query(`DELETE FROM auth_sessions WHERE userId IN (${ids}); DELETE FROM people WHERE id IN (${ids}); DELETE FROM auth_users WHERE id IN (${ids})`)
})

// Better Auth sends an address three codes a minute, so each test signs in from its own.
let lastIp = 0
const ownAddress = () => ({ 'cf-connecting-ip': `10.20.0.${++lastIp}` })
test.beforeEach(({ page }) => page.setExtraHTTPHeaders(ownAddress()))

const OFFER = /first editor|no editor/i

const begin = (page: Page) => page.getByRole('button', { name: 'Set up this site' }).click()

const isCheck = (req: Request) => new URL(req.url()).pathname === '/api/setup'
const checkSettled = (page: Page) => Promise.race([page.waitForEvent('requestfinished', isCheck), page.waitForEvent('requestfailed', isCheck)])

// Opens /editors as someone who is not an editor, and looks for the offer before and after the check is answered.
async function editorsAreaOffersNothing(page: Page) {
  const answered = checkSettled(page)
  await page.goto('/editors')
  await expect(page.getByRole('heading', { name: 'Editors only' })).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText(OFFER)
  await answered
  await expect(page.getByRole('main')).not.toContainText(OFFER)
}

const tabComesBack = (page: Page) => page.locator('html').evaluate((html) => html.ownerDocument.dispatchEvent(new Event('visibilitychange')))

async function signInFromMain(page: Page, email: string) {
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click()
  await signInWithCode(page, email, { askedForName: 'leave' })
}

test('on a site with editors, /setup says so and offers nothing', async ({ page }) => {
  await page.goto('/setup')
  await expect(page.getByText('This site already has an editor.')).toBeVisible()
  await expect(page.getByLabel('Email address')).toHaveCount(0)
})

test('on a site with editors, an editor opening /editors signed out is asked to sign in and never offered to be the first', async ({ page }) => {
  await editorsAreaOffersNothing(page)
  await expect(page.getByText('This page is for editors. Sign in to open it.')).toBeVisible()

  await signInFromMain(page, secondEditor.email)
  await expect(page.getByRole('heading', { level: 1, name: 'Editors' })).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText(OFFER)
})

test('on a site with editors, a member is not offered to be the first on /editors, and a deactivated editor cannot sign in', async ({ page }) => {
  await editorsAreaOffersNothing(page)
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click()
  const dialog = await sendCodeBack(page, deactivated.email)
  await expect(dialog.getByText('That code did not work.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Use another address' }).click()

  await signInWithCode(page, member.email, { askedForName: 'leave' })
  await expect(page.getByText('An editor can make you one from the Editors area.')).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText(OFFER)
})

test('neither page offers the first editor’s place when the check is refused, broken or cut off, and /setup can ask again', async ({ page }) => {
  const failures: ((route: Route) => Promise<void>)[] = [
    (route) => route.fulfill({ status: 429, json: { error: 'Too many requests.' } }),
    (route) => route.fulfill({ status: 500, json: { needed: true } }),
    (route) => route.fulfill({ status: 500, contentType: 'text/html', body: '<h1>Error 1101</h1>' }),
    (route) => route.fulfill({ json: {} }),
    (route) => route.abort(),
  ]
  let fail = failures[0]
  await page.route('**/api/setup', (route) => fail(route))
  await editorsAreaOffersNothing(page)
  for (fail of failures.slice(1)) {
    const answered = checkSettled(page)
    await tabComesBack(page)
    await answered
    await expect(page.getByRole('main')).not.toContainText(OFFER)
  }

  fail = failures[0]
  await page.goto('/setup')
  const couldNotCheck = page.getByText('Whether this site already has an editor could not be checked.')
  await expect(couldNotCheck).toBeVisible()
  for (fail of failures.slice(1)) {
    const answered = checkSettled(page)
    await page.getByRole('button', { name: 'Try again' }).click()
    await answered
    await expect(couldNotCheck).toBeVisible()
    await expect(page.getByLabel('Email address')).toBeHidden()
  }
  await page.unroute('**/api/setup')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('This site already has an editor.')).toBeVisible()
})

test('while the check is out, neither page offers the first editor’s place', async ({ page }) => {
  await page.route('**/api/setup', () => {})
  await page.goto('/setup')
  await expect(page.getByText('Checking this site…')).toBeVisible()
  await expect(page.getByLabel('Email address')).toBeHidden()
  const asked = page.waitForRequest('**/api/setup')
  await page.goto('/editors')
  await asked
  await expect(page.getByRole('heading', { name: 'Editors only' })).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText(OFFER)
})

test('a site with no editor offers it from /editors, and an open /setup withdraws it once there is one', async ({ page }) => {
  await page.route('**/api/setup', (route) => route.fulfill({ json: { needed: true } }))
  await page.goto('/editors')
  await page.getByRole('link', { name: 'Make the first editor' }).click()
  await begin(page)
  await expect(page.getByText('Enter your email and you will be its first editor.')).toBeVisible()

  await page.unroute('**/api/setup')
  await tabComesBack(page)
  await expect(page.getByText('This site already has an editor.')).toBeVisible()
  await expect(page.getByLabel('Email address')).toHaveCount(0)
})

test('someone who leaves /setup to read the code comes back to the same step, also when the check fails at first', async ({ page }) => {
  let online = true
  await page.route('**/api/setup', (route) => (online ? route.fulfill({ json: { needed: true } }) : route.abort()))
  await page.goto('/setup')
  await begin(page)
  await page.getByLabel('Email address').fill(`setup-new-${stamp}@example.org`)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  const code = page.getByLabel('Code')
  await expect(code).toBeVisible()

  online = false
  await tabComesBack(page)
  const again = page.getByRole('button', { name: 'Try again' })
  await expect(again).toBeVisible()
  await expect(code).toBeHidden()
  online = true
  await again.click()
  await expect(code).toBeVisible()
})

test('/start tells the person who set the site up that they are its first editor, and nobody else signed in later in the same tab', async ({ browser }) => {
  const page = await editorPage(browser)
  await page.setExtraHTTPHeaders(ownAddress())
  // The flows' editor already holds the role, so only the Worker's two answers are stood in for.
  await page.route('**/api/setup', (route) => route.fulfill({ json: route.request().method() === 'POST' ? { ok: true } : { needed: true } }))
  await page.goto('/setup')
  await begin(page)
  await page.getByRole('button', { name: 'Make this account the editor' }).click()
  const welcome = page.getByText('You are this site’s first editor.')
  await expect(page).toHaveURL(/\/start$/)
  await expect(welcome).toBeVisible()

  await page.context().clearCookies()
  await page.reload()
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click()
  await signInWithCode(page, secondEditor.email, { askedForName: 'leave' })
  await expect(page.getByRole('heading', { level: 1, name: 'Getting started' })).toBeVisible()
  await expect(welcome).toHaveCount(0)
  await page.context().close()
})

test('a request to be the first editor that does not get through can be sent again', async ({ browser }) => {
  const page = await editorPage(browser)
  let reachable = false
  await page.route('**/api/setup', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { needed: true } })
    return reachable ? route.fulfill({ json: { ok: true } }) : route.abort()
  })
  await page.goto('/setup')
  await begin(page)
  await page.getByRole('button', { name: 'Make this account the editor' }).click()
  await expect(page.getByText('Whether this site already has an editor could not be checked.')).toBeVisible()
  reachable = true
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page).toHaveURL(/\/start$/)
  await page.context().close()
})
