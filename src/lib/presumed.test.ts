import { describe, expect, it } from 'vitest'
import { act, bloc, blocMember, blocQuestion, blocSpeaker, decider, link, partySpeaker, question, report, review, role, seat, setPosition, source, track } from './fixtures.ts'
import { byPlacement, placementLabel, placementOf, tally, type Placement } from './presumed.ts'
import { isHeld, type TrackerData } from './build-tracker.ts'

// Lena speaks for Harbor Forward and Bo for the Farm bloc. Mia is in both, Nils only in the party, Ivo in neither.
const ferry = question('ferry')
const chamber = (over: Partial<TrackerData> = {}): Partial<TrackerData> => ({
  questions: [ferry],
  deciders: ['lena', 'bo', 'mia', 'nils', 'ivo'].map(decider),
  seats: ['s1', 's2', 's3', 's4', 's5'].map((id) => seat(id)),
  roles: [
    role('s1', 'lena', { affiliation: 'Harbor Forward' }),
    role('s2', 'bo', { affiliation: 'Dockside Alliance' }),
    role('s3', 'mia', { affiliation: 'Harbor Forward' }),
    role('s4', 'nils', { affiliation: 'Harbor Forward' }),
    role('s5', 'ivo', { affiliation: 'Independent' }),
  ],
  blocs: [bloc('farm', { name: 'Farm bloc' })],
  blocMembers: [blocMember('farm', 'bo'), blocMember('farm', 'mia')],
  groupSpeakers: [partySpeaker('Harbor Forward', 'lena'), blocSpeaker('farm', 'bo')],
  sources: [source('paper')],
  acts: [act('lena-says', 'lena')],
  reports: [report('paper', 'lena-says')],
  reviews: [review('lena-says', 'ferry', 'aligned')],
  ...over,
})
const presumedOf = (over: Partial<TrackerData>, deciderId: string, on = ferry) => track(chamber(over)).presumedFor(on, deciderId)

describe('presumedFor', () => {
  it('presumes a party member with no record to stand where their party’s speaker does, naming the speaker, the party and the act', () => {
    const presumed = presumedOf({}, 'nils')!
    expect(presumed.alignment).toBe('aligned')
    expect(presumed.from).toEqual([expect.objectContaining({ speaker: expect.objectContaining({ id: 'lena' }), group: expect.objectContaining({ kind: 'party', name: 'Harbor Forward' }), alignment: 'aligned' })])
    expect(presumed.from[0].entry!.act.id).toBe('lena-says')
  })

  it('leaves the member’s own standing, record and listing as they were', () => {
    const t = track(chamber())
    expect(t.listingFor(ferry, 'nils')).toEqual({ standing: 'unknown', calculated: 'unknown', set: undefined })
    expect(t.recordFor(ferry, 'nils')).toEqual([])
    expect(t.latestActsOf('nils')).toEqual([])
  })

  it('presumes nothing of the speaker, of people in other parties, or of an independent', () => {
    const t = track(chamber({ groupSpeakers: [partySpeaker('Harbor Forward', 'lena'), partySpeaker('Independent', 'lena')] }))
    for (const id of ['lena', 'bo', 'ivo']) expect(t.presumedFor(ferry, id)).toBeUndefined()
  })

  it.each([
    ['an act pointing the other way', { acts: [act('lena-says', 'lena'), act('own', 'nils')], reviews: [review('lena-says', 'ferry', 'aligned'), review('own', 'ferry', 'against')] }],
    ['an act with no date yet', { acts: [act('lena-says', 'lena'), act('own', 'nils', { occurred_on: null })], reviews: [review('lena-says', 'ferry', 'aligned'), review('own', 'ferry', 'against')] }],
    ['someone else’s account of them', { acts: [act('lena-says', 'lena'), act('own', 'nils')], reviews: [review('lena-says', 'ferry', 'aligned'), review('own', 'ferry', 'against', 'presumed')] }],
    ['a position editors set', { setPositions: [setPosition('ferry', 'nils', 'against')] }],
  ])('gives way to %s', (_, over) => {
    expect(presumedOf(over, 'nils')).toBeUndefined()
  })

  it('stays when the member’s act was reviewed as saying nothing on the question', () => {
    const silent = { ...review('own', 'ferry', 'aligned'), alignment: null, weight: null }
    expect(presumedOf({ acts: [act('lena-says', 'lena'), act('own', 'nils')], reviews: [review('lena-says', 'ferry', 'aligned'), silent] }, 'nils')?.alignment).toBe('aligned')
  })

  it('presumes both ways when a member’s party and bloc speakers are on different sides, and names each', () => {
    const presumed = presumedOf({ acts: [act('lena-says', 'lena'), act('bo-says', 'bo')], reviews: [review('lena-says', 'ferry', 'aligned'), review('bo-says', 'ferry', 'against')] }, 'mia')!
    expect(presumed.alignment).toBeNull()
    expect(presumed.from.map((f) => [f.group.name, f.speaker.id, f.alignment])).toEqual([
      ['Harbor Forward', 'lena', 'aligned'],
      ['Farm bloc', 'bo', 'against'],
    ])
  })

  it('presumes a lean when the speakers share a side but not a position', () => {
    expect(presumedOf({ acts: [act('lena-says', 'lena'), act('bo-says', 'bo')], reviews: [review('lena-says', 'ferry', 'aligned'), review('bo-says', 'ferry', 'lean_aligned')] }, 'mia')?.alignment).toBe('lean_aligned')
  })

  it('does not pass a presumption on through a speaker who has no record of their own', () => {
    // Bo is presumed from Lena here, and speaks for the farm bloc Ivo is in.
    const over = {
      roles: [role('s1', 'lena', { affiliation: 'Harbor Forward' }), role('s2', 'bo', { affiliation: 'Harbor Forward' }), role('s5', 'ivo')],
      blocMembers: [blocMember('farm', 'ivo')],
    }
    expect(presumedOf(over, 'bo')?.alignment).toBe('aligned')
    expect(presumedOf(over, 'ivo')).toBeUndefined()
  })

  it('presumes nothing from a speaker whose only record is someone else’s account, or a commitment taken back', () => {
    expect(presumedOf({ reviews: [review('lena-says', 'ferry', 'aligned', 'presumed')] }, 'nils')).toBeUndefined()
    expect(presumedOf({ acts: [act('lena-says', 'lena', { kind: 'commits', withdrawn_on: '2026-02-01' })], reviews: [review('lena-says', 'ferry', 'aligned', 'concrete')] }, 'nils')).toBeUndefined()
  })

  it('presumes nothing from a claim about a speaker until an editor has published it', () => {
    const sentIn = review('lena-says', 'ferry', 'aligned', 'clear', 'a-reader')
    expect(track(chamber({ reviews: [sentIn] })).listingFor(ferry, 'lena').standing).toBe('aligned')
    expect(presumedOf({ reviews: [sentIn] }, 'nils')).toBeUndefined()
    expect(presumedOf({ reviews: [sentIn, review('lena-says', 'ferry', 'aligned')] }, 'nils')?.alignment).toBe('aligned')
  })

  it('does not point to an act that sits across from the position editors set for the speaker', () => {
    const presumed = presumedOf({ setPositions: [setPosition('ferry', 'lena', 'against')] }, 'nils')!
    expect(presumed.alignment).toBe('against')
    expect(presumed.from[0].entry).toBeUndefined()
  })

  it('takes a position editors set for the speaker, with no act to point to', () => {
    const presumed = presumedOf({ acts: [], reports: [], reviews: [], setPositions: [setPosition('ferry', 'lena', 'against')] }, 'nils')!
    expect(presumed.alignment).toBe('against')
    expect(presumed.from[0].entry).toBeUndefined()
  })

  it('follows the seat held on the day viewed', () => {
    const roles = [role('s1', 'lena', { affiliation: 'Harbor Forward' }), role('s4', 'nils', { affiliation: 'Harbor Forward', starts_on: '2027-01-01' }), role('s3', 'mia', { affiliation: 'Harbor Forward', certainty: 'possible' })]
    expect(presumedOf({ roles }, 'nils')).toBeUndefined()
    expect(presumedOf({ roles }, 'mia')).toBeUndefined()
    expect(track(chamber({ roles }), '2027-01-02').presumedFor(ferry, 'nils')?.alignment).toBe('aligned')
  })

  it('counts a bloc or a party only in its own body', () => {
    const elsewhere = { blocs: [bloc('farm', { body_id: 'other' })], blocMembers: [blocMember('farm', 'ivo')], groupSpeakers: [blocSpeaker('farm', 'lena'), partySpeaker('Harbor Forward', 'lena', 'other')] }
    expect(presumedOf(elsewhere, 'ivo')).toBeUndefined()
    expect(presumedOf(elsewhere, 'nils')).toBeUndefined()
  })
})

describe('presumedFor and the questions a bloc speaks on', () => {
  // Mia's party speaker and bloc speaker are on different sides of both questions.
  const wells = question('wells')
  const permits = question('permits', { parent_id: 'wells' })
  const sayings = [ferry, wells, permits].flatMap((q) => [review('lena-says', q.id, 'aligned'), review('bo-says', q.id, 'against')])
  const split = (blocQuestions: TrackerData['blocQuestions']) => ({ questions: [ferry, wells, permits], acts: [act('lena-says', 'lena'), act('bo-says', 'bo')], reviews: sayings, blocQuestions })

  it('hears a bloc with none listed on every question', () => {
    for (const q of [ferry, wells, permits]) expect(presumedOf(split([]), 'mia', q)!.alignment).toBeNull()
  })

  it('hears a bloc only on the questions listed and those under them, and the party on all', () => {
    const over = split([blocQuestion('farm', 'wells')])
    expect(presumedOf(over, 'mia', wells)!.alignment).toBeNull()
    expect(presumedOf(over, 'mia', permits)!.alignment).toBeNull()
    expect(presumedOf(over, 'mia', ferry)).toMatchObject({ alignment: 'aligned', from: [{ group: { kind: 'party' } }] })
  })

  it('does not take a bloc listed on a sub-question to speak on the question above', () => {
    const over = split([blocQuestion('farm', 'permits')])
    expect(presumedOf(over, 'mia', permits)!.alignment).toBeNull()
    expect(presumedOf(over, 'mia', wells)!.alignment).toBe('aligned')
  })

  it('leaves other blocs as they were', () => {
    expect(presumedOf(split([blocQuestion('another', 'wells')]), 'mia', ferry)!.alignment).toBeNull()
  })
})

describe('presumedFor and the questions under a question', () => {
  const measure = question('card', { parent_id: 'ferry' })
  const signed = question('ordinance', { parent_id: 'ferry', kind: 'formal_act' })

  it('takes a speaker’s position on a sub-question there, and nothing from their position on the question above', () => {
    expect(presumedOf({ questions: [ferry, measure] }, 'nils', measure)).toBeUndefined()
    expect(presumedOf({ questions: [ferry, measure], reviews: [review('lena-says', 'card', 'against')] }, 'nils', measure)?.alignment).toBe('against')
    expect(presumedOf({ questions: [ferry, measure], reviews: [review('lena-says', 'card', 'against')] }, 'nils')).toBeUndefined()
  })

  it('carries a speaker’s act on a measure up to its parent, and presumes nobody has done the act itself', () => {
    const over = { questions: [ferry, signed], acts: [act('lena-says', 'lena', { kind: 'commits' as const })], reviews: [review('lena-says', 'ordinance', 'aligned', 'concrete')] }
    expect(presumedOf(over, 'nils')?.alignment).toBe('aligned')
    expect(presumedOf(over, 'nils', signed)).toBeUndefined()
  })

  it('presumes nothing on an ask, which is put to one person about what they will do', () => {
    const ask = question('ask', { parent_id: 'ferry' })
    expect(presumedOf({ questions: [ferry, ask], questionDeciders: [link('ask', 'nils')], reviews: [review('lena-says', 'ask', 'aligned')] }, 'nils', ask)).toBeUndefined()
  })
})

describe('tally', () => {
  it('counts presumed people apart from stated ones, and those presumed both ways in neither', () => {
    const t = track(chamber({ acts: [act('lena-says', 'lena'), act('bo-says', 'bo')], reviews: [review('lena-says', 'ferry', 'aligned'), review('bo-says', 'ferry', 'against')] }))
    expect(tally(t.board(ferry).filter(isHeld).map((r) => r.incumbent))).toEqual([
      { standing: 'aligned', presumed: false, count: 1 },
      { standing: 'aligned', presumed: true, count: 1 },
      { standing: 'unknown', presumed: true, count: 1 },
      { standing: 'unknown', presumed: false, count: 1 },
      { standing: 'against', presumed: false, count: 1 },
    ])
  })
})

describe('placements', () => {
  it('puts presumed places on the inner side of stated ones on both sides of a chart', () => {
    const places: Placement[] = [
      { standing: 'against', presumed: false },
      { standing: 'against', presumed: true },
      { standing: 'aligned', presumed: true },
      { standing: 'aligned', presumed: false },
    ]
    expect(places.sort(byPlacement).map((p) => placementLabel(p, ferry))).toEqual(['Supports', 'Presumed to support', 'Presumed to oppose', 'Opposes'])
  })

  it('names someone presumed both ways as that, not as having no record', () => {
    expect(placementLabel(placementOf({ standing: 'unknown', presumed: { alignment: null, from: [] } }), ferry)).toBe('Presumed both ways')
  })
})
