import { expect, test } from '@playwright/test'
import { query } from './db.ts'
import { TODAY, signInAsEditor } from './fixtures.ts'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
})

test('the tab says which page is open, following links between pages named by their route and pages named by their data', async ({ page }) => {
  const [question] = query<{ short_title: string }>(`SELECT short_title FROM questions WHERE slug = 'free-ferry'`)
  const main = page.getByRole('main')

  await page.goto('/q/free-ferry')
  await expect(page).toHaveTitle(`${question.short_title} · Sporelight`)

  await main.getByRole('link', { name: 'Odalys Brennan' }).first().click()
  await expect(page).toHaveTitle(`Odalys Brennan on ${question.short_title} · Sporelight`)
  await main.getByRole('heading', { name: 'Odalys Brennan' }).getByRole('link').click()
  await expect(page).toHaveTitle('Odalys Brennan · Sporelight')

  await page.getByRole('banner').getByRole('link', { name: 'News', exact: true }).click()
  await expect(page).toHaveTitle('News · Sporelight')
  await page.goBack()
  await expect(page).toHaveTitle('Odalys Brennan · Sporelight')
  await page.getByRole('banner').getByRole('link', { name: 'Sporelight' }).click()
  await expect(page).toHaveTitle('Sporelight')
})

test('a page that does not exist is titled with the site’s name', async ({ page }) => {
  await page.goto('/news')
  await expect(page).toHaveTitle('News · Sporelight')
  await page.goto('/p/nobody-by-this-name')
  await expect(page.getByText('No person here.')).toBeVisible()
  await expect(page).toHaveTitle('Sporelight')
})

test('an editor’s pages say what is being edited', async ({ page }) => {
  await signInAsEditor(page)
  await expect(page).toHaveTitle('Review queue · Sporelight')
  await page.getByRole('link', { name: /^Fare-free ferry/ }).click()
  await expect(page).toHaveTitle('Review Fare-free ferry · Sporelight')
  await page.goto('/editors/people/odalys-brennan')
  await expect(page).toHaveTitle('Edit Odalys Brennan · Sporelight')
})
