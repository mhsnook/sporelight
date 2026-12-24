import { describe, expect, it } from 'vitest'
import { datesIn } from '../../shared/dates.ts'
import { question } from './fixtures.ts'
import { presumedStance, publicationOf, publishedLine, stanceLabel, standingAfterName, standingLabel, standingSentence, timeAgo } from './position.ts'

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

describe('the names editors give a question’s two directions', () => {
  const names = { support_label: 'Keep the buffer', oppose_label: 'Shrink the buffer' }
  const buffer = question('buffer', names)

  it('stand in for Supports and Opposes, and are the same whichever way the question is asked', () => {
    const labels = (over: Parameters<typeof question>[1]) => (['aligned', 'lean_aligned', 'mixed', 'lean_against', 'against'] as const).map((a) => stanceLabel(a, question('buffer', over)))
    expect(labels(names)).toEqual(['Keep the buffer', 'Probably keep the buffer', 'Mixed', 'Probably shrink the buffer', 'Shrink the buffer'])
    expect(labels({ ...names, verb: 'oppose' })).toEqual(['Shrink the buffer', 'Probably shrink the buffer', 'Mixed', 'Probably keep the buffer', 'Keep the buffer'])
    expect(labels({ verb: 'oppose' })).toEqual(['Opposes', 'Probably opposes', 'Mixed', 'Probably supports', 'Supports'])
  })

  it('keep a first word that is all capitals', () => {
    expect(stanceLabel('lean_aligned', question('buffer', { support_label: 'NGT rules stay' }))).toBe('Probably NGT rules stay')
  })

  it('read as a sentence beside the title, and after a person’s name', () => {
    expect(standingSentence('aligned', buffer)).toBe('Keep the buffer · the buffer')
    expect(standingSentence('mixed', buffer)).toBe('Mixed on the buffer')
    expect(standingSentence('aligned', question('buffer'))).toBe('Supports the buffer')
    expect(standingAfterName('lean_against', buffer)).toBe('at “Probably shrink the buffer”')
    expect(['aligned', 'unknown'].map((s) => standingAfterName(s as 'aligned' | 'unknown', question('buffer')))).toEqual(['supports', 'no record yet'])
  })

  it('are used for a presumed position', () => {
    expect(presumedStance('lean_aligned', buffer)).toBe('Presumed: probably keep the buffer')
    expect(presumedStance('lean_aligned', question('buffer'))).toBe('Presumed to probably support')
  })

  it('leave the name for having done a formal act as it is', () => {
    expect(standingLabel('aligned', question('bill', { ...names, kind: 'formal_act', act_label: 'Cosponsored' }))).toBe('Cosponsored')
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
