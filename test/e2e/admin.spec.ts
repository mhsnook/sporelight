import { expect, test } from '@playwright/test'
import { datesIn } from '../../shared/dates.ts'
import { DEFAULT_DATE_STYLE, dayIn } from '../../shared/schema.ts'
import { query } from './db.ts'
import { editorPage, insert, openAccountMenu, partyWrite, signInWithCode, TODAY } from './fixtures.ts'

test('an editor makes a signed-in member an editor from /admin, and the member then sees the editor links', async ({ page, browser }) => {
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
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Editors only' })).toBeVisible()

  const editor = await editorPage(browser)
  await editor.goto('/admin')
  await expect(editor.getByRole('navigation', { name: 'Editors' })).toBeVisible()
  await expect(editor.getByRole('listitem').filter({ hasText: name }).getByText(joined, { exact: true })).toBeVisible()
  await editor.getByLabel(`Role of ${name}`).selectOption('editor')
  await expect(editor.getByLabel(`Role of ${name}`)).toHaveValue('editor')

  // The room closes the member's socket so it reconnects as an editor; the Worker tests cover that. Under the
  // Vite dev server the browser is not told of the close, so this page is reloaded.
  await page.reload()
  await expect((await openAccountMenu(page)).getByRole('menuitem')).toHaveText(['Your profile', 'Getting started', 'Review queue', 'Admin', 'Sign out'])
  await page.goto('/profile')
  await expect(profile.getByText('Editors also manage questions and people, and run the news search.')).toBeVisible()

  await editor.getByLabel(`Role of ${name}`).selectOption('member')
  await expect(editor.getByLabel(`Role of ${name}`)).toHaveValue('member')
  await page.reload()
  await expect((await openAccountMenu(page)).getByRole('menuitem')).toHaveText(['Your profile', 'Sign out'])
  await editor.context().close()
})

test('an editor reaches a body’s page, a seat’s page and a person’s page from /admin by clicking', async ({ browser }) => {
  const editor = await editorPage(browser)
  const countIn = (table: string) => query<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)[0].n
  await editor.goto('/')
  await (await openAccountMenu(editor)).getByRole('menuitem', { name: 'Admin' }).click()
  await expect(editor.getByRole('heading', { name: `Bodies ${countIn('bodies')}`, exact: true })).toBeVisible()
  await expect(editor.getByRole('heading', { name: `People ${countIn('deciders')}`, exact: true })).toBeVisible()

  await editor.getByRole('link', { name: 'All bodies' }).click()
  await expect(editor).toHaveURL(/\/admin\/bodies$/)
  await editor.getByRole('link', { name: 'Edit Harbor City Council' }).click()
  await expect(editor.getByRole('heading', { level: 1, name: 'Harbor City Council' })).toBeVisible()
  await editor.getByRole('region', { name: 'Seats' }).getByRole('link', { name: 'Edit Ward 4' }).click()
  await expect(editor).toHaveURL(/\/admin\/seats\/[^/]+$/)
  await expect(editor.getByRole('heading', { level: 1, name: 'Ward 4' })).toBeVisible()

  await editor.getByRole('link', { name: '← Harbor City Council' }).click()
  await editor.getByRole('link', { name: '← Bodies' }).click()
  await editor.getByRole('link', { name: '← Admin' }).click()
  const search = editor.getByLabel('Find someone')
  await search.fill('nobody by this name')
  await expect(editor.getByText('0 people', { exact: true })).toBeVisible()
  await search.fill('whitlock')
  const found = editor.getByRole('listbox').getByRole('option')
  await expect(found).toHaveText([/^Tomas Whitlock/])
  await expect(found).toHaveAttribute('href', '/admin/people/tomas-whitlock')
  await found.click()
  await expect(editor).toHaveURL(/\/admin\/people\/tomas-whitlock$/)
  await expect(editor.getByRole('heading', { level: 1, name: 'Tomas Whitlock' })).toBeVisible()
  await editor.context().close()
})

test('an editor finds a person from the keyboard: arrows move, Escape clears, and Enter opens the person’s page', async ({ browser }) => {
  const editor = await editorPage(browser)
  await editor.goto('/admin')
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

test('the editors’ bar stays in view down a long page, marks the section the page is in, and goes to the others', async ({ browser }) => {
  const editor = await editorPage(browser)
  const bar = editor.getByRole('navigation', { name: 'Editors' })
  const current = bar.locator('[aria-current]')
  await editor.goto('/admin/bodies')
  await editor.getByRole('link', { name: 'Edit United States Congress' }).click()
  await editor.getByRole('region', { name: 'Seats' }).getByRole('link', { name: /^Edit / }).last().scrollIntoViewIfNeeded()
  await expect(editor.getByRole('banner')).not.toBeInViewport()
  await expect(bar).toBeInViewport()
  await expect(current).toHaveText(['Bodies'])

  await bar.getByRole('link', { name: 'People' }).click()
  await expect(editor.getByRole('heading', { name: /^People/ })).toBeInViewport()
  await expect(current).toHaveText(['People'])
  await editor.getByRole('contentinfo').scrollIntoViewIfNeeded()
  await expect(editor.getByRole('heading', { name: /^People/ })).not.toBeInViewport()
  await bar.getByRole('link', { name: 'People' }).click()
  await expect(editor.getByRole('heading', { name: /^People/ })).toBeInViewport()
  await bar.getByRole('link', { name: 'Review' }).click()
  await expect(editor.getByRole('heading', { name: 'Review queue' })).toBeVisible()
  await expect(current).toHaveText(['Review'])
  await bar.getByRole('link', { name: 'Admin' }).click()
  await expect(editor.getByRole('heading', { level: 1, name: 'Admin' })).toBeVisible()
  await expect(current).toHaveText(['Admin'])
  await editor.context().close()
})

test('an editor archives a question from /admin, which leaves /questions while its page still works, and unarchives it', async ({ page, browser }) => {
  const editor = await editorPage(browser)
  await editor.goto('/admin')
  const row = editor.getByRole('listitem').filter({ has: editor.getByRole('link', { name: 'Whether to support keeping the cruise ship berth fee' }) })
  await row.getByRole('button', { name: 'Archive' }).click()
  await expect(editor.getByRole('heading', { name: /Archived/ })).toBeVisible()

  await page.goto('/questions')
  await expect(page.getByRole('heading', { name: 'Whether to support a fare-free harbor ferry' }).first()).toBeVisible()
  await expect(page.getByText('Whether to support keeping the cruise ship berth fee')).toHaveCount(0)
  await page.goto('/q/berth-fee')
  await expect(page.getByRole('heading', { name: 'Whether to support keeping the cruise ship berth fee' })).toBeVisible()

  await row.getByRole('button', { name: 'Unarchive' }).click()
  await expect(editor.getByRole('heading', { name: /Archived/ })).toHaveCount(0)
  await editor.context().close()
})

test('an editor opens a question on /admin to find its sub-questions, and edits and archives them there', async ({ browser }) => {
  const stored = query<{ parent_id: string | null }>(`SELECT parent_id FROM questions WHERE archived_at IS NULL`)
  const under = stored.filter((q) => q.parent_id).length
  const editor = await editorPage(browser)
  await editor.goto('/admin')
  await expect(editor.getByRole('heading', { name: `Questions ${stored.length - under} top-level, ${under} sub-questions`, exact: true })).toBeVisible()

  const titled = (title: string) => editor.getByRole('listitem').filter({ has: editor.getByRole('link', { name: title, exact: true }) })
  const ferry = titled('Whether to support a fare-free harbor ferry')
  // The innermost row, as the question's own list item holds it too.
  const ordinance = titled('Whether to support Ordinance 26-114').last()
  const group = ferry.getByText('1 measure, 1 ask under Fare-free ferry')
  await expect(group).toBeVisible()
  await expect(ordinance).toHaveCount(0)
  await expect(titled('Whether to support keeping the cruise ship berth fee').locator('summary')).toHaveCount(0)

  await group.click()
  await expect(ferry.getByRole('listitem')).toHaveCount(2)
  await expect(ordinance).toContainText('measure')
  await expect(titled('Whether to support publishing the fiscal note before the vote').last()).toContainText('ask')

  // Archived on its own it leaves the group, and its row names the question it is under.
  await ordinance.getByRole('button', { name: 'Archive' }).click()
  await expect(editor.getByRole('heading', { name: 'Archived 1 sub-question', exact: true })).toBeVisible()
  await expect(ferry.getByRole('listitem')).toHaveCount(1)
  await expect(ordinance).toContainText('measure under Fare-free ferry')
  await ordinance.getByRole('button', { name: 'Unarchive' }).click()
  await expect(ferry.getByRole('listitem')).toHaveCount(2)

  await ordinance.getByRole('link', { name: 'Edit' }).click()
  await expect(editor).toHaveURL(/\/q\/[^/]*26-114\/edit$/)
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
  await editor.goto('/admin?as=2027-01-03')
  const titled = (title: string) => editor.getByRole('listitem').filter({ has: editor.getByRole('link', { name: title, exact: true }) })
  const ferry = titled('Whether to support a fare-free harbor ferry')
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
    // /admin counts the new one, so the body's page leaves it out on purpose and not because it has yet to arrive.
    await editor.goto('/admin')
    await expect(editor.getByText('2 measures, 1 ask under Fare-free ferry')).toBeVisible()
    await editor.getByRole('link', { name: 'Harbor City Council', exact: true }).click()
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

test('an editor changes the site’s time zone on /admin, the day shown follows it, and it is kept', async ({ browser }) => {
  const editor = await editorPage(browser)
  await editor.goto('/admin')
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

test('the time zone on /admin cannot be chosen until the site’s own has arrived in the browser', async ({ browser }) => {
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
  await editor.goto('/admin')
  const zone = editor.getByLabel('Time zone')
  await expect(editor.getByRole('heading', { level: 1, name: 'Admin' })).toBeVisible()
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
  await editor.goto('/admin')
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
