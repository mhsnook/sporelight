import { expect, test } from '@playwright/test'
import { query } from './db.ts'
import { TODAY, insert, partyWrite } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

test('a visitor opens a body of more than 500 seats from /questions, finds one, lists them all and sees them as of its next term', async ({ page }) => {
  const chambers = query<{ chamber: string; n: number }>(`SELECT chamber, count(*) AS n FROM seats WHERE body_id = 'us-congress' GROUP BY chamber ORDER BY chamber`)
  expect(chambers.reduce((n, c) => n + c.n, 0)).toBeGreaterThan(500)
  await page.goto('/questions')
  await page.getByRole('link', { name: 'United States Congress', exact: true }).click()
  await expect(page).toHaveURL(/\/b\/us-congress$/)
  await expect(page).toHaveTitle('United States Congress · Sporelight')
  const main = page.getByRole('main')
  const seats = (chamber: string) => main.getByRole('region', { name: chamber, exact: true })
  for (const { chamber, n } of chambers) await expect(seats(chamber).getByRole('heading')).toHaveText(`${chamber} ${n}`)
  await expect(main.getByRole('region', { name: 'Questions' }).getByRole('link', { name: 'Whether to support Medicare for All' })).toBeVisible()
  await expect(main.getByRole('region', { name: 'Key roles' }).getByRole('listitem')).not.toHaveCount(0)
  // What editors have is left out, and no form is offered.
  await expect(main.locator('a[href^="/editors"]')).toHaveCount(0)

  const search = main.getByLabel('Find a seat')
  await search.fill('vt-al')
  await expect(main.getByRole('region', { name: 'House' }).getByRole('listitem')).toHaveCount(1)
  await expect(seats('Senate')).toHaveCount(0)
  await search.fill('nobody by this name')
  await expect(main.getByText('No seat here matches that.')).toBeVisible()
  await search.fill('')
  const [house] = chambers
  await main.getByRole('link', { name: `Show all ${house.n}` }).click()
  await expect(seats(house.chamber).getByRole('listitem')).toHaveCount(house.n)

  await main.getByRole('group', { name: 'When' }).getByRole('button', { name: '120th Congress' }).click()
  await expect(page).toHaveURL(/[?&]as=2027-01-03/)
  await expect(seats(house.chamber).getByRole('listitem')).toHaveCount(house.n)
})

test('a visitor finds someone with no seat, and an office held at large, on the list of people', async ({ page, request }) => {
  const key = `no-seat-${Date.now()}`
  // First by sort name, so that the list has them before it is opened in full.
  const person = { id: key, slug: key, name: `Aalto Quill ${key}`, sort_name: ` ${key}`, other_names: [], external_id: null, url: null }
  const office = { id: key, body_id: null, chamber: null, label: `Convenor ${key}`, sort: 0 }
  const holding = { id: key, office_id: key, decider_id: key, starts_on: null, ends_on: null, certainty: 'likely', source_id: null }
  const write = await partyWrite(request, [insert('deciders', [person]), insert('offices', [office]), insert('office_holders', [holding])])
  expect(write.ok(), await write.text()).toBe(true)

  await page.goto('/questions')
  await page.getByRole('link', { name: 'everyone on file' }).click()
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { level: 1 })).toHaveText(`People ${query<{ n: number }>('SELECT count(*) AS n FROM deciders')[0].n}`)
  await expect(main.getByRole('list', { name: 'Everyone on file' }).getByRole('listitem').filter({ hasText: person.name })).toContainText('No seat')
  // Someone who holds no seat yet is not shown as if they did.
  await expect(main.getByRole('listitem').filter({ hasText: 'Renzo Achterberg' })).toContainText(/Harbor City Council · Ward 3.*running in the general election/)
  await expect(main.getByRole('region', { name: 'Offices held at large' }).getByRole('listitem').filter({ hasText: office.label })).toHaveText(new RegExp(`${person.name}\\s*Likely`))
  await expect(main.locator('a[href^="/editors"]')).toHaveCount(0)

  await main.getByLabel('Find someone').fill(key)
  await page.getByRole('option').click()
  await expect(page.getByRole('heading', { level: 1, name: person.name })).toBeVisible()
  await expect(page.getByText(`Convenor ${key}`)).toBeVisible()
})
