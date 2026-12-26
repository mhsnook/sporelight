import { expect, it } from 'vitest'
import { movedAddress } from './moved-addresses.ts'

it.each([
  ['/admin', '/editors'],
  ['/admin/', '/editors'],
  ['/admin?as=2027-01-03', '/editors?as=2027-01-03'],
  ['/admin#people', '/people#people'],
  ['/admin?as=2027-01-03#people', '/people?as=2027-01-03#people'],
  ['/admin/bodies/us-congress?q=sto#seats', '/editors/bodies/us-congress?q=sto#seats'],
  ['/admin/bodies/us-congress#people', '/editors/bodies/us-congress#people'],
  ['/admin/bodies?as=2027-01-03', '/questions?as=2027-01-03'],
  ['/admin/bodies#at-large', '/people#at-large'],
  ['/editors/bodies/', '/questions'],
  ['/editors/bodies?as=2027-01-03#at-large', '/people?as=2027-01-03#at-large'],
  ['/editors/questions?as=2027-01-03', '/questions?as=2027-01-03'],
  ['/Editors/People', '/people'],
  ['/admin/seats/a%2Fb', '/editors/seats/a%2Fb'],
  ['/admin/bodies/admin', '/editors/bodies/admin'],
  ['/Admin', '/editors'],
  ['/ADMIN/people/Some-Slug', '/editors/people/Some-Slug'],
  ['/News/Reader', '/editors/news-reader'],
  ['/news/reader?start=ferry', '/editors/news-reader?start=ferry'],
  ['/news/runs/?run=r1', '/editors/news-reader?tab=past-searches&run=r1'],
  ['/news/runs', '/editors/news-reader?tab=past-searches'],
  ['/editors/news-runs?run=r1&start=ferry#top', '/editors/news-reader?tab=past-searches&run=r1&start=ferry#top'],
  ['/Editors/News-Runs/#top', '/editors/news-reader?tab=past-searches#top'],
])('%s is now at %s', (before, now) => {
  expect(movedAddress(before)).toBe(now)
})
