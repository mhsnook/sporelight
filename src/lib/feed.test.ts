import { describe, expect, it } from 'vitest'
import { EDITORS_ID, NEWS_READER_ID, type Direction } from '../../shared/schema.ts'
import type { TrackerData } from './build-tracker.ts'
import type { Claim } from './claims.ts'
import { buildStories, buildWaiting, feedPage, mergeFeed, pageHolding, questionFamily } from './feed.ts'
import { act, data, decider, decision, incoming, item, onFile, proposal, question, review, reviewer, report, role, seat, setPosition, source, track } from './fixtures.ts'

const at = (day: string, time = '12:00') => `${day}T${time}:00.000Z`

const policy = question('policy')
const bill = question('bill', { parent_id: 'policy', kind: 'formal_act', sort: 1 })
const markup = question('markup', { parent_id: 'bill', sort: 2 })
const other = question('other', { sort: 3 })
const elsewhere = question('elsewhere', { body_id: 'council' })

const bodies = [
  ...data({}).bodies,
  { id: 'council', slug: 'council', name: 'Council', jurisdiction: null, description: null, is_demo: true, sort: 1, next_term_on: null, next_term_label: null },
]

// One act and its first report share the moment an editor published them, as planReview writes them.
const published = (id: string, deciderId: string, sourceId: string, when: string, over: Parameters<typeof act>[2] = {}) => ({
  act: act(id, deciderId, { created_at: when, ...over }),
  report: report(sourceId, id, { created_at: when }),
})

const article = [
  published('ann-says', 'ann', 'paper', at('2026-11-12')),
  published('bob-says', 'bob', 'paper', at('2026-11-12'), { occurred_on: '2026-11-10' }),
]
const cosponsor = published('cosponsor', 'ann', 'record', at('2026-11-10'), { kind: 'commits', occurred_on: '2026-03-01' })
const councilVote = published('council-vote', 'cy', 'minutes', at('2026-11-15'), { kind: 'does' })
const aside = published('aside', 'ann', 'blog', at('2026-11-14'))
// A later article reporting an act already on file, with its own excerpt.
const followUp = report('wire', 'bob-says', { created_at: at('2026-11-16'), excerpt: 'Bob said it again.', passage: 'Asked on Monday, Bob said it again. He did not say more.' })

const trackerData = data({
  bodies,
  deciders: [decider('ann'), decider('bob'), decider('cy')],
  seats: [seat('s1'), seat('s2'), seat('c1', { body_id: 'council' })],
  roles: [role('s1', 'ann'), role('s2', 'bob'), role('c1', 'cy')],
  questions: [policy, bill, markup, other, elsewhere],
  sources: ['paper', 'record', 'minutes', 'blog', 'wire', 'unread'].map((id) => source(id)),
  acts: [...article.map((p) => p.act), cosponsor.act, councilVote.act, aside.act, act('unread', 'ann', { created_at: at('2026-11-17') })],
  reports: [...article.map((p) => p.report), cosponsor.report, councilVote.report, aside.report, followUp, report('unread', 'unread', { created_at: at('2026-11-17') })],
  decisions: [
    decision('ann-says', 'policy', 'aligned'),
    decision('bob-says', 'policy', 'against'),
    decision('bob-says', 'markup', 'against'),
    decision('cosponsor', 'bill', 'aligned', 'concrete'),
    decision('aside', 'other', 'mixed'),
    decision('council-vote', 'elsewhere', 'aligned'),
  ],
})
const tracker = track(trackerData)

const keys = (stories: { source: { id: string } }[]) => stories.map((s) => s.source.id)
const people = (story: { items: { decider: { id: string } }[] }) => story.items.map((i) => i.decider.id)

describe('stories', () => {
  const stories = buildStories(tracker)

  it('are one per source and publishing moment, newest first', () => {
    expect(keys(stories)).toEqual(['wire', 'minutes', 'blog', 'paper', 'record'])
  })

  it('gather everyone a source reports in one story', () => {
    expect(people(stories.find((s) => s.source.id === 'paper')!)).toEqual(['ann', 'bob'])
  })

  it('leave out an act with no reading, which says nothing on any question', () => {
    expect(keys(stories)).not.toContain('unread')
  })

  it('say every question an act is read on, the direct reading before the implied one', () => {
    const [item] = stories.find((s) => s.source.id === 'record')!.items
    expect(item.readings.map((r) => [r.question.id, r.reading.alignment, r.via?.id])).toEqual([
      ['bill', 'aligned', undefined],
      ['policy', 'aligned', 'bill'],
    ])
  })

  it('mark a later report of an act already on file, with that source’s own words', () => {
    const [item] = stories.find((s) => s.source.id === 'wire')!.items
    expect(item.isNew).toBe(false)
    expect(item.words).toBe('Bob said it again.')
    const [first] = stories.find((s) => s.source.id === 'paper')!.items
    expect(first.isNew).toBe(true)
    expect(first.words).toBe('ann-says')
  })

  it('carry the passage a report kept, and none where it kept none', () => {
    expect(stories.find((s) => s.source.id === 'wire')!.items[0].passage).toBe('Asked on Monday, Bob said it again. He did not say more.')
    expect(stories.find((s) => s.source.id === 'paper')!.items.map((i) => i.passage)).toEqual([null, null])
  })

  it('are marked as demo data when read on a question in a demo body', () => {
    expect(stories.filter((s) => s.isDemo).map((s) => s.source.id)).toEqual(['minutes'])
  })
})

describe('a story’s time', () => {
  const [arrived, nextDay, weekLater, later] = [at('2026-11-10'), at('2026-11-11'), at('2026-11-17'), at('2026-11-20')]
  // One report that came in on `arrived`, beside stories published on the day they came in.
  const came = (over: Partial<TrackerData> = {}) =>
    data({
      bodies,
      deciders: trackerData.deciders,
      questions: trackerData.questions,
      sources: ['late', 'prompt', 'filed'].map((id) => source(id)),
      acts: [act('late-act', 'ann', { created_at: arrived }), act('late-too', 'bob', { created_at: arrived }), act('prompt-act', 'ann', { created_at: nextDay })],
      reports: [report('late', 'late-act', { created_at: arrived }), report('late', 'late-too', { created_at: arrived }), report('prompt', 'prompt-act', { created_at: nextDay })],
      decisions: [decision('prompt-act', 'policy', 'aligned', 'clear', 'ed', nextDay)],
      ...over,
    })
  const base = came()

  it('name who sent the source in when only one of its reports still tells', () => {
    const decisions = [...base.decisions, decision('late-act', 'policy', 'aligned', 'clear', 'ed', nextDay), decision('late-too', 'policy', 'aligned', 'clear', 'ed', nextDay)]
    const sent = { ...review('late-too', 'policy', 'aligned', 'clear', 'ana'), created_at: arrived, updated_at: arrived }
    const story = buildStories(track(came({ decisions, reviews: [sent] }))).find((s) => s.source.id === 'late')!
    expect(story.sender?.id).toBe('ana')
  })

  const publishedAt = (more: TrackerData['decisions'], over: Partial<TrackerData> = {}, filter = {}) =>
    buildStories(track(came({ decisions: [...base.decisions, ...more], ...over })), filter).find((s) => s.source.id === 'late')?.at

  it('is when an editor published it, so one published late is at the top', () => {
    const stories = buildStories(track(came({ decisions: [...base.decisions, decision('late-act', 'policy', 'aligned', 'clear', 'ed', weekLater)] })))
    expect(stories.map((s) => [s.source.id, s.at, s.arrivedAt])).toEqual([
      ['late', weekLater, arrived],
      ['prompt', nextDay, nextDay],
    ])
  })

  it('is the first publishing decision, not a later one or an earlier one that turned it down', () => {
    const first = decision('late-act', 'policy', 'aligned', 'clear', 'ed', weekLater)
    expect(publishedAt([decision('late-act', 'policy', null, null, 'ed', nextDay), first, decision('late-act', 'other', 'against', 'clear', 'ed', later)])).toBe(weekLater)
  })

  it('stays the same when more of the story is published, when it is filtered, and when the first decision is turned round', () => {
    const both = [decision('late-act', 'policy', 'aligned', 'clear', 'ed', weekLater), decision('late-too', 'other', 'against', 'clear', 'ed', later)]
    expect(publishedAt(both)).toBe(weekLater)
    expect(publishedAt(both, {}, { questionId: 'other' })).toBe(weekLater)
    expect(publishedAt([...both, decision('late-act', 'policy', null, null, 'ed', at('2026-11-21'))])).toBe(weekLater)
  })

  it('stays the same when the editor who published it is stopped and another decision stands', () => {
    const people = [reviewer('ed'), reviewer('gone', 'person', { deactivated_at: later, reviews_stopped_at: later })]
    const made = [decision('late-act', 'policy', 'aligned', 'clear', 'gone', weekLater), decision('late-act', 'policy', 'aligned', 'clear', 'ed', at('2026-11-21'))]
    expect(publishedAt(made, { people })).toBe(weekLater)
  })

  it('is never before the report came in, as for a report added to an act already published', () => {
    expect(publishedAt([decision('late-act', 'policy', 'aligned', 'clear', 'ed', at('2026-11-01'))])).toBe(arrived)
  })

  it('is when an editor marked it as an act already on the record, when that is what published it', () => {
    const onRecord = {
      acts: [...base.acts, act('filed-act', 'ann', { created_at: at('2026-10-01') })],
      reports: [...base.reports, report('filed', 'filed-act', { created_at: at('2026-10-01') })],
    }
    const filed = decision('filed-act', 'policy', 'aligned', 'clear', 'ed', at('2026-10-01'))
    const sameActs = [{ act_id: 'late-act', same_as_id: 'filed-act', marked_by: 'ed', marked_at: weekLater }]
    expect(publishedAt([filed], { ...onRecord, sameActs })).toBe(weekLater)
    // Published on its own before it was marked, so readers saw it then.
    expect(publishedAt([filed, decision('late-act', 'policy', 'aligned', 'clear', 'ed', nextDay)], { ...onRecord, sameActs })).toBe(nextDay)
    // An editor had turned the marked act down on its own, which does not hide it once it is shown as the other.
    expect(publishedAt([filed, decision('late-act', 'policy', null, null, 'ed', nextDay)], { ...onRecord, sameActs })).toBe(weekLater)
    // The story of the act on the record keeps its own time.
    const stories = buildStories(track(came({ ...onRecord, sameActs, decisions: [filed] })))
    expect(stories.find((s) => s.source.id === 'filed')?.at).toBe(at('2026-10-01'))
  })

  it('is when a published act was marked the same as one still waiting, but not when that one had been turned down', () => {
    const sameActs = [{ act_id: 'prompt-act', same_as_id: 'late-act', marked_by: 'ed', marked_at: weekLater }]
    expect(publishedAt([], { sameActs })).toBe(weekLater)
    const turnedDown = decision('late-act', 'policy', null, null, 'ed', nextDay)
    expect(publishedAt([turnedDown], { sameActs })).toBeUndefined()
    expect(publishedAt([turnedDown, decision('late-act', 'policy', 'aligned', 'clear', 'ed', later)], { sameActs })).toBe(later)
  })

  it('is not the time of a mark that published nothing', () => {
    // `prompt-act` had been turned down again when the mark was made.
    const sameActs = [{ act_id: 'late-act', same_as_id: 'prompt-act', marked_by: 'ed', marked_at: at('2026-11-14') }]
    const turnedDown = decision('prompt-act', 'policy', null, null, 'ed', at('2026-11-13'))
    expect(publishedAt([turnedDown, decision('prompt-act', 'policy', 'aligned', 'clear', 'ed', weekLater)], { sameActs })).toBe(weekLater)
  })

  it('is when the work of the editor who had turned it down was stopped, when that is what published it', () => {
    const people = [reviewer('ed'), reviewer('gone', 'person', { deactivated_at: weekLater, reviews_stopped_at: weekLater })]
    const sameActs = [{ act_id: 'prompt-act', same_as_id: 'late-act', marked_by: 'ed', marked_at: at('2026-11-14') }]
    expect(publishedAt([decision('late-act', 'policy', null, null, 'gone', nextDay)], { people, sameActs })).toBe(weekLater)
  })

  it('follows a chain of marks', () => {
    const mark = (actId: string, sameAsId: string, markedAt: string) => ({ act_id: actId, same_as_id: sameAsId, marked_by: 'ed', marked_at: markedAt })
    // Turned down on the act in the middle, whose decision gives way once it is shown as the last act.
    const chain = {
      acts: [...base.acts, act('middle', 'ann', { created_at: arrived })],
      sameActs: [mark('prompt-act', 'middle', at('2026-11-14')), mark('middle', 'late-act', weekLater)],
    }
    expect(publishedAt([decision('middle', 'policy', null, null, 'ed', arrived)], chain)).toBe(weekLater)
  })

  it('does not count a repeat that a mark dropped before it was published, and counts one readers had seen', () => {
    // The same source reported `first-act` in an earlier story, and `late-act` repeats it.
    const repeat = {
      acts: [...base.acts, act('first-act', 'ann', { created_at: at('2026-10-01') })],
      reports: [...base.reports, report('late', 'first-act', { created_at: at('2026-10-01') })],
      sameActs: [{ act_id: 'late-act', same_as_id: 'first-act', marked_by: 'ed', marked_at: weekLater }],
    }
    const made = [decision('first-act', 'policy', 'aligned', 'clear', 'ed', at('2026-10-01')), decision('late-too', 'policy', 'aligned', 'clear', 'ed', later)]
    const time = (more: TrackerData['decisions']) => buildStories(track(came({ ...repeat, decisions: [...made, ...more] }))).find((s) => s.arrivedAt === arrived)?.at
    expect(time([])).toBe(later)
    expect(time([decision('late-act', 'policy', 'aligned', 'clear', 'ed', nextDay)])).toBe(nextDay)
  })
})

describe('filters', () => {
  it('take a question and everything under it, at any depth', () => {
    expect([...questionFamily(tracker, 'policy')].sort()).toEqual(['bill', 'markup', 'policy'])
    expect(keys(buildStories(tracker, { questionId: 'policy' }))).toEqual(['wire', 'paper', 'record'])
    expect(keys(buildStories(tracker, { questionId: 'markup' }))).toEqual(['wire', 'paper'])
  })

  it('keep only the people in a story the filter keeps, and put their matching readings first', () => {
    const paper = buildStories(tracker, { questionId: 'markup' }).find((s) => s.source.id === 'paper')!
    expect(people(paper)).toEqual(['bob'])
    expect(paper.items[0].readings.map((r) => r.question.id)).toEqual(['markup', 'policy'])
  })

  it('take a body: people seated in it, on questions put to it', () => {
    expect(keys(buildStories(tracker, { bodyId: 'council' }))).toEqual(['minutes'])
    expect(keys(buildStories(tracker, { questionId: 'policy', bodyId: 'council' }))).toEqual([])
  })

  it('survive two questions that name each other as parent', () => {
    const loop = track({ questions: [question('a', { parent_id: 'b' }), question('b', { parent_id: 'a' })] })
    expect([...questionFamily(loop, 'a')].sort()).toEqual(['a', 'b'])
  })
})

describe('paging', () => {
  const feed = mergeFeed(buildStories(tracker), [])
  const ids = (page: typeof feed) => page.map((f) => (f.kind === 'published' ? f.story.source.id : f.story.proposal.id))

  it('starts at the newest and gives a cursor while more remain', () => {
    const first = feedPage(feed, undefined, 2)
    expect(ids(first.page)).toEqual(['wire', 'minutes'])
    expect(first.isFirst).toBe(true)
    const second = feedPage(feed, first.older, 2)
    expect(ids(second.page)).toEqual(['blog', 'paper'])
    const last = feedPage(feed, second.older, 2)
    expect(ids(last.page)).toEqual(['record'])
    expect(last.older).toBeUndefined()
  })

  it('finds the page that holds one story, with the same way on to older ones, and nothing for a story not in the feed', () => {
    const second = feedPage(feed, feedPage(feed, undefined, 2).older, 2)
    expect(pageHolding(feed, second.page[1].story.key, 2)).toEqual(second)
    expect(pageHolding(feed, feed[0].story.key, 2)?.isFirst).toBe(true)
    expect(pageHolding(feed, 'proposal:not-in-the-feed', 2)).toBeNull()
  })

  it('goes back to the newest when the cursor is not one', () => {
    expect(feedPage(feed, 'not-a-cursor', 2).isFirst).toBe(true)
  })

  it('carries on from the same place after the story the cursor came from is gone', () => {
    const { older } = feedPage(feed, undefined, 2)
    const withoutMinutes = feed.filter((f) => f.kind !== 'published' || f.story.source.id !== 'minutes')
    expect(ids(feedPage(withoutMinutes, older, 2).page)).toEqual(['blog', 'paper'])
  })
})

describe('what is waiting for review', () => {
  const proposals = [
    proposal('from-reader', 'paper', { submitted_by: 'a-reader', created_at: at('2026-11-17') }),
    proposal('from-model', 'record', { origin: 'model', submitted_by: NEWS_READER_ID, created_at: at('2026-11-18') }),
    proposal('lead', 'minutes', { origin: 'news_search', submitted_by: NEWS_READER_ID, created_at: at('2026-11-18') }),
    proposal('done', 'paper', { status: 'reviewed', submitted_by: 'a-reader', created_at: at('2026-11-01') }),
  ]
  const sent = (id: string, proposalId: string, deciderId: string, questionId: string, reading: Direction, over: { act_id?: string; sort?: number; verdict?: Claim['verdict'] } = {}) => {
    const row = item(id, proposalId, deciderId, questionId, { act_id: over.act_id ?? `act-of-${id}`, sort: over.sort ?? 0 })
    return { item: row, rows: incoming(row, proposals.find((x) => x.id === proposalId)!, { reading, weight: 'clear', occurred_on: '2026-01-01', verdict: over.verdict }) }
  }
  const brought = [
    sent('claim', 'from-reader', 'ann', 'policy', 'aligned'),
    sent('turned-down', 'from-reader', 'bob', 'policy', 'against', { verdict: 'turned_down' }),
    sent('on-bill', 'from-model', 'bob', 'bill', 'aligned', { act_id: 'one-act', sort: 0 }),
    sent('on-policy', 'from-model', 'bob', 'policy', 'aligned', { act_id: 'one-act', sort: 1 }),
    sent('second-act', 'from-model', 'ann', 'other', 'mixed', { act_id: 'two' }),
    sent('published', 'done', 'ann', 'policy', 'aligned', { verdict: 'published' }),
  ]
  const items = [...brought.map((b) => b.item), item('bare-lead', 'lead', 'cy', 'elsewhere', { act_id: null, excerpt: 'Cy was named.' }), item('unknown-person', 'from-reader', 'nobody', 'policy')]
  const withWaiting = (base: TrackerData) => {
    const rows = onFile(...brought.map((b) => b.rows))
    return track({ ...base, acts: [...base.acts, ...rows.acts], reports: [...base.reports, ...rows.reports], reviews: [...base.reviews, ...rows.reviews], decisions: [...base.decisions, ...rows.decisions], people: [reviewer(EDITORS_ID), reviewer(NEWS_READER_ID, 'agent')] })
  }
  const waitingTracker = withWaiting(trackerData)
  const waiting = buildWaiting(waitingTracker, proposals, items)
  const claimed = (stories: typeof waiting) => stories.map((s) => [s.proposal.id, s.items.map((i) => i.claims.map((c) => c.item.id))])

  it('is one story per proposal with pending items that claim a reading, newest first', () => {
    expect(claimed(waiting)).toEqual([
      ['from-model', [['on-bill', 'on-policy'], ['second-act']]],
      ['from-reader', [['claim']]],
    ])
  })

  it('never shows a rejected item, a bare search lead or anything already reviewed', () => {
    const shown = waiting.flatMap((s) => s.items.flatMap((i) => i.claims.map((c) => c.item.id)))
    for (const id of ['turned-down', 'bare-lead', 'published', 'unknown-person']) expect(shown).not.toContain(id)
  })

  it('takes the same filters as the record', () => {
    expect(claimed(buildWaiting(waitingTracker, proposals, items, { questionId: 'bill' }))).toEqual([['from-model', [['on-bill']]]])
    expect(claimed(buildWaiting(waitingTracker, proposals, items, { bodyId: 'council' }))).toEqual([])
  })

  it('sits in the feed beside what editors published, by when it was put forward, and the acts it claims are not stories until editors review them', () => {
    const merged = mergeFeed(buildStories(waitingTracker), waiting)
    expect(merged.map((f) => (f.kind === 'published' ? f.story.source.id : `waiting:${f.story.proposal.id}`))).toEqual([
      'waiting:from-model',
      'waiting:from-reader',
      'wire',
      'minutes',
      'blog',
      'paper',
      'record',
      'paper',
    ])
    expect(buildStories(waitingTracker).flatMap((st) => st.items.map((i) => i.act.id))).not.toContain('one-act')
  })

  it('says where each person stood on the question before the claim', () => {
    const bob = waiting[0].items[0]
    expect(bob.claims.map((c) => [c.question.id, c.before])).toEqual([
      ['bill', 'unknown'],
      ['policy', 'against'],
    ])
    const again = sent('again', 'from-reader', 'ann', 'bill', 'aligned')
    const signed = buildWaiting(track({ ...trackerData, acts: [...trackerData.acts, ...again.rows.acts], reports: [...trackerData.reports, ...again.rows.reports], reviews: [...trackerData.reviews, ...again.rows.reviews] }), proposals, [again.item])
    expect(signed[0].items[0].claims[0].before).toBe('aligned')
  })

  it('names the position editors set when a claim sits across from it, and not otherwise', () => {
    const set = setPosition('policy', 'ann', 'lean_against')
    const lines = [
      sent('across', 'from-reader', 'ann', 'policy', 'lean_aligned', { sort: 0 }),
      sent('same-side', 'from-reader', 'ann', 'policy', 'against', { act_id: 'second', sort: 1 }),
      sent('against-mixed', 'from-reader', 'ann', 'other', 'against', { act_id: 'third', sort: 2 }),
      sent('nothing-set', 'from-reader', 'bob', 'policy', 'aligned', { act_id: 'fourth', sort: 3 }),
    ]
    const withSet = track({
      deciders: [decider('ann'), decider('bob')],
      questions: [policy, other],
      setPositions: [set, setPosition('other', 'ann', 'mixed')],
      ...onFile(...lines.map((l) => l.rows)),
    })
    const claims = lines.map((l) => l.item)
    const [story] = buildWaiting(withSet, proposals, claims)
    expect(story.items.flatMap((i) => i.claims.map((c) => [c.item.id, c.before, c.across]))).toEqual([
      ['across', 'lean_against', set],
      ['same-side', 'lean_against', undefined],
      ['against-mixed', 'mixed', undefined],
      ['nothing-set', 'unknown', undefined],
    ])
  })

  it('keeps who put it forward and its source', () => {
    expect(waiting.map((s) => [s.proposal.origin, s.source?.id])).toEqual([
      ['model', 'record'],
      ['reader', 'paper'],
    ])
  })
})
