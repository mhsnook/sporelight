import { expect, test, type Page } from '@playwright/test'
import { datesIn } from '../../shared/dates.ts'
import type { Instance } from '../../shared/instance.ts'
import { DEFAULT_DATE_STYLE, dayIn } from '../../shared/schema.ts'
import { query } from './db.ts'
import { editorId, editorPage, insert, openAccountMenu, partyWrite, signInWithCode, TODAY } from './fixtures.ts'

test('an editor makes a signed-in member an editor from /editors/accounts, and the member then sees the editor links', async ({ page, browser }) => {
  const stamp = Date.now()
  const name = `Promoted ${stamp}`
  await page.goto('/')
  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click()
  await signInWithCode(page, `promoted-${stamp}@example.org`, { name })
  await page.goto('/profile')
  const profile = page.getByRole('main')
  await expect(profile.getByText(name, { exact: true })).toBeVisible()
  await expect(profile.getByText('Member', { exact: true })).toBeVisible()
  const [{ createdAt }] = query<{ createdAt: string }>(`SELECT createdAt FROM auth_users WHERE email = 'promoted-${stamp}@example.org'`)
  const joined = datesIn(DEFAULT_DATE_STYLE).formatDate(createdAt)
  await expect(profile.getByText(joined, { exact: true })).toBeVisible()
  await expect((await openAccountMenu(page)).getByRole('menuitem')).toHaveText(['Your profile', 'Sign out'])
  await page.goto('/editors')
  await expect(page.getByRole('heading', { name: 'Editors only' })).toBeVisible()

  const editor = await editorPage(browser)
  await editor.goto('/editors/accounts')
  await expect(editor.getByRole('navigation', { name: 'Editors' })).toBeVisible()
  await expect(editor.getByRole('listitem').filter({ hasText: name }).getByText(joined, { exact: true })).toBeVisible()
  await editor.getByLabel(`Role of ${name}`).selectOption('editor')
  await expect(editor.getByLabel(`Role of ${name}`)).toHaveValue('editor')

  // The room closes the member's socket so it reconnects as an editor; the Worker tests cover that. Under the
  // Vite dev server the browser is not told of the close, so this page is reloaded.
  await page.reload()
  await expect((await openAccountMenu(page)).getByRole('menuitem')).toHaveText(['Your profile', 'Getting started', 'Editors', 'Sign out'])
  await page.goto('/profile')
  await expect(profile.getByText('Editors also manage questions and people, and run the news search.')).toBeVisible()

  await editor.getByLabel(`Role of ${name}`).selectOption('member')
  await expect(editor.getByLabel(`Role of ${name}`)).toHaveValue('member')
  await page.reload()
  await expect((await openAccountMenu(page)).getByRole('menuitem')).toHaveText(['Your profile', 'Sign out'])
  await editor.context().close()
})

test('an editor goes from a body’s public page to a seat’s form and back, and from the list of people to a person’s form', async ({ browser }) => {
  const editor = await editorPage(browser)
  await editor.goto('/')
  await (await openAccountMenu(editor)).getByRole('menuitem', { name: 'Editors' }).click()
  await expect(editor.getByRole('heading', { level: 1, name: 'Editors' })).toBeVisible()
  await editor.getByRole('main').getByRole('link', { name: 'Questions' }).click()
  await editor.getByRole('link', { name: 'Harbor City Council', exact: true }).click()
  await expect(editor).toHaveURL(/\/b\/harbor-city-council$/)
  await expect(editor.getByRole('link', { name: 'Party colours' })).toHaveAttribute('href', '/editors/bodies/harbor-city-council#party-colors')
  await expect(editor.getByRole('link', { name: 'Add seats' })).toBeVisible()
  await editor.getByRole('region', { name: 'Seats' }).getByRole('link', { name: 'Edit Ward 4' }).click()
  await expect(editor).toHaveURL(/\/editors\/seats\/[^/]+$/)
  await expect(editor.getByRole('heading', { level: 1, name: 'Ward 4' })).toBeVisible()
  await expect(editor.getByText('This page is for editors only.')).toBeVisible()
  await expect(editor.getByRole('navigation', { name: 'Editors' })).toHaveCount(0)
  await editor.getByRole('link', { name: 'Public page: Harbor City Council' }).click()
  await editor.getByRole('link', { name: 'Edit this body' }).click()
  await expect(editor.getByRole('form', { name: 'Edit the body' })).toBeVisible()

  await editor.goto('/people')
  await expect(editor.getByRole('link', { name: 'Add an office held at large' })).toHaveAttribute('href', '/editors/offices/new')
  const search = editor.getByLabel('Find someone')
  await search.fill('nobody by this name')
  await expect(editor.getByText('0 people', { exact: true })).toBeVisible()
  await search.fill('whitlock')
  const found = editor.getByRole('listbox').getByRole('option')
  await expect(found).toHaveText([/^Tomas Whitlock/])
  await found.click()
  await expect(editor).toHaveURL(/\/p\/tomas-whitlock$/)
  await editor.getByRole('link', { name: 'Edit Tomas Whitlock' }).click()
  await expect(editor).toHaveURL(/\/editors\/people\/tomas-whitlock$/)
  await expect(editor.getByRole('link', { name: 'Public page: Tomas Whitlock' })).toBeVisible()
  await editor.context().close()
})

test('an editor finds a person from the keyboard: arrows move, Escape clears, and Enter opens the person’s page', async ({ browser }) => {
  const editor = await editorPage(browser)
  await editor.goto('/people')
  const search = editor.getByRole('combobox', { name: 'Find someone' })
  const found = editor.getByRole('listbox').getByRole('option')
  await search.focus()
  await editor.keyboard.type('sato')
  await expect(found.first()).toContainText('Bartholomew Sato')
  await expect(found.first()).toContainText('Ward 6')
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(found).toHaveCount(0)

  // More people match than are listed, and the count says so.
  await editor.keyboard.type('harbor forward')
  await expect(found).toHaveCount(5)
  await search.fill('ward')
  await expect(editor.getByText(/^The first 8 of \d+$/)).toBeVisible()
  await expect(found).toHaveCount(8)

  await search.press('ArrowDown')
  await expect(search).toHaveAttribute('aria-activedescendant', (await found.nth(1).getAttribute('id'))!)
  const address = (await found.nth(1).getAttribute('href'))!
  await search.press('Enter')
  await expect(editor).toHaveURL(new RegExp(`${address}$`))
  await editor.context().close()
})

test('the sidebar stays in view down a long page, marks the page a record belongs to, and lists no page that is not a setting', async ({ browser }) => {
  const editor = await editorPage(browser)
  await editor.setViewportSize({ width: 1280, height: 600 })
  const sidebar = editor.getByRole('navigation', { name: 'Editors' })
  const current = sidebar.locator('[aria-current]')
  await editor.goto('/editors/news-reader')
  await editor.getByRole('main').getByRole('region').last().scrollIntoViewIfNeeded()
  await expect(editor.getByRole('banner')).not.toBeInViewport()
  await expect(sidebar.getByRole('link', { name: 'Accounts' })).toBeInViewport()
  await expect(current).toHaveText(['News reader'])
  await editor.goto(`/editors/accounts/${editorId()}`)
  await expect(current).toHaveText(['Accounts'])

  await sidebar.getByRole('link', { name: 'Editors' }).click()
  await expect(editor.getByRole('heading', { level: 1, name: 'Editors' })).toBeVisible()
  await expect(current).toHaveText(['Editors'])
  await expect(sidebar.getByRole('link')).toHaveText(['Editors', 'General', 'Accounts', 'Trust', 'News reader', 'Advanced search'])
  await expect(editor.getByRole('main').locator('ul.card').getByRole('link')).toHaveText([/^General/, /^Accounts/, /^Trust/, /^News reader/, /^Advanced search/])
  await editor.context().close()
})

test('on a phone /editors is the list, and each page under it has a bar that names the page and opens the same list', async ({ browser }) => {
  const editor = await editorPage(browser)
  await editor.setViewportSize({ width: 390, height: 844 })
  const bar = editor.getByRole('navigation', { name: 'Editors' })
  await editor.goto('/editors')
  const general = editor.getByRole('main').getByRole('link', { name: /^General/ })
  await expect(general).toContainText('UTC')
  await expect(bar).toHaveCount(0)
  await general.click()

  const opener = bar.getByRole('button')
  await expect(opener).toHaveAccessibleName(/General$/)
  await expect(opener).toHaveAttribute('aria-expanded', 'false')
  await expect(bar.getByRole('link')).toHaveText(['Editors'])
  await opener.click()
  await expect(bar.locator('[aria-current]')).toHaveText(['General'])
  await bar.getByRole('link', { name: 'Accounts' }).click()
  await expect(editor.getByRole('heading', { level: 1, name: /^Accounts/ })).toBeVisible()
  await expect(opener).toHaveAccessibleName(/Accounts$/)
  await expect(opener).toHaveAttribute('aria-expanded', 'false')
  await bar.getByRole('link', { name: 'Editors' }).click()
  await expect(editor).toHaveURL(/\/editors$/)
  await editor.context().close()
})

test('the addresses the editors’ pages had before lead to where they are now, with their search values and hashes', async ({ browser }) => {
  const editor = await editorPage(browser)
  const moved = {
    '/admin': '/editors',
    '/admin?as=2027-01-03#people': '/people?as=2027-01-03#people',
    '/editors/bodies#at-large': '/people#at-large',
    '/editors/questions?as=2027-01-03': '/questions?as=2027-01-03',
    '/admin/bodies/us-congress?q=sto#seats': '/editors/bodies/us-congress?q=sto#seats',
    '/admin/people/tomas-whitlock': '/editors/people/tomas-whitlock',
    '/news/reader': '/editors/news-reader',
    '/news/runs?run=no-such-run': '/editors/news-reader?tab=past-searches&run=no-such-run',
    '/editors/news-runs?run=no-such-run': '/editors/news-reader?tab=past-searches&run=no-such-run',
  }
  for (const [before, now] of Object.entries(moved)) {
    await editor.goto(before)
    await expect(editor.getByRole('heading', { level: 1 })).toBeVisible()
    expect(editor.url().replace(new URL(editor.url()).origin, '')).toBe(now)
  }
  await editor.context().close()
})

test('the Trust page states who can change content, as a choice that cannot be changed', async ({ browser }) => {
  const editor = await editorPage(browser)
  await editor.goto('/editors/trust')
  const choices = editor.getByRole('group', { name: 'Who can change content' }).getByRole('radio')
  await expect(choices).toHaveCount(1)
  await expect(choices).toHaveAccessibleName(/^Editors only\./)
  await expect(choices).toBeChecked()
  await expect(choices).toBeDisabled()
  await editor.context().close()
})

test('advanced search finds a question, a roster and a person by typing, each leading to its public page', async ({ browser }) => {
  const editor = await editorPage(browser)
  const pages = [
    { box: 'Questions', typed: 'fare-free', found: /^Fare-free ferry/, address: '/q/free-ferry' },
    { box: 'Rosters', typed: 'port auth', found: /^Harbor Port Authority Board/, address: '/b/harbor-port-authority' },
    { box: 'People', typed: 'whitlock', found: /^Tomas Whitlock/, address: '/p/tomas-whitlock' },
  ]
  await editor.goto('/editors/search')
  for (const { box, typed, found, address } of pages) {
    await editor.getByRole('combobox', { name: box }).fill(typed)
    await expect(editor.getByRole('option').first()).toHaveText(found)
    await expect(editor.getByRole('option').first()).toHaveAttribute('href', address)
    if (box !== 'People') await editor.keyboard.press('Escape')
  }
  await editor.keyboard.press('Enter')
  await expect(editor.getByRole('heading', { level: 1, name: 'Tomas Whitlock' })).toBeVisible()
  await editor.context().close()
})

test('the General page leads to getting started, and says which outside services the site uses and whether the contact form has a mailbox, with the setting behind each', async ({ browser }) => {
  const editor = await editorPage(browser)
  const instance = (await (await editor.request.get('/api/instance')).json()) as Instance
  await editor.goto('/editors/site')
  await expect(editor.getByRole('main').getByRole('link', { name: 'Getting started' })).toHaveAttribute('href', '/start')
  const connections = editor.getByRole('region', { name: 'Contact and connections' })
  for (const { name } of instance.services) await expect(connections.getByText(name, { exact: true })).toBeVisible()
  await expect(connections).toContainText('ARCHIVE_ORG_KEY')

  const contactForm = connections.locator('dl > div').filter({ has: editor.getByText('Contact form', { exact: true }) })
  await expect(contactForm).toContainText('CONTACT_TO')
  await expect(contactForm).toContainText(instance.contact ? 'It has a mailbox' : 'Not offered')
  await editor.route('**/api/instance', (route) => route.fulfill({ json: { ...instance, contact: !instance.contact } }))
  await editor.reload()
  await expect(contactForm).toContainText(instance.contact ? 'Not offered' : 'It has a mailbox')

  await editor.unroute('**/api/instance')
  await editor.route('**/api/instance', (route) => route.fulfill({ status: 500 }))
  await editor.reload()
  await expect(connections).toContainText('could not be read')
  await editor.context().close()
})

// On /questions, what an editor does with a question is under its card, in the same item of the list.
const onQuestions = (page: Page, title: string) => page.getByRole('listitem').filter({ has: page.getByRole('link', { name: title }) })

test('an editor archives a question on /questions, which leaves it for everyone else while its page still works, and unarchives it', async ({ page, browser }) => {
  const editor = await editorPage(browser)
  await editor.goto('/questions')
  const row = onQuestions(editor, 'Whether to support keeping the cruise ship berth fee')
  await row.getByRole('button', { name: 'Archive' }).click()
  await expect(editor.getByRole('region', { name: /^Archived/ }).getByText('Whether to support keeping the cruise ship berth fee')).toBeVisible()

  await page.goto('/questions')
  await expect(page.getByRole('heading', { name: 'Whether to support a fare-free harbor ferry' }).first()).toBeVisible()
  await expect(page.getByText('Whether to support keeping the cruise ship berth fee')).toHaveCount(0)
  // Nothing an editor has is shown to anyone else.
  const main = page.getByRole('main')
  await expect(main.getByText(/in the news|^Archived/i)).toHaveCount(0)
  await expect(main.getByRole('button')).toHaveCount(0)
  await expect(main.getByRole('link', { name: /^(Edit|Review|Add)\b/ })).toHaveCount(0)
  await page.goto('/q/berth-fee')
  await expect(page.getByRole('heading', { name: 'Whether to support keeping the cruise ship berth fee' })).toBeVisible()

  await row.getByRole('button', { name: 'Unarchive' }).click()
  await expect(editor.getByRole('heading', { name: /Archived/ })).toHaveCount(0)
  await editor.context().close()
})

test('an editor opens a question on /questions to find its sub-questions, and edits and archives them there', async ({ browser }) => {
  const editor = await editorPage(browser)
  await editor.goto('/questions')
  const ferry = onQuestions(editor, 'Whether to support a fare-free harbor ferry').first()
  // The innermost row, as the question's own list item holds it too.
  const ordinance = onQuestions(editor, 'Whether to support Ordinance 26-114').last()
  await expect(ferry.getByText('In the news', { exact: true }).first()).toBeVisible()
  await expect(onQuestions(editor, 'Whether to support keeping the cruise ship berth fee').locator('summary')).toHaveCount(0)

  await ferry.getByText('1 measure, 1 ask under Fare-free ferry').click()
  await expect(ferry.getByRole('listitem')).toHaveCount(2)
  await expect(ordinance).toContainText('measure')
  await expect(onQuestions(editor, 'Whether to support publishing the fiscal note before the vote').last()).toContainText('ask')

  // Archived on its own it leaves the group, and its row names the question it is under.
  await ordinance.getByRole('button', { name: 'Archive' }).click()
  await expect(editor.getByRole('heading', { name: 'Archived 1 sub-question', exact: true })).toBeVisible()
  await expect(ferry.getByRole('listitem')).toHaveCount(1)
  await expect(ordinance).toContainText('measure under Fare-free ferry')
  await ordinance.getByRole('button', { name: 'Unarchive' }).click()
  await expect(ferry.getByRole('listitem')).toHaveCount(2)

  await ordinance.getByRole('link', { name: 'Edit' }).click()
  await expect(editor).toHaveURL(/\/q\/[^/]*26-114\/edit$/)
  await expect(editor.getByRole('link', { name: 'Public page: Whether to support Ordinance 26-114' })).toBeVisible()
  await editor.context().close()
})

test('closing or archiving a question says how many under it stop taking evidence, and archiving takes them with it', async ({ browser }) => {
  const editor = await editorPage(browser)
  await editor.goto('/q/free-ferry/edit')
  await editor.getByRole('button', { name: 'Close this question' }).click()
  const warning = '2 questions under this one stop taking evidence'
  await expect(editor.locator('dialog[open]').getByText(`${warning} from the closing date.`)).toBeVisible()
  await editor.getByRole('button', { name: 'Cancel' }).click()

  // Viewing another day does not change what is asked: archiving acts today.
  await editor.goto('/questions?as=2027-01-03')
  const ferry = onQuestions(editor, 'Whether to support a fare-free harbor ferry').first()
  const archivedHeading = editor.getByRole('heading', { name: /^Archived/ })
  // The question's own button comes before those of the rows under it.
  await ferry.getByRole('button', { name: 'Archive' }).first().click()
  const dialog = editor.locator('dialog[open]')
  await expect(dialog.getByText(`${warning}.`)).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(archivedHeading).toHaveCount(0)

  await ferry.getByRole('button', { name: 'Archive' }).first().click()
  await dialog.getByRole('button', { name: 'Archive the question' }).click()
  try {
    await expect(editor.getByRole('heading', { name: 'Archived 1 top-level, 2 sub-questions', exact: true })).toBeVisible()
    expect(query(`SELECT count(*) AS n FROM questions WHERE parent_id = 'free-ferry' AND archived_at IS NOT NULL`)).toEqual([{ n: 0 }])
    await ferry.getByText('1 measure, 1 ask under Fare-free ferry').click()
    await expect(ferry.getByText('Archived with its question')).toHaveCount(2)

    // The news page has no option for it in its lists, and still names it when its address asks for it.
    const visitor = await browser.newPage()
    const [ordinance] = query<{ slug: string }>(`SELECT slug FROM questions WHERE id = 'free-ferry-ord-26-114'`)
    await visitor.goto(`/news?question=${ordinance.slug}`)
    await expect(visitor.getByLabel('Question')).toHaveValue(ordinance.slug)
    await visitor.close()
  } finally {
    await ferry.getByRole('button', { name: 'Unarchive' }).click()
    await expect(archivedHeading).toHaveCount(0)
  }
  await editor.context().close()
})

test('a body’s editor page lists a question’s sub-questions under it, leaves out one put to another body only, and links to edit them', async ({ browser, request }) => {
  const [ferry] = query<Record<string, unknown>>(`SELECT * FROM questions WHERE slug = 'free-ferry'`)
  const [port] = query<{ id: string }>(`SELECT id FROM bodies WHERE slug = 'harbor-port-authority'`)
  const elsewhere = `port-ask-${Date.now()}`
  const editor = await editorPage(browser)
  const made = await partyWrite(request, [insert('questions', [{ ...ferry, is_hot: false, id: elsewhere, slug: elsewhere, parent_id: ferry.id, body_id: port.id, title: elsewhere, short_title: elsewhere }])])
  expect(made.ok(), await made.text()).toBe(true)
  try {
    // The list on /questions counts the new one, so the body's page leaves it out on purpose and not because it has yet to arrive.
    await editor.goto('/questions')
    await expect(editor.getByText('2 measures, 1 ask under Fare-free ferry')).toBeVisible()
    await editor.getByRole('link', { name: 'Harbor City Council', exact: true }).click()
    await editor.getByRole('link', { name: 'Edit this body' }).click()
    const questions = editor.getByRole('region', { name: 'Questions' })
    await expect(questions.getByRole('link', { name: 'Edit Ordinance 26-114' })).toHaveCount(0)
    await questions.getByText('1 measure, 1 ask under Fare-free ferry').click()
    await expect(questions.getByRole('link', { name: elsewhere })).toHaveCount(0)
    await questions.getByRole('link', { name: 'Edit Ordinance 26-114' }).click()
    await expect(editor.getByRole('heading', { level: 1, name: 'Edit this measure' })).toBeVisible()
  } finally {
    await partyWrite(request, [{ channel: 'questions', ops: [{ type: 'delete', value: { id: elsewhere } }] }])
    await editor.context().close()
  }
})

test('an editor changes the site’s time zone on /editors/site, the day shown follows it, and it is kept', async ({ browser }) => {
  const editor = await editorPage(browser)
  await editor.goto('/editors/site')
  const zone = editor.getByLabel('Time zone')
  const dayThere = editor.getByText(/^The site's day turns over at midnight/)
  await expect(zone).toHaveValue('UTC')

  // The two zones are 25 hours apart, so they are never on the same day.
  await zone.selectOption('Pacific/Kiritimati')
  const ahead = await dayThere.textContent()
  await zone.selectOption('Pacific/Pago_Pago')
  await expect(dayThere).not.toHaveText(ahead!)

  await editor.reload()
  await expect(zone).toHaveValue('Pacific/Pago_Pago')
  await zone.selectOption('UTC')
  await expect(zone).toHaveValue('UTC')
  await editor.context().close()
})

test('the time zone on /editors/site cannot be chosen until the site’s own has arrived in the browser', async ({ browser }) => {
  const editor = await editorPage(browser)
  let deliver = () => {}
  const released = new Promise<void>((resolve) => (deliver = resolve))
  await editor.routeWebSocket('**/parties/tracker/**', (socket) => {
    const room = socket.connectToServer()
    room.onMessage(async (message) => {
      await released
      socket.send(message)
    })
  })
  await editor.goto('/editors/site')
  const zone = editor.getByLabel('Time zone')
  await expect(editor.getByRole('heading', { level: 1, name: 'General' })).toBeVisible()
  await expect(zone).toHaveCount(0)
  deliver()
  await expect(zone).toHaveValue('UTC')
  await editor.context().close()
})

test('a page opened on the site’s own day says nothing of another day when the site is not on UTC’s day, and does when opened on UTC’s', async ({ page, browser }) => {
  await page.clock.setFixedTime(TODAY)
  const offUtc = 'Pacific/Kiritimati'
  expect(dayIn(offUtc, TODAY)).not.toBe(dayIn('UTC', TODAY))
  const onFile = () => query<{ time_zone: string }>(`SELECT time_zone FROM site`)[0].time_zone
  const editor = await editorPage(browser)
  await editor.goto('/editors/site')
  const notice = page.getByText(/^Viewing /)
  try {
    await editor.getByLabel('Time zone').selectOption(offUtc)
    await expect.poll(onFile).toBe(offUtc)

    await page.goto(`/questions?as=${dayIn(offUtc, TODAY)}`)
    await expect(page.getByRole('heading', { name: 'Whether to support a fare-free harbor ferry' }).first()).toBeVisible()
    await expect(notice).toHaveCount(0)
    await page.goto(`/questions?as=${dayIn('UTC', TODAY)}`)
    await expect(notice).toBeVisible()
  } finally {
    await editor.getByLabel('Time zone').selectOption('UTC')
    await expect.poll(onFile).toBe('UTC')
    await editor.context().close()
  }
})
