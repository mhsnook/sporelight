import { expect, test, type APIRequestContext } from '@playwright/test'
import { TODAY, editorId, insert, partyWrite, signInAsEditor } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

const NOW = '2026-11-01T00:00:00.000Z'

// An assembly of twelve: eight Tidewater, three Highland, one independent.
// Wren Tidewater leads the first and Hale Highland the second, and the Orchard
// bloc, which Hale speaks for, takes in one Tidewater member.
async function addAssembly(request: APIRequestContext) {
  const key = `assembly-${Date.now()}`
  const names = ['Wren Tidewater', ...Array.from({ length: 7 }, (_, i) => `Tide Member${i + 1}`), 'Hale Highland', 'High Member1', 'High Member2', 'Solo Independent']
  const parties = [...Array<string>(8).fill('Tidewater'), ...Array<string>(3).fill('Highland'), 'Independent']
  const people = names.map((name, i) => ({ id: `${key}-p${i}`, slug: `${key}-${name.toLowerCase().replace(' ', '-')}`, name, sort_name: name, other_names: [], external_id: null, url: null }))
  const idOf = (name: string) => people.find((p) => p.name === name)!.id
  const reviewer = editorId()
  const question = { id: `${key}-q`, slug: `${key}-q`, body_id: key, parent_id: null, kind: 'position', title: 'keeping the orchard wells', short_title: `Orchard wells ${key}`, description: null, reference_url: null, chamber: null, is_hot: false, sort: 0, threshold: null, act_label: null, status: 'open', closed_on: null, closed_note: null, decides_on: null, archived_at: null, against_parent: false }
  const says = [
    { name: 'Wren Tidewater', alignment: 'aligned', body: 'Every member of our party will vote to keep the wells open.' },
    { name: 'Hale Highland', alignment: 'against', body: 'The wells are draining the lake and we want them capped.' },
    { name: 'Tide Member2', alignment: 'against', body: 'I cannot vote for this whatever my party says.' },
  ]
  for (const batches of [
    [
      insert('bodies', [{ id: key, slug: key, name: `Tarn Assembly ${key}`, jurisdiction: null, description: null, is_demo: true, sort: 90, next_term_on: null, next_term_label: null }]),
      insert('questions', [question]),
      insert('deciders', people),
      insert('seats', people.map((p, i) => ({ id: `${key}-s${i}`, body_id: key, chamber: null, region: null, label: `Seat ${i + 1}`, is_voting: true, next_election_on: null }))),
      insert('roles', people.map((p, i) => ({ id: `${key}-r${i}`, seat_id: `${key}-s${i}`, decider_id: p.id, contest: null, affiliation: parties[i], starts_on: null, ends_on: null, certainty: 'certain' }))),
    ],
    [
      insert('blocs', [{ id: `${key}-bloc`, body_id: key, name: 'Orchard bloc' }]),
      insert('bloc_members', [{ id: `${key}-m`, bloc_id: `${key}-bloc`, decider_id: idOf('Tide Member1') }]),
      insert('group_speakers', [
        { id: `${key}-g1`, decider_id: idOf('Wren Tidewater'), bloc_id: null, body_id: key, affiliation: 'Tidewater' },
        { id: `${key}-g2`, decider_id: idOf('Hale Highland'), bloc_id: null, body_id: key, affiliation: 'Highland' },
        { id: `${key}-g3`, decider_id: idOf('Hale Highland'), bloc_id: `${key}-bloc`, body_id: null, affiliation: null },
      ]),
      insert('acts', says.map((s, i) => ({ id: `${key}-a${i}`, decider_id: idOf(s.name), kind: 'says', occurred_on: '2026-10-20', body: s.body, primary_source_id: null, withdrawn_on: null, created_at: NOW }))),
    ],
    [insert('reviews', says.map((s, i) => ({ id: `${key}-v${i}`, reviewer_id: reviewer, act_id: `${key}-a${i}`, question_id: question.id, alignment: s.alignment, weight: 'clear', based_on: null, created_at: NOW, updated_at: NOW })))],
  ]) {
    const write = await partyWrite(request, batches)
    expect(write.ok(), await write.text()).toBe(true)
  }
  return { key, question, slugOf: (name: string) => people.find((p) => p.name === name)!.slug }
}

test('members with no record are presumed to stand where their party’s speaker does, counted and listed apart from those who have said so', async ({ page, request }) => {
  const { question, slugOf } = await addAssembly(request)
  await page.goto(`/q/${question.slug}`)
  await expect(page.locator('figure').getByRole('img')).toHaveAttribute(
    'aria-label',
    /Supports: 1, Presumed to support: 5, Presumed both ways: 1, No record yet: 1, Presumed to oppose: 2, Opposes: 2\. 7 is a majority\.$/,
  )
  await expect(page.getByRole('button', { name: 'Supports 1 +5 presumed', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'No record yet 1 +1 presumed both ways', exact: true })).toBeVisible()

  const presumed = page.getByRole('region', { name: /^Presumed, not yet on record/ })
  await expect(presumed.getByRole('listitem')).toHaveCount(8)
  await expect(presumed.getByRole('listitem').filter({ hasText: 'Tide Member3' })).toContainText('Presumed from Wren Tidewater, Tidewater')
  // Their party and their bloc point opposite ways, so neither is picked.
  await expect(presumed.getByRole('listitem').filter({ hasText: 'Tide Member1' })).toContainText(/Presumed to support, from Wren Tidewater, Tidewater\s*Presumed to oppose, from Hale Highland, Orchard bloc/)
  // Their own act replaces the presumption.
  await expect(presumed).not.toContainText('Tide Member2')
  await expect(page.locator('section').filter({ has: page.getByRole('heading', { name: /^No record yet/ }) }).getByRole('listitem')).toHaveText([/Solo Independent/])

  await page.getByRole('button', { name: 'Presumed, not yet on record' }).click()
  await expect(page).toHaveURL(/presumed=true/)
  await expect(page.getByText('8 of 12')).toBeVisible()

  await presumed.getByRole('listitem').filter({ hasText: 'Tide Member3' }).getByRole('link', { name: 'Wren Tidewater' }).click()
  await expect(page).toHaveURL(new RegExp(`/q/${question.slug}/${slugOf('Wren Tidewater')}.*#act-`))
  await expect(page.getByText('Every member of our party will vote to keep the wells open.')).toBeVisible()
})

test('a presumed member’s pages name the speaker, say the member has not said so, and list nothing on their record', async ({ page, request }) => {
  const { question, slugOf } = await addAssembly(request)
  await page.goto(`/q/${question.slug}/${slugOf('Tide Member3')}`)
  const note = page.getByRole('region', { name: 'Presumed position' })
  await expect(note).toContainText('Tide Member3 has not said so themselves: nothing of theirs is on file on this question.')
  await expect(note).toContainText('Presumed from Wren Tidewater, Tidewater')
  await expect(note).toContainText('Every member of our party will vote to keep the wells open.')
  await expect(page.getByText('Nothing on file.')).toBeVisible()

  await page.goto(`/p/${slugOf('Tide Member3')}`)
  const card = page.getByRole('region', { name: 'Questions', exact: true }).getByRole('listitem').filter({ hasText: question.short_title })
  await expect(card).toContainText('Presumed to support')
  await expect(card).toContainText('Presumed from Wren Tidewater, Tidewater')
  await expect(card).toContainText('Tide Member3 has not said so themselves')
  await expect(page.getByRole('region', { name: 'Latest on the record' })).toContainText('Nothing on file for Tide Member3 yet.')

  await page.goto(`/p/${slugOf('Tide Member2')}`)
  await expect(page.getByRole('region', { name: 'Questions', exact: true })).not.toContainText('Presumed')
})

test('an editor limits a bloc to some questions, and it is no longer heard on the others', async ({ page, request }) => {
  const { key, question } = await addAssembly(request)
  const other = (id: string, title: string, parent_id: string | null) => ({ ...question, id: `${key}-${id}`, slug: `${key}-${id}`, title, short_title: title, parent_id, sort: 1 })
  const write = await partyWrite(request, [insert('questions', [other('dredge', 'dredging the lake', null), other('depth', 'dredging it to six feet', `${key}-dredge`)])])
  expect(write.ok(), await write.text()).toBe(true)
  await signInAsEditor(page)
  await page.goto(`/admin/blocs/${key}-bloc`)

  const speaksOn = page.getByRole('region', { name: 'What it speaks on' })
  await expect(speaksOn.getByText(/^None ticked, so it speaks on every question/)).toBeVisible()
  const under = speaksOn.getByRole('checkbox', { name: /^Whether to support dredging it to six feet/ })
  const main = speaksOn.getByRole('checkbox', { name: 'Whether to support dredging the lake' })
  await under.check()
  await main.check()
  await main.uncheck()
  await expect(under).toBeChecked()
  await expect(under).toBeEnabled()
  await main.check()
  await expect(under).toBeChecked()
  await expect(under).toBeDisabled()
  await speaksOn.getByRole('button', { name: 'Save what it speaks on' }).click()
  await expect(speaksOn.getByRole('status')).toHaveText('Saved.')
  await expect(speaksOn.getByText('Limited to 1 question.')).toBeVisible()

  await page.goto(`/admin/bodies/${key}`)
  await expect(page.getByRole('region', { name: 'Blocs' }).getByRole('listitem')).toContainText('1 member, on 1 question')

  // Tide Member1 is in the bloc, which does not speak on the wells question, so only their party is heard.
  await page.goto(`/q/${question.slug}`)
  const row = page.getByRole('region', { name: /^Presumed, not yet on record/ }).getByRole('listitem').filter({ hasText: 'Tide Member1' })
  await expect(row).toContainText('Presumed from Wren Tidewater, Tidewater')
  await expect(row).not.toContainText('Orchard bloc')

  await page.goto(`/admin/blocs/${key}-bloc`)
  await main.uncheck()
  await speaksOn.getByRole('button', { name: 'Save what it speaks on' }).click()
  await expect(speaksOn.getByRole('status')).toHaveText('Saved.')
  await page.goto(`/q/${question.slug}`)
  await expect(row).toContainText('Presumed to oppose, from Hale Highland, Orchard bloc')
})
