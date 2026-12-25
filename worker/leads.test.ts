import { describe, expect, it } from 'vitest'
import { alreadyProposed, leadFromHit, nameFinder, rosterMatcher } from './leads.ts'

const person = (id: string, name: string, sort_name: string, other_names: string[] = []) => ({ id, name, sort_name, other_names })
const roster = [
  person('jayapal', 'Pramila Jayapal', 'Jayapal, Pramila'),
  person('barragan', 'Nanette Diaz Barragán', 'Barragán, Nanette'),
  person('adams', 'Alma S. Adams', 'Adams, Alma'),
  person('smith-a', 'Adam Smith', 'Smith, Adam'),
  person('smith-j', 'Jason Smith', 'Smith, Jason'),
]
const match = rosterMatcher(roster)

describe('rosterMatcher', () => {
  it('matches a full name, with or without a middle name or accents', () => {
    expect(match('Today Pramila Jayapal said the bill would pass')).toEqual(['jayapal'])
    expect(match('Nanette Diaz Barragan signs on')).toEqual(['barragan'])
    expect(match('Alma Adams and Alma S. Adams are one person')).toEqual(['adams'])
    expect(match('Pramila Jayapal’s bill')).toEqual(['jayapal'])
    expect(match('Alma “Al” Adams and Nanette (Diaz) Barragán')).toEqual(['barragan', 'adams'])
  })

  it('matches a titled last name only when the last name is unique', () => {
    expect(match('Rep. Jayapal reintroduces the bill')).toEqual(['jayapal'])
    expect(match('Congresswoman Jayapal reintroduces the bill')).toEqual(['jayapal'])
    expect(match('Rep. Smith reintroduces the bill')).toEqual([])
    expect(match('Jason Smith reintroduces the bill')).toEqual(['smith-j'])
  })

  it('does not take a lower-case word after a title for a last name', () => {
    const named = rosterMatcher([person('may', 'Theresa May', 'May, Theresa'), person('long', 'Billy Long', 'Long, Billy'), person('blasio', 'Bill de Blasio', 'de Blasio, Bill')])
    expect(named('The senator may decide this week, and the pipe is 10 cm long')).toEqual([])
    expect(named('Sen. May and Rep. Long decide this week')).toEqual(['may', 'long'])
    expect(named('Mayor de Blasio decides this week')).toEqual(['blasio'])
  })

  it('does not match a bare last name', () => {
    expect(match('Jayapal reintroduces the bill')).toEqual([])
    expect(match('A minister. Jayapal was not there.')).toEqual([])
  })

  it('does not match a name split across unrelated words', () => {
    expect(match('Alma mater of the late John Quincy Adams')).toEqual([])
    expect(match('Alma, Adams and others')).toEqual([])
    expect(match('They thanked Alma. Adams County voted later.')).toEqual([])
    expect(match('Pramila\nJayapal')).toEqual([])
  })

  it('does not take the first of two people who share a last name for both', () => {
    expect(match('Jason and Adam Smith spoke')).toEqual(['smith-a'])
    expect(match('Jason And Adam Smith Spoke')).toEqual(['smith-a'])
  })

  it('reads the name an article shows, as well as the sort name', () => {
    const shown = rosterMatcher([person('grassley', 'Chuck Grassley', 'Grassley, Charles'), person('casey', 'Robert P. Casey Jr.', 'Casey, Bob')])
    expect(shown('Chuck Grassley objected')).toEqual(['grassley'])
    expect(shown('Charles Grassley objected')).toEqual(['grassley'])
    expect(shown('Robert Casey and Bob Casey are one person')).toEqual(['casey'])
  })

  it('reads a shown name that drops part of the last name, and then counts both last names as theirs', () => {
    const shown = rosterMatcher([person('lopez-rivera', 'Ana Lopez', 'Lopez Rivera, Ana'), person('lopez', 'Bo Lopez', 'Lopez, Bo'), person('rivera', 'Cy Rivera', 'Rivera, Cy')])
    expect(shown('Ana Lopez spoke, and so did Ana Lopez Rivera')).toEqual(['lopez-rivera'])
    expect(shown('Rep. Lopez spoke')).toEqual([])
    expect(shown('Rep. Lopez Rivera spoke')).toEqual(['lopez-rivera'])
    expect(shown('Rep. Rivera spoke')).toEqual(['rivera'])
  })

  describe('initials', () => {
    const spaced = rosterMatcher([person('dks', 'D. K. Shivakumar', 'Shivakumar, D. K.')])
    const tight = rosterMatcher([person('dks', 'D.K. Shivakumar', 'Shivakumar, D.K.')])
    const bare = rosterMatcher([person('dks', 'DK Shivakumar', 'Shivakumar, DK')])

    it.each(['D.K. Shivakumar', 'D. K. Shivakumar', 'DK Shivakumar', 'D K Shivakumar', 'D.K.Shivakumar'])('finds %s however the roster spaces the initials', (written) => {
      for (const matcher of [spaced, tight, bare]) expect(matcher(`Today ${written} said the bill would pass`)).toEqual(['dks'])
    })

    it('does not match other initials, or one of the two', () => {
      expect(spaced('D. Shivakumar and K. Shivakumar and B. K. Shivakumar')).toEqual([])
    })

    it('does not join a lower-case letter to an initial', () => {
      expect(spaced('They gave a D. K. Shivakumar aide the letter')).toEqual(['dks'])
    })

    it('does not take initials alone, given as an other name, for the person', () => {
      const alone = rosterMatcher([person('dks', 'D. K. Shivakumar', 'Shivakumar, D. K.', ['DK'])])
      expect(alone('The DK district and D.K. Rao')).toEqual([])
    })

    it('still reads a middle initial as a middle name', () => {
      expect(match('Alma S. Adams and Alma S Adams')).toEqual(['adams'])
    })
  })

  describe('a person known by one name', () => {
    const oneName = rosterMatcher([
      person('sidda', 'Siddaramaiah', 'Siddaramaiah'),
      person('no-first', 'Madhavi', 'Madhavi,'),
      person('ravi', 'Ravi Madhavi', 'Madhavi, Ravi'),
      person('grace', 'Grace', 'Grace'),
      person('west-virginia', 'West Virginia', 'West Virginia'),
      person('virginia', 'Virginia', 'Virginia'),
    ])

    it('matches the name as a whole word, capitalised', () => {
      expect(oneName('Siddaramaiah says the bill will pass')).toEqual(['sidda'])
      expect(oneName('The chief minister, Siddaramaiah, spoke; so did Siddaramaiah’s office')).toEqual(['sidda'])
      expect(oneName('Madhavi spoke')).toEqual(['no-first'])
      expect(oneName('Siddaramaiahs and siddaramaiah and Siddaramaiahpura')).toEqual([])
    })

    it('does not match a common word unless a title comes before it', () => {
      expect(oneName('Grace is what the bill lacks')).toEqual([])
      expect(oneName('Councillor Grace voted against')).toEqual(['grace'])
    })

    it('does not match inside a longer name on the roster', () => {
      expect(oneName('Ravi Madhavi spoke')).toEqual(['ravi'])
      expect(oneName('West Virginia ratified')).toEqual(['west-virginia'])
      expect(oneName('Virginia ratified')).toEqual(['virginia'])
      expect(oneName('Virginia ratified. West Virginia did not.')).toEqual(['west-virginia', 'virginia'])
    })

    it('does not match when the text also names someone on the roster with that word in their name', () => {
      expect(oneName('Ravi Madhavi spoke. Madhavi then left.')).toEqual(['ravi'])
    })

    it('leaves a title before a shared name to nobody but the person known by it alone', () => {
      expect(oneName('Minister Madhavi spoke')).toEqual(['no-first'])
    })
  })

  describe('other names', () => {
    const others = rosterMatcher([
      person('sanders', 'Bernard Sanders', 'Sanders, Bernard', ['Bernie Sanders']),
      person('moreno', 'Bernie Moreno', 'Moreno, Bernie'),
      person('ocasio', 'Alexandria Ocasio-Cortez', 'Ocasio-Cortez, Alexandria', ['AOC', 'Sandy Ocasio']),
      person('dks', 'D. K. Shivakumar', 'Shivakumar, D. K.', ['D. K. Shivkumar']),
    ])

    it('matches each other name as the full name does', () => {
      expect(others('Bernie Sanders on single payer')).toEqual(['sanders'])
      expect(others('Bernard Sanders on single payer')).toEqual(['sanders'])
      expect(others('Sandy Ocasio grew up in the Bronx')).toEqual(['ocasio'])
      expect(others('DK Shivkumar and Minister Shivkumar')).toEqual(['dks'])
    })

    it('matches an other name of one word as a whole word', () => {
      expect(others('What AOC said about the bill')).toEqual(['ocasio'])
      expect(others('The aoc label on the wine')).toEqual([])
    })

    it('does not match the first word of an other name alone', () => {
      expect(others('Bernie Moreno on single payer')).toEqual(['moreno'])
      expect(others('Bernie on single payer')).toEqual([])
    })

    it('reads a hyphenated last name with a hyphen or a space', () => {
      expect(others('Alexandria Ocasio Cortez spoke')).toEqual(['ocasio'])
      expect(others('Rep. Ocasio-Cortez spoke')).toEqual(['ocasio'])
    })
  })

  it('does not match a titled last name that is the first name of someone else the text names', () => {
    const both = rosterMatcher([person('jordan', 'Jim Jordan', 'Jordan, Jim'), person('jordan-smith', 'Jordan Smith', 'Smith, Jordan')])
    expect(both('Rep. Jordan Smith spoke')).toEqual(['jordan-smith'])
    expect(both('Rep. Jordan spoke')).toEqual(['jordan'])
  })
})

describe('leadFromHit', () => {
  const hit = { url: 'https://example.com/a', title: 'Rep. Jayapal on single payer', description: 'Pramila Jayapal said she would reintroduce it.', lastModifiedDate: '2026-11-02T10:00:00' }

  it('turns a hit into a proposal with no reading and the page date', () => {
    expect(leadFromHit(hit, 'q', 'query', match)).toMatchObject({
      source: { url: 'https://example.com/a' },
      items: [{ question_id: 'q', decider_id: 'jayapal', reading: null, occurred_on: '2026-11-02' }],
    })
  })

  it('claims no weight and gives no reason for being unread when the article was never fetched', () => {
    const lead = leadFromHit(hit, 'q', 'query', match)
    expect(lead?.unread).toBeUndefined()
    expect(lead?.items[0]).not.toHaveProperty('weight')
    expect(lead?.note).toBe('Search excerpt, not a verified quote. Found by searching: query')
  })

  it('carries why the article was not read, as a code and in the note', () => {
    const lead = leadFromHit(hit, 'q', 'query', match, { unread: 'refused', why: 'The article was not read: The site answered 403.' })
    expect(lead?.unread).toBe('refused')
    expect(lead?.note).toBe('Search excerpt, not a verified quote. Found by searching: query\nThe article was not read: The site answered 403.')
  })

  it('makes one proposal with an item for each person the hit names', () => {
    const lead = leadFromHit({ ...hit, description: 'Pramila Jayapal and Alma Adams both spoke.' }, 'q', 'query', match)
    expect(lead?.items.map((i) => i.decider_id)).toEqual(['jayapal', 'adams'])
  })

  it('drops hits that name nobody, or name a crowd', () => {
    expect(leadFromHit({ ...hit, title: 'Health policy news', description: 'Nothing about anyone in particular.' }, 'q', 'query', match)).toBeNull()
    const crowd = 'Pramila Jayapal, Alma Adams, Adam Smith and Jason Smith all spoke.'
    expect(leadFromHit({ ...hit, description: crowd }, 'q', 'query', match)).toBeNull()
  })
})

describe('alreadyProposed', () => {
  const item = { question_id: 'm4a', decider_id: 'jayapal', quote: 'I will vote for it.' }
  const earlier = (status: 'standing' | 'turned down', quote = 'A search excerpt about the bill.') => [{ ...item, turnedDown: status === 'turned down', quote }]

  it('turns away anything for the same person and question while an item has not been turned down', () => {
    expect(alreadyProposed(earlier('standing'), item, 'reader')).toBe(true)
    expect(alreadyProposed(earlier('standing'), { ...item, decider_id: 'adams' }, 'reader')).toBe(false)
    expect(alreadyProposed(earlier('standing'), { ...item, question_id: 'other' }, 'reader')).toBe(false)
  })

  it('lets a person bring a different quote after the editors turned one down, and not the same one', () => {
    expect(alreadyProposed(earlier('turned down'), item, 'reader')).toBe(false)
    expect(alreadyProposed(earlier('turned down', item.quote), item, 'reader')).toBe(true)
  })

  it('keeps a search hit the editors turned down turned down, however the next search excerpts it', () => {
    expect(alreadyProposed(earlier('turned down'), item, 'news_search')).toBe(true)
  })

  it('keeps an item the editors turned down turned down when a model reads the same article again', () => {
    expect(alreadyProposed(earlier('turned down'), item, 'model')).toBe(true)
  })
})

describe('nameFinder', () => {
  const people = [person('ann', 'Ann Alpha', 'Alpha, Ann'), person('smith-a', 'Adam Smith', 'Smith, Adam'), person('smith-j', 'Jason Smith', 'Smith, Jason'), person('king', 'Kay King', 'King, Kay'), person('berg', 'Vera van den Berg', 'van den Berg, Vera')]
  const wordsFound = (text: string, lastNames = true) => nameFinder(people, { lastNames })(text).map(({ id, start, end }) => [id, text.slice(start, end)])

  it('gives each place a person is named, and the words of the name', () => {
    expect(wordsFound('Ann Alpha spoke. Later Rep. Alpha’s office wrote to Ann B. Alpha.', false)).toEqual([
      ['ann', 'Ann Alpha'],
      ['ann', 'Alpha’s'],
      ['ann', 'Ann B. Alpha'],
    ])
  })

  it('takes a last name alone only when asked to, and only for someone the text names in full', () => {
    const text = 'Ann Alpha spoke. “It will pass,” Alpha said.'
    expect(wordsFound(text, false)).toEqual([['ann', 'Ann Alpha']])
    expect(wordsFound(text)).toEqual([['ann', 'Ann Alpha'], ['ann', 'Alpha']])
    expect(wordsFound('“It will pass,” Alpha said.')).toEqual([])
    expect(wordsFound('Vera van den Berg spoke. “No,” van den Berg said.')).toEqual([['berg', 'Vera van den Berg'], ['berg', 'van den Berg']])
  })

  it('does not take a last name two people on the roster have, or a common word', () => {
    expect(wordsFound('Adam Smith spoke. Smith left.')).toEqual([['smith-a', 'Adam Smith']])
    expect(wordsFound('Kay King spoke. King Street was closed. King left.')).toEqual([['king', 'Kay King']])
  })

  it('takes a last name of two letters, and not the same letters as initials', () => {
    const find = nameFinder([person('wu', 'Cy Wu', 'Wu, Cy')], { lastNames: true })
    expect(find('Cy Wu spoke. “No,” Wu said.')).toHaveLength(2)
    expect(find('Cy Wu spoke at W.U. on Monday.')).toHaveLength(1)
  })

  it('does not take a last name that is part of another name', () => {
    for (const other of ['Tom Alpha', 'Alpha Street', 'T. Alpha', 'Beta-Alpha', 'alpha']) expect(wordsFound(`Ann Alpha spoke. Then ${other} was named.`)).toEqual([['ann', 'Ann Alpha']])
    for (const hers of ['Ms Alpha', 'Dr. Alpha', 'as Alpha', 'But Alpha', 'President Alpha', 'Councilwoman Alpha', 'Tuesday Alpha', 'Alpha Jr.', 'Alpha (D-Ohio)', 'Alpha “No” Beta']) expect(wordsFound(`Ann Alpha spoke. Then ${hers} was named.`)).toHaveLength(2)
  })
})
