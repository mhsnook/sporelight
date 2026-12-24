import { expect, test, type APIRequestContext } from '@playwright/test'
import { TODAY, editorId, insert, partyWrite } from './fixtures.ts'

const NOW = '2026-11-01T00:00:00.000Z'

// A board of six with a question, a bill under it and a neighbouring question. Una took their name back off the bill,
// Teo chairs the committee asked for a hearing, and Vic has nothing on file.
async function addBoard(request: APIRequestContext) {
  const key = `marsh-${Date.now()}`
  const names = ['Una', 'Teo', 'Vic', 'Wes', 'Xan', 'Yael']
  const idOf = (name: string) => `${key}-${name.toLowerCase()}`
  const question = (id: string, short_title: string, over: object = {}) => ({
    ...{ id: `${key}-${id}`, slug: `${key}-${id}`, body_id: key, parent_id: null, kind: 'position', title: `the ${short_title.toLowerCase()}`, short_title, description: null, reference_url: null, chamber: null, is_hot: false, sort: 0 },
    ...{ threshold: null, act_label: null, status: 'open', closed_on: null, closed_note: null, decides_on: null, archived_at: null, against_parent: false },
    ...over,
  })
  const parent_id = `${key}-marsh`
  const did: { who: string; on: string; at: string; alignment: string; weight?: string; kind?: string; withdrawn_on?: string }[] = [
    { who: 'Una', on: 'marsh', at: '2026-09-01', alignment: 'lean_aligned' },
    { who: 'Una', on: 'bill', at: '2026-09-02', alignment: 'aligned', weight: 'concrete', kind: 'commits', withdrawn_on: '2026-10-05' },
    { who: 'Wes', on: 'bill', at: '2026-09-02', alignment: 'aligned', weight: 'concrete', kind: 'commits' },
    { who: 'Xan', on: 'marsh', at: '2026-09-03', alignment: 'against' },
    { who: 'Yael', on: 'marsh', at: '2026-09-03', alignment: 'against' },
    { who: 'Yael', on: 'bill', at: '2026-09-04', alignment: 'aligned', weight: 'concrete', kind: 'commits' },
  ]
  const decided_by = editorId()
  for (const batches of [
    [
      insert('bodies', [{ id: key, slug: key, name: `Marsh Board ${key}`, jurisdiction: null, description: null, is_demo: true, sort: 90, next_term_on: null, next_term_label: null }]),
      insert('questions', [question('marsh', 'Marsh'), question('near', 'Near road')]),
      insert('deciders', names.map((name) => ({ id: idOf(name), slug: idOf(name), name: `${name} Member`, sort_name: name, other_names: [], external_id: null, url: null }))),
      insert('seats', names.map((name) => ({ id: `${idOf(name)}-seat`, body_id: key, chamber: null, region: null, label: `Seat ${name}`, is_voting: true, next_election_on: null }))),
      insert('roles', names.map((name) => ({ id: `${idOf(name)}-role`, seat_id: `${idOf(name)}-seat`, decider_id: idOf(name), contest: null, affiliation: null, starts_on: null, ends_on: null, certainty: 'certain' }))),
    ],
    [
      insert('questions', [question('bill', 'Marsh bill', { parent_id, kind: 'formal_act', sort: 1 }), question('hearing', 'Marsh hearing', { parent_id, sort: 2 })]),
      insert('question_relations', [{ id: `${key}-link`, question_id: parent_id, related_id: `${key}-near`, kind: 'related', sort: 0 }]),
      insert('acts', did.map((d, i) => ({ id: `${key}-a${i}`, decider_id: idOf(d.who), kind: d.kind ?? 'says', occurred_on: d.at, body: 'Words or an act.', primary_source_id: null, withdrawn_on: d.withdrawn_on ?? null, created_at: NOW }))),
    ],
    [
      insert('question_deciders', [{ id: `${key}-asked`, question_id: `${key}-hearing`, decider_id: idOf('Teo'), role_label: 'Chair, Marsh Committee' }]),
      insert('decisions', did.map((d, i) => ({ id: `${key}-d${i}`, act_id: `${key}-a${i}`, question_id: `${key}-${d.on}`, alignment: d.alignment, weight: d.weight ?? 'clear', decided_by, decided_at: NOW }))),
    ],
  ]) {
    const write = await partyWrite(request, batches)
    expect(write.ok(), await write.text()).toBe(true)
  }
  return { slug: parent_id, bill: `${key}-bill`, una: idOf('Una') }
}

test('the landscape reads a question and its steps together, and shows why each key person is ringed', async ({ page, browser, request }) => {
  const { slug, bill, una } = await addBoard(request)
  await page.clock.setFixedTime(TODAY)
  await page.goto(`/q/${slug}`)
  await page.getByRole('link', { name: 'See the landscape' }).click()
  await expect(page).toHaveURL(new RegExp(`/q/${slug}/landscape$`))
  // Yael is against the question and has signed the bill, so comes out mixed.
  await expect(page.locator('figure').getByRole('img')).toHaveAttribute('aria-label', /For: 1, Leans for: 1, Mixed: 1, No record: 2, Leans against: 0, Against: 1\.$/)

  // The keyboard and the pointer both show the detail.
  const detail = page.getByTestId('landscape-detail')
  const ringed = page.locator('figure').getByRole('link', { name: /^Una Member\./ })
  const tookBack = 'Took back a commitment on Marsh bill on Oct 5, 2026.'
  await expect(ringed).toHaveAccessibleName(new RegExp(`Has moved: ${tookBack}`))
  await ringed.focus()
  await expect(detail).toContainText(tookBack)
  await page.keyboard.press('Escape')
  await expect(detail).toHaveCount(0)
  const at = (await ringed.boundingBox())!
  const middle = { x: at.x + at.width / 2, y: at.y + at.height / 2 }
  await page.mouse.move(middle.x, middle.y)
  await expect(detail).toContainText('Una Member')

  const keyPeople = page.getByRole('region', { name: 'Key people' }).getByRole('listitem')
  await expect(keyPeople.filter({ hasText: 'Teo Member' })).toContainText('Holds an office Chair, Marsh Committee: Whether to support the marsh hearing.')
  await expect(keyPeople.filter({ hasText: 'Yael Member' })).toContainText('For on 1 question and against on 1.')

  // The related question is listed and not counted.
  const fed = page.getByRole('region', { name: 'What fed this' })
  await expect(fed.getByRole('listitem').filter({ hasText: 'the marsh bill' })).toContainText('2 members have a record on it.')
  await expect(fed.getByRole('heading', { name: 'Related, not counted' })).toBeVisible()
  await expect(fed.getByRole('link', { name: 'Whether to support the near road' })).toBeVisible()

  await page.mouse.move(middle.x, middle.y)
  await page.mouse.click(middle.x, middle.y)
  await expect(page).toHaveURL(new RegExp(`/p/${una}$`))

  // On a phone the first tap shows the detail and the second opens the page.
  const phone = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } })
  const small = await phone.newPage()
  await small.clock.setFixedTime(TODAY)
  // A step's own address leads to the main question's landscape.
  await small.goto(`/q/${bill}/landscape`)
  await expect(small).toHaveURL(new RegExp(`/q/${slug}/landscape$`))
  const tap = async () => {
    const box = (await small.locator('figure').getByRole('link', { name: /^Una Member\./ }).boundingBox())!
    await small.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  }
  await tap()
  await expect(small.getByTestId('landscape-detail')).toContainText('Tap again to open their page')
  await tap()
  await expect(small).toHaveURL(new RegExp(`/p/${una}$`))
  await phone.close()
})
