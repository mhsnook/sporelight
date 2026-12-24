import { expect, test, type Page } from '@playwright/test'
import type { Instance } from '../../shared/instance.ts'
import { TODAY } from './fixtures.ts'

const INSTANCE: Instance = {
  contact: true,
  source_url: 'https://github.com/example/sporelight-copy',
  retention: { sign_in_details_days: 9 },
  services: [
    { id: 'host', name: 'Example Hosting', purpose: 'Hosts the site.' },
    { id: 'model', name: 'Example Models', purpose: 'Runs the model that reads articles.', note: 'Keeps nothing it is sent.' },
  ],
}

// What /api/instance answers. Null stands for an instance that does not have it.
const instanceSays = (page: Page, instance: Instance | null) =>
  page.route('**/api/instance', (route) => (instance ? route.fulfill({ json: instance }) : route.fulfill({ status: 404, body: 'not found' })))

const contentsOf = (page: Page) => page.getByRole('navigation', { name: 'On this page' })

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
  await instanceSays(page, INSTANCE)
})

// The page is open at a section: its heading is on screen, and the address names it.
async function expectSection(page: Page, id: string, heading: string) {
  await expect(page).toHaveURL(new RegExp(`/about(\\?[^#]*)?#${id}$`))
  await expect(page.getByRole('heading', { level: 2, name: heading, exact: true })).toBeInViewport()
}

test('the footer opens the About page from any page, and every link on it leads somewhere', async ({ page }) => {
  for (const from of ['/', '/questions', '/news', '/q/free-ferry']) {
    await page.goto(from)
    await page.getByRole('contentinfo').getByRole('link', { name: 'About and method' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'About and method' })).toBeVisible()
  }

  const main = page.getByRole('main')
  await expect(main.getByRole('link', { name: 'Sporelight', exact: true })).toHaveAttribute('href', INSTANCE.source_url)
  const hrefs = await main.getByRole('link').evaluateAll((links) => [...new Set(links.map((a) => a.getAttribute('href')!))])
  const anchors = hrefs.filter((href) => href.includes('#'))
  expect(anchors.length).toBeGreaterThan(0)
  for (const href of anchors) await expect(main.locator(`section[id="${href.split('#')[1]}"]`)).toHaveCount(1)
  await main.getByRole('link', { name: 'profile' }).click()
  await expect(page).toHaveURL(/\/profile/)
})

test('a section opens from the contents, from the footer, and from its address', async ({ page }) => {
  const heading = 'How to calculate a position'
  await page.goto('/about')
  await expect(page).toHaveTitle('About · Sporelight')
  await contentsOf(page).getByRole('link', { name: heading }).click()
  await expectSection(page, 'positions', heading)

  await page.goto('/questions')
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click()
  await expectSection(page, 'privacy', 'Privacy')

  // Again, from the footer below it: the address does not change, and the page still moves.
  await page.getByRole('contentinfo').scrollIntoViewIfNeeded()
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click()
  await expectSection(page, 'privacy', 'Privacy')

  await page.goto('/about#contribute')
  await expectSection(page, 'contribute', 'Adding or disputing something')
})

test('the list of sections stays beside the text and marks the one being read, down to the last', async ({ page }) => {
  await page.goto('/about')
  const contents = contentsOf(page)
  const current = contents.locator('[aria-current]')
  await expect(current).toHaveText('What is this site?')

  // Scrolling, not following a link.
  await page.locator('#positions').evaluate((section) => section.scrollIntoView())
  await expect(current).toHaveText('How to calculate a position')
  await expect(contents).toBeInViewport({ ratio: 1 })

  await contents.getByRole('link', { name: 'Adding or disputing something' }).click()
  await expect(current).toHaveText('Adding or disputing something')
  await expect(page).toHaveURL(/#contribute$/)

  // The end of the page, in a window tall enough to show the last sections together.
  await page.setViewportSize({ width: 1280, height: 1800 })
  await page.locator('html').evaluate((html) => html.scrollTo(0, html.scrollHeight))
  await expect(current).toHaveText('Privacy')
})

test('the page fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/about')
  await expect(page.getByRole('heading', { level: 1, name: 'About and method' })).toBeVisible()
  expect(await page.locator('html').evaluate((html) => html.scrollWidth <= html.clientWidth)).toBe(true)
})

test('the page names the site, the services it uses and how long sign-in details are kept, as the instance says them', async ({ page }) => {
  await page.goto('/about')
  await expect(page.locator('#what')).toContainText(`${new URL(page.url()).host} is an instance of a tool called Sporelight`)
  await expect(page.locator('#services')).toContainText('Example HostingHosts the site.')
  await expect(page.locator('#services')).toContainText('Runs the model that reads articles. Keeps nothing it is sent.')
  await expect(page.locator('#privacy')).toContainText('delete them after 9 days')
})

test('a reader writes to the maintainers, keeps what they wrote when it is refused, and asks for a removal from a form of its own', async ({ page }) => {
  let status = 429
  const sent: unknown[] = []
  await page.route('**/api/contact', (route) => {
    sent.push(route.request().postDataJSON())
    return route.fulfill({ status, body: '' })
  })
  await page.goto('/about')
  await page.getByRole('button', { name: 'Contact the maintainers' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Message').fill('Hello there')

  // Closed by accident, the message is still there.
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: 'Contact the maintainers' }).click()
  await expect(dialog.getByLabel('Message')).toHaveValue('Hello there')

  const send = dialog.getByRole('button', { name: 'Send' })
  const refusals: [number, string][] = [[429, 'a lot of messages in a short time'], [400, 'Check the message'], [503, 'The mailbox could not take the message'], [500, 'Something went wrong']]
  for (const [answer, says] of refusals) {
    status = answer
    await send.click()
    await expect(dialog.getByRole('alert')).toContainText(says)
    await expect(dialog.getByLabel('Message')).toHaveValue('Hello there')
  }

  status = 204
  await dialog.getByLabel('Where can we reply?').fill('reader@example.org')
  await send.click()
  await expect(dialog.getByRole('heading', { name: 'Message sent' })).toBeVisible()
  await expect(dialog).toContainText('reader@example.org')
  expect(sent.at(-1)).toEqual({ topic: 'general', message: 'Hello there', reply_to: 'reader@example.org', website: '' })
  await dialog.getByRole('button', { name: 'Done' }).click()

  await page.getByRole('button', { name: 'Ask for something to be removed' }).click()
  await expect(dialog.getByLabel('Message')).toHaveValue('')
  await dialog.getByLabel('Message').fill('Please take this down')
  await send.click()
  await expect(dialog).toContainText('You left no address')
  expect(sent.at(-1)).toEqual({ topic: 'removal', message: 'Please take this down', website: '' })
})

test('a site with no mailbox says so and offers no form', async ({ page }) => {
  await instanceSays(page, { ...INSTANCE, contact: false })
  await page.goto('/about')
  await expect(page.locator('#what')).toContainText('have not set up an incoming mailbox')
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)
})

test('where the instance says nothing about itself, the page leaves out what depends on it', async ({ page }) => {
  await instanceSays(page, null)
  await page.goto('/about')
  await expect(page.locator('#what')).toContainText('run independently by its own maintainers')
  await expect(page.locator('#what')).not.toContainText('mailbox')
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)
  await expect(contentsOf(page).getByRole('link', { name: 'Other services used' })).toHaveCount(0)
  await expect(page.locator('#services')).toHaveCount(0)
  await expect(page.locator('#privacy')).toContainText('IP address and browser details of each sign-in. A cookie')

  // Asked again on the next visit, without a reload.
  await instanceSays(page, INSTANCE)
  await page.getByRole('main').getByRole('link', { name: 'profile' }).click()
  await expect(page).toHaveURL(/\/profile/)
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click()
  await expect(page.getByRole('main').getByRole('button', { name: 'Contact the maintainers' })).toBeVisible()
})

test('a form closed while its message is sending says it was sent when it is opened again', async ({ page }) => {
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route('**/api/contact', async (route) => {
    await held
    await route.fulfill({ status: 204 })
  })
  await page.goto('/about')
  const open = page.getByRole('button', { name: 'Contact the maintainers' })
  const dialog = page.getByRole('dialog')
  await open.click()
  await dialog.getByLabel('Message').fill('Hello there')
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByRole('button', { name: 'Sending…' })).toBeVisible()
  await expect(dialog.getByLabel('Message')).not.toBeEditable()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  const answered = page.waitForResponse('**/api/contact')
  answer()
  await answered

  await open.click()
  await expect(dialog.getByRole('heading', { name: 'Message sent' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await open.click()
  await expect(dialog.getByLabel('Message')).toHaveValue('')
})
