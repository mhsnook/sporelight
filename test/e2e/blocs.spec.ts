import { expect, test, type APIRequestContext } from '@playwright/test'
import { inSmallBatches } from '../../src/lib/small-batches.ts'
import { query } from './db.ts'
import { TODAY, insert, partyWrite, signInAsEditor } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

const pad = (n: number) => String(n).padStart(2, '0')

// A council of sixty: Wren Tidewater, 55 more Tidewater members who all sit for
// the Orchard region, and four Highland members.
async function addCouncil(request: APIRequestContext) {
  const key = `blocs-${Date.now()}`
  const members = Array.from({ length: 60 }, (_, i) => ({
    name: i === 0 ? 'Wren Tidewater' : i < 56 ? `Tide Member${pad(i)}` : `High Member${pad(i)}`,
    affiliation: i < 56 ? 'Tidewater' : 'Highland',
    region: i > 0 && i < 56 ? 'Orchard' : 'Lakeside',
  }))
  const people = members.map(({ name }, i) => ({ id: `${key}-p${pad(i)}`, slug: `${key}-p${pad(i)}`, name, sort_name: name, other_names: [], external_id: null, url: null }))
  const seats = members.map((m, i) => ({ id: `${key}-s${pad(i)}`, body_id: key, chamber: null, region: m.region, label: `Seat ${i + 1}`, is_voting: true, next_election_on: null }))
  const roles = members.map((m, i) => ({ id: `${key}-r${pad(i)}`, seat_id: seats[i].id, decider_id: people[i].id, contest: null, affiliation: m.affiliation, starts_on: null, ends_on: null, certainty: 'certain' }))
  const body = { id: key, slug: key, name: `Tarn Council ${key}`, jurisdiction: null, description: null, is_demo: true, sort: 91, next_term_on: null, next_term_label: null }
  const write = await partyWrite(request, inSmallBatches([insert('bodies', [body]), insert('deciders', people), insert('seats', seats), insert('roles', roles)]))
  expect(write.ok(), await write.text()).toBe(true)
  return { key, name: body.name }
}

test('an editor says who speaks for a party, and takes them off again', async ({ page, request }) => {
  const { key } = await addCouncil(request)
  const speakers = () => query<{ decider_id: string; affiliation: string }>(`SELECT decider_id, affiliation FROM group_speakers WHERE body_id = '${key}'`)
  await signInAsEditor(page)
  await page.goto(`/editors/bodies/${key}`)
  const parties = page.getByRole('region', { name: 'Parties' })
  await expect(parties.getByRole('listitem').filter({ hasText: 'Tidewater' })).toContainText('56 members')
  await expect(parties.getByRole('listitem').filter({ hasText: 'Highland' })).toContainText('Nobody speaks for them yet.')

  const form = parties.getByRole('form', { name: 'Say who speaks for the party' })
  await form.getByLabel('Party').selectOption('Highland')
  // Someone of another party is not on the list.
  await form.getByLabel('Who speaks for them').fill('Wren Tidewater')
  await form.getByRole('button', { name: 'Add who speaks for the party' }).click()
  await expect(form.getByRole('alert')).toContainText('Nobody on the list is called “Wren Tidewater”.')

  await form.getByLabel('Party').selectOption('Tidewater')
  await form.getByRole('button', { name: 'Add who speaks for the party' }).click()
  await expect(parties.getByText('Wren Tidewater speaks for them')).toBeVisible()
  await expect.poll(speakers).toEqual([{ decider_id: `${key}-p00`, affiliation: 'Tidewater' }])

  await form.getByLabel('Party').selectOption('Highland')
  await form.getByLabel('Who speaks for them').fill('High Member57')
  await form.getByRole('button', { name: 'Add who speaks for the party' }).click()
  await expect(parties.getByText('High Member57 speaks for them')).toBeVisible()
  await expect(form.getByLabel('Who speaks for them')).toHaveValue('')
  await expect(form.getByLabel('Party')).toHaveValue('Highland')

  await parties.getByRole('button', { name: 'Remove Wren Tidewater as speaking for Tidewater' }).click()
  await expect.poll(speakers).toEqual([{ decider_id: `${key}-p57`, affiliation: 'Highland' }])
})

test('an editor makes a bloc, fills it with more people than one log statement takes, renames it, empties it and removes it', async ({ page, request }) => {
  const { key, name } = await addCouncil(request)
  const inBloc = () => query<{ n: number }>(`SELECT count(*) AS n FROM bloc_members m JOIN blocs b ON b.id = m.bloc_id WHERE b.body_id = '${key}'`)[0].n
  await signInAsEditor(page)
  await page.goto(`/editors/bodies/${key}`)
  const blocs = page.getByRole('region', { name: 'Blocs' })
  await blocs.getByLabel('Name of the new bloc').fill('Orchard growers')
  await blocs.getByRole('button', { name: 'Add the bloc' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Orchard growers' })).toBeVisible()

  const members = page.getByRole('region', { name: 'Who is in it' })
  await members.getByLabel('Find people').fill('orchard')
  await expect(members.getByText('0 ticked, 55 of 60 shown')).toBeVisible()
  await members.getByRole('button', { name: 'Tick all shown', exact: true }).click()
  await members.getByRole('checkbox', { name: /^Tide Member07/ }).uncheck()
  await expect(members.getByText('54 changes not saved yet.')).toBeVisible()
  await members.getByRole('button', { name: 'Save who is in it' }).click()
  await expect(members.getByRole('status')).toHaveText('Saved.')
  expect(inBloc()).toBe(54)

  const speaker = page.getByRole('region', { name: 'Who speaks for it' })
  await speaker.getByLabel('Who speaks for them').fill('High Member56')
  await speaker.getByRole('button', { name: 'Add who speaks for the bloc' }).click()
  await expect(speaker.getByText('High Member56 speaks for them')).toBeVisible()

  await page.getByLabel('Name', { exact: true }).fill('Orchard bloc')
  await page.getByRole('button', { name: 'Save the name' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Orchard bloc' })).toBeVisible()

  await page.getByRole('link', { name: `← ${name}` }).click()
  await expect(blocs.getByRole('listitem')).toContainText(/Orchard bloc · 54 members\s*Spoken for by High Member56/)
  await blocs.getByRole('link', { name: 'Edit Orchard bloc' }).click()

  await expect(members.getByText('54 ticked, 60 of 60 shown')).toBeVisible()
  await members.getByRole('button', { name: 'Untick all shown' }).click()
  await members.getByRole('button', { name: 'Save who is in it' }).click()
  await expect(members.getByRole('status')).toHaveText('Saved.')
  expect(inBloc()).toBe(0)

  await members.getByRole('checkbox', { name: /^High Member57/ }).check()
  await members.getByRole('button', { name: 'Save who is in it' }).click()
  await expect(members.getByRole('status')).toHaveText('Saved.')
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Remove this bloc' }).click()
  await expect(page).toHaveURL(new RegExp(`/editors/bodies/${key}`))
  await expect(blocs.getByText('None yet.')).toBeVisible()
  expect(query(`SELECT id FROM blocs WHERE body_id = '${key}'`)).toEqual([])
})
