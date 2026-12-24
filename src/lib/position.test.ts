import { describe, expect, it } from 'vitest'
import { datesIn } from '../../shared/dates.ts'
import { publicationOf, publishedLine, timeAgo } from './position.ts'

const { formatDate } = datesIn('month_first')

describe('publishedLine', () => {
  it('calls a date from the page or an editor a publish date', () => {
    expect(publishedLine({ published_on: '2018-07-19', published_on_from: 'page' }, formatDate)).toBe('Published Jul 19, 2018')
    expect(publishedLine({ published_on: '2018-07-19', published_on_from: 'editor' }, formatDate)).toBe('Published Jul 19, 2018')
  })

  it('does not call the search provider’s date a publish date', () => {
    expect(publishedLine({ published_on: '2018-07-19', published_on_from: 'search' }, formatDate)).toBe('Search result dated Jul 19, 2018')
  })

  it('says when the date is not known', () => {
    expect(publishedLine({ published_on: null, published_on_from: null }, formatDate)).toBe('Publish date not known')
    expect(publishedLine({ published_on: null, published_on_from: 'editor' }, formatDate)).toBe('Publish date not known')
  })
})

describe('timeAgo', () => {
  it('gives the Dingell release’s age', () => {
    expect(timeAgo('2018-07-19', '2026-11-23')).toBe('8 years ago')
  })

  it('counts in months under a year, and says nothing under 30 days', () => {
    expect(timeAgo('2026-10-24', '2026-11-23')).toBe('1 month ago')
    expect(timeAgo('2026-03-01', '2026-11-23')).toBe('8 months ago')
    expect(timeAgo('2026-10-25', '2026-11-23')).toBeNull()
    expect(timeAgo('2025-11-23', '2026-11-23')).toBe('1 year ago')
  })

  it('says nothing for an unknown date or one ahead of today', () => {
    expect(timeAgo(null, '2026-11-23')).toBeNull()
    expect(timeAgo('2026-12-01', '2026-11-23')).toBeNull()
  })
})

describe('publicationOf', () => {
  it('is the publisher, or else the site’s address, and nothing when neither adds to what the source is called', () => {
    const address = 'https://tideline.example/a'
    expect(publicationOf({ title: 'A vote', url: address, publisher: 'Tideline' })).toBe('Tideline')
    expect(publicationOf({ title: 'A vote', url: address, publisher: null })).toBe('tideline.example')
    expect(publicationOf({ title: null, url: address, publisher: null })).toBeNull()
    expect(publicationOf({ title: 'A press release', url: null, publisher: null })).toBeNull()
  })
})
