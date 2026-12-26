import { expect, it } from 'vitest'
import { movedAddress } from './moved-addresses.ts'

it.each([
  ['/admin', '/editors'],
  ['/admin/', '/editors'],
  ['/admin?as=2027-01-03', '/editors?as=2027-01-03'],
  ['/admin#people', '/editors/people#people'],
  ['/admin?as=2027-01-03#people', '/editors/people?as=2027-01-03#people'],
  ['/admin/bodies/us-congress?q=sto#seats', '/editors/bodies/us-congress?q=sto#seats'],
  ['/admin/seats/a%2Fb', '/editors/seats/a%2Fb'],
  ['/admin/bodies/admin', '/editors/bodies/admin'],
  ['/Admin', '/editors'],
  ['/ADMIN/people/Some-Slug', '/editors/people/Some-Slug'],
  ['/News/Reader', '/editors/news-reader'],
  ['/news/reader?start=ferry', '/editors/news-reader?start=ferry'],
  ['/news/runs/?run=r1', '/editors/news-runs?run=r1'],
])('%s is now at %s', (before, now) => {
  expect(movedAddress(before)).toBe(now)
})
