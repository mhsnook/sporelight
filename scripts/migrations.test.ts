import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { beforeAll, describe, expect, it } from 'vitest'
import { EDITORS_ID, NEWS_READER_ID } from '../shared/schema.ts'

const root = new URL('../', import.meta.url)
const migrations = readdirSync(new URL('migrations/', root)).sort()
const migration = (name: string) => readFileSync(new URL(`migrations/${name}`, root), 'utf8')

// D1 enforces foreign keys, so the stand-in does too.
function database(upTo?: string) {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  for (const name of migrations) {
    if (upTo && name >= upTo) break
    apply(db, name)
  }
  return db
}
// D1 applies each migration file in one transaction, so a deferred foreign key is checked at its end.
const apply = (db: DatabaseSync, name: string) => db.exec(`BEGIN; ${migration(name)}; COMMIT;`)
const all = (db: DatabaseSync, query: string) => db.prepare(query).all() as Record<string, any>[]
const count = (db: DatabaseSync, table: string) => all(db, `SELECT COUNT(*) AS n FROM ${table}`)[0].n as number

describe('0004_evidence_model', () => {
  const db = database('0004')
  db.exec(`
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann'), ('bob', 'bob', 'Bob', 'Bob');
    INSERT INTO questions (id, slug, body_id, parent_id, kind, title, short_title) VALUES
      ('policy', 'policy', 'b', NULL, 'position', 'Policy?', 'Policy'),
      ('bill', 'bill', 'b', 'policy', 'formal_act', 'Signed the bill?', 'Bill');
    INSERT INTO stances (id, question_id, decider_id, position, summary, updated_at) VALUES
      ('bill:ann', 'bill', 'ann', 'support', 'Cosponsor.', '2026-01-01'),
      ('policy:ann', 'policy', 'ann', 'support', 'Cosponsor.', '2026-01-01');
    INSERT INTO evidence (id, question_id, decider_id, kind, signals, quote, source_url, source_title, occurred_on, submission_id, created_at) VALUES
      ('e-ann-signed', 'bill', 'ann', 'formal_act', 'support', 'Cosponsored the bill.', 'https://record.example/bill', 'Official record', '2026-01-01', NULL, '2026-01-01T00:00:00Z'),
      ('e-bob-signed', 'bill', 'bob', 'formal_act', 'support', 'Cosponsored the bill.', 'https://record.example/bill', 'Official record', '2026-01-02', NULL, '2026-01-02T00:00:00Z'),
      ('e-bob-wavers', 'bill', 'bob', 'interview', 'mixed', 'I may take my name off it.', 'https://news.example/roundup', 'Roundup, as published', '2026-02-01', 's-approved', '2026-02-02T00:00:00Z'),
      ('e-ann-said', 'policy', 'ann', 'statement', 'support', 'I am for it.', 'https://news.example/roundup', 'Roundup, as published', '2026-02-01', NULL, '2026-02-03T00:00:00Z');
    INSERT INTO submissions (id, question_id, decider_id, origin, kind, signals, quote, source_url, source_title, occurred_on, submitter_note, status, review_note, created_at, reviewed_at) VALUES
      ('s-approved', 'bill', 'bob', 'public', 'interview', 'mixed', 'I might take my name off.', 'https://news.example/roundup', 'roundup, as typed', '2026-02-01', 'Minute 12.', 'approved', 'Checked.', '2026-02-01T10:00:00Z', '2026-02-02T00:00:00Z'),
      ('s-rejected', 'policy', 'bob', 'public', 'statement', 'oppose', 'Made up words.', 'https://blog.example/rumour', NULL, NULL, NULL, 'rejected', 'Unsourced.', '2026-02-04T00:00:00Z', '2026-02-05T00:00:00Z'),
      ('s-pending', 'policy', 'ann', 'public', 'statement', 'support', 'Pending words.', 'https://blog.example/rumour', 'Rumour blog', NULL, NULL, 'pending', NULL, '2026-02-06T00:00:00Z', NULL),
      ('s-lead', 'policy', 'bob', 'news_search', 'statement', NULL, 'A search excerpt.', 'https://wire.example/story', 'Wire story', NULL, 'Search excerpt, not a verified quote.', 'pending', NULL, '2026-02-07T00:00:00Z', NULL);
  `)
  db.exec(migration('0004_evidence_model.sql'))

  it('makes one source per distinct URL', () => {
    expect(all(db, `SELECT url, title, kind FROM sources ORDER BY url`)).toEqual([
      { url: 'https://blog.example/rumour', title: 'Rumour blog', kind: null },
      // An editor's published title wins over the one the submitter typed.
      { url: 'https://news.example/roundup', title: 'Roundup, as published', kind: null },
      { url: 'https://record.example/bill', title: 'Official record', kind: 'official_record' },
      { url: 'https://wire.example/story', title: 'Wire story', kind: null },
    ])
  })

  it('turns each evidence row into an act, a report and a reading with the same id', () => {
    expect(all(db, `SELECT a.id, a.decider_id, a.kind, a.occurred_on, a.body, s.url, p.url AS primary_url, r.question_id, r.position
      FROM acts a JOIN reports rep ON rep.id = a.id AND rep.act_id = a.id JOIN sources s ON s.id = rep.source_id
      JOIN readings r ON r.id = a.id AND r.act_id = a.id LEFT JOIN sources p ON p.id = a.primary_source_id ORDER BY a.id`)).toEqual([
      { id: 'e-ann-said', decider_id: 'ann', kind: 'statement', occurred_on: '2026-02-01', body: 'I am for it.', url: 'https://news.example/roundup', primary_url: null, question_id: 'policy', position: 'support' },
      { id: 'e-ann-signed', decider_id: 'ann', kind: 'formal_act', occurred_on: '2026-01-01', body: 'Cosponsored the bill.', url: 'https://record.example/bill', primary_url: 'https://record.example/bill', question_id: 'bill', position: 'support' },
      { id: 'e-bob-signed', decider_id: 'bob', kind: 'formal_act', occurred_on: '2026-01-02', body: 'Cosponsored the bill.', url: 'https://record.example/bill', primary_url: 'https://record.example/bill', question_id: 'bill', position: 'support' },
      { id: 'e-bob-wavers', decider_id: 'bob', kind: 'interview', occurred_on: '2026-02-01', body: 'I may take my name off it.', url: 'https://news.example/roundup', primary_url: null, question_id: 'bill', position: 'mixed' },
    ])
    expect(count(db, 'acts')).toBe(4)
    expect(count(db, 'reports')).toBe(4)
  })

  it('marks measures and copies only their supporting readings to the parent', () => {
    expect(all(db, `SELECT id, implies_parent_support, status FROM questions ORDER BY id`)).toEqual([
      { id: 'bill', implies_parent_support: 1, status: 'open' },
      { id: 'policy', implies_parent_support: 0, status: 'open' },
    ])
    expect(all(db, `SELECT act_id, question_id, position, via_question_id FROM readings WHERE via_question_id IS NOT NULL ORDER BY act_id`)).toEqual([
      { act_id: 'e-ann-signed', question_id: 'policy', position: 'support', via_question_id: 'bill' },
      { act_id: 'e-bob-signed', question_id: 'policy', position: 'support', via_question_id: 'bill' },
    ])
  })

  it('turns each submission into a proposal with one item', () => {
    expect(all(db, `SELECT p.id, p.origin, p.status, p.reviewed_at, s.url, i.id AS item_id, i.decider_id, i.question_id, i.kind, i.quote, i.reading, i.status AS item_status
      FROM proposals p JOIN sources s ON s.id = p.source_id JOIN proposal_items i ON i.proposal_id = p.id ORDER BY p.id`)).toEqual([
      { id: 's-approved', origin: 'reader', status: 'reviewed', reviewed_at: '2026-02-02T00:00:00Z', url: 'https://news.example/roundup', item_id: 's-approved', decider_id: 'bob', question_id: 'bill', kind: 'interview', quote: 'I might take my name off.', reading: 'mixed', item_status: 'accepted' },
      { id: 's-lead', origin: 'news_search', status: 'pending', reviewed_at: null, url: 'https://wire.example/story', item_id: 's-lead', decider_id: 'bob', question_id: 'policy', kind: 'statement', quote: 'A search excerpt.', reading: null, item_status: 'pending' },
      { id: 's-pending', origin: 'reader', status: 'pending', reviewed_at: null, url: 'https://blog.example/rumour', item_id: 's-pending', decider_id: 'ann', question_id: 'policy', kind: 'statement', quote: 'Pending words.', reading: 'support', item_status: 'pending' },
      { id: 's-rejected', origin: 'reader', status: 'reviewed', reviewed_at: '2026-02-05T00:00:00Z', url: 'https://blog.example/rumour', item_id: 's-rejected', decider_id: 'bob', question_id: 'policy', kind: 'statement', quote: 'Made up words.', reading: 'oppose', item_status: 'rejected' },
    ])
  })

  it('points an approved item at the act made from its evidence, and gives the others an id no act has', () => {
    const items = all(db, `SELECT i.id, i.act_id, (SELECT 1 FROM acts a WHERE a.id = i.act_id) AS on_file FROM proposal_items i ORDER BY i.id`)
    expect(items[0]).toEqual({ id: 's-approved', act_id: 'e-bob-wavers', on_file: 1 })
    expect(items.slice(1).map((i) => i.on_file)).toEqual([null, null, null])
    expect(new Set(items.map((i) => i.act_id)).size).toBe(4)
  })

  it('moves what was written for editors into notes', () => {
    expect(all(db, `SELECT proposal_id, kind, body FROM proposal_notes ORDER BY proposal_id, kind`)).toEqual([
      { proposal_id: 's-approved', kind: 'review', body: 'Checked.' },
      { proposal_id: 's-approved', kind: 'submitter', body: 'Minute 12.' },
      { proposal_id: 's-lead', kind: 'submitter', body: 'Search excerpt, not a verified quote.' },
      { proposal_id: 's-rejected', kind: 'review', body: 'Unsourced.' },
    ])
  })

  it('leaves stances alone, drops the old tables and breaks no reference', () => {
    expect(all(db, `SELECT id, position, summary FROM stances ORDER BY id`)).toEqual([
      { id: 'bill:ann', position: 'support', summary: 'Cosponsor.' },
      { id: 'policy:ann', position: 'support', summary: 'Cosponsor.' },
    ])
    expect(all(db, `SELECT name FROM sqlite_master WHERE name IN ('evidence', 'submissions')`)).toEqual([])
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })
})

describe('0006_shared_questions_and_roles_at_large', () => {
  const db = database('0006')
  db.exec(`
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann');
    INSERT INTO questions (id, slug, body_id, kind, title, short_title) VALUES ('ask', 'ask', 'b', 'position', 'Ask?', 'Ask');
    INSERT INTO offices (id, body_id, chamber, label, sort) VALUES ('chair', 'b', 'Upper', 'Chair', 3);
    INSERT INTO office_holders (id, office_id, decider_id, starts_on, ends_on) VALUES ('chair:ann', 'chair', 'ann', NULL, '2027-01-03');
    INSERT INTO question_offices (id, question_id, office_id) VALUES ('ask:chair', 'ask', 'chair');
  `)
  db.exec(migration('0006_shared_questions_and_roles_at_large.sql'))

  it('rebuilds offices without losing rows or the rows that point at them', () => {
    expect(all(db, `SELECT o.id, o.body_id, o.chamber, o.label, o.sort, h.decider_id, h.ends_on, h.source_id, l.question_id
      FROM offices o JOIN office_holders h ON h.office_id = o.id JOIN question_offices l ON l.office_id = o.id`)).toEqual([
      { id: 'chair', body_id: 'b', chamber: 'Upper', label: 'Chair', sort: 3, decider_id: 'ann', ends_on: '2027-01-03', source_id: null, question_id: 'ask' },
    ])
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
    expect(all(db, `SELECT name FROM sqlite_master WHERE name LIKE 'offices_new' OR name LIKE '%_aside'`)).toEqual([])
  })

  it('allows a role with no body, and still refuses a holder of an office that does not exist', () => {
    db.exec(`INSERT INTO offices (id, body_id, label) VALUES ('at-large', NULL, 'Fundraiser')`)
    expect(() => db.exec(`INSERT INTO office_holders (id, office_id, decider_id) VALUES ('x', 'nope', 'ann')`)).toThrow(/FOREIGN KEY/)
  })
})

describe('0007_act_nature', () => {
  const db = database('0007')
  db.exec(`
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann');
    INSERT INTO questions (id, slug, body_id, parent_id, kind, title, short_title, implies_parent_support) VALUES
      ('policy', 'policy', 'b', NULL, 'position', 'Policy?', 'Policy', 0),
      ('bill', 'bill', 'b', 'policy', 'formal_act', 'Bill?', 'Bill', 1);
    INSERT INTO sources (id, url, created_at) VALUES ('post', 'https://x.example/1', 't'), ('radio', 'https://x.example/2', 't'), ('paper', 'https://x.example/3', 't');
    INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES
      ('cosponsored', 'ann', 'formal_act', '2026-01-01', 'b', 't'), ('voted', 'ann', 'vote', '2026-01-02', 'b', 't'),
      ('posted', 'ann', 'social', '2026-01-03', 'b', 't'), ('interviewed', 'ann', 'interview', '2026-01-04', 'b', 't'),
      ('said', 'ann', 'statement', '2026-01-05', 'b', 't'), ('platform', 'ann', 'platform', '2026-01-06', 'b', 't');
    INSERT INTO reports (id, source_id, act_id, created_at) VALUES ('r1', 'post', 'posted', 't'), ('r2', 'radio', 'interviewed', 't'), ('r3', 'paper', 'said', 't');
    INSERT INTO readings (id, act_id, question_id, position, created_at) VALUES ('rd', 'cosponsored', 'bill', 'support', 't');
    INSERT INTO proposals (id, source_id, origin, created_at) VALUES ('p', 'paper', 'reader', 't');
    INSERT INTO proposal_items (id, proposal_id, decider_id, question_id, act_id, kind, quote) VALUES ('i1', 'p', 'ann', 'bill', 'a', 'formal_act', 'q'), ('i2', 'p', 'ann', 'policy', 'b', 'interview', 'q');
  `)
  db.exec(migration('0007_act_nature.sql'))

  it('turns each kind into how much the act binds', () => {
    expect(Object.fromEntries(all(db, `SELECT id, kind FROM acts`).map((a) => [a.id, a.kind]))).toEqual({
      cosponsored: 'commits',
      voted: 'does',
      posted: 'says',
      interviewed: 'says',
      said: 'says',
      platform: 'says',
    })
    expect(all(db, `SELECT id, kind, bearing FROM proposal_items ORDER BY id`)).toEqual([
      { id: 'i1', kind: 'commits', bearing: 'direct' },
      { id: 'i2', kind: 'says', bearing: 'direct' },
    ])
  })

  it('keeps where it was said on the source', () => {
    expect(all(db, `SELECT id, kind FROM sources ORDER BY id`)).toEqual([
      { id: 'paper', kind: null },
      { id: 'post', kind: 'social_post' },
      { id: 'radio', kind: 'transcript' },
    ])
  })

  it('carries the yes/no flag over as support, and reads every existing reading as direct', () => {
    expect(all(db, `SELECT id, implies_on_parent FROM questions ORDER BY id`)).toEqual([
      { id: 'bill', implies_on_parent: 'support' },
      { id: 'policy', implies_on_parent: null },
    ])
    expect(all(db, `SELECT bearing FROM readings`)).toEqual([{ bearing: 'direct' }])
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  it('refuses the old kinds', () => {
    expect(() => db.exec(`INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('x', 'ann', 'vote', '2026-01-01', 'b', 't')`)).toThrow(/CHECK/)
  })
})

describe('0009_one_kind_of_claim', () => {
  const db = database('0009')
  db.exec(`
    INSERT INTO bodies (id, slug, name, next_term_on) VALUES ('council', 'council', 'Council', NULL), ('house', 'house', 'House', '2027-01-03');
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('inc', 'inc', 'Inc', 'Inc'), ('cha', 'cha', 'Cha', 'Cha'), ('pri', 'pri', 'Pri', 'Pri');
    INSERT INTO seats (id, body_id, label, next_election_on) VALUES ('ward', 'council', 'Ward', '2027-05-04'), ('district', 'house', 'District', NULL);
    INSERT INTO roles (id, seat_id, decider_id, kind, contest, affiliation) VALUES
      ('r1', 'ward', 'inc', 'incumbent', NULL, 'A'), ('r2', 'ward', 'cha', 'challenger', 'general', 'B'), ('r3', 'district', 'pri', 'challenger', 'primary', 'A');
  `)
  db.exec(migration('0009_one_kind_of_claim.sql'))

  it('turns a challenger into a possible holder from the next election or term, and leaves a holder alone', () => {
    expect(all(db, `SELECT id, contest, starts_on, ends_on, certainty, affiliation FROM roles ORDER BY id`)).toEqual([
      { id: 'r1', contest: null, starts_on: null, ends_on: null, certainty: 'certain', affiliation: 'A' },
      { id: 'r2', contest: 'general', starts_on: '2027-05-04', ends_on: null, certainty: 'possible', affiliation: 'B' },
      { id: 'r3', contest: 'primary', starts_on: '2027-01-03', ends_on: null, certainty: 'possible', affiliation: 'A' },
    ])
    expect(all(db, `SELECT name FROM pragma_table_info('roles') WHERE name IN ('kind', 'depends_on')`)).toEqual([])
  })

  it('accepts the stages after election day as contests', () => {
    db.exec(`INSERT INTO roles (id, seat_id, decider_id, contest, certainty) VALUES ('r4', 'ward', 'pri', 'recount', 'likely')`)
    expect(() => db.exec(`INSERT INTO roles (id, seat_id, decider_id, contest) VALUES ('r5', 'ward', 'pri', 'coin toss')`)).toThrow(/CHECK/)
  })
})

describe('0012_review_model', () => {
  const db = database('0012')
  db.exec(`
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann');
    INSERT INTO questions (id, slug, body_id, parent_id, kind, title, short_title, implies_on_parent) VALUES
      ('policy', 'policy', 'b', NULL, 'position', 'Policy?', 'Policy', NULL),
      ('bill', 'bill', 'b', 'policy', 'formal_act', 'Bill?', 'Bill', 'support'),
      ('letter', 'letter', 'b', 'policy', 'formal_act', 'Letter?', 'Letter', 'lean_oppose');
    INSERT INTO sources (id, url, created_at) VALUES ('paper', 'https://x.example/1', 't');
    INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES
      ('said', 'ann', 'says', '2026-01-01', 'b', 't'), ('signed', 'ann', 'commits', '2026-01-02', 'b', 't'), ('voted', 'ann', 'does', '2026-01-03', 'b', 't'),
      ('aside', 'ann', 'says', '2026-01-04', 'b', 't'), ('other-vote', 'ann', 'does', '2026-01-05', 'b', 't'),
      ('hedged', 'ann', 'says', '2026-01-06', 'b', 't'), ('hinted', 'ann', 'says', '2026-01-07', 'b', 't'), ('voted-to-delay', 'ann', 'does', '2026-01-08', 'b', 't');
    INSERT INTO reports (id, source_id, act_id, excerpt, created_at) VALUES ('rep', 'paper', 'said', 'As printed.', 't');
    INSERT INTO readings (id, act_id, question_id, position, bearing, via_question_id, created_at) VALUES
      ('r-said', 'said', 'policy', 'support', 'direct', NULL, 't'),
      ('r-signed', 'signed', 'bill', 'support', 'direct', NULL, 't'),
      ('r-signed-parent', 'signed', 'policy', 'support', 'direct', 'bill', 't'),
      ('r-voted', 'voted', 'policy', 'oppose', 'direct', NULL, 't'),
      ('r-aside', 'aside', 'policy', 'mixed', 'indirect', NULL, 't'),
      ('r-other-vote', 'other-vote', 'policy', 'support', 'indirect', NULL, 't'),
      ('r-hedged', 'hedged', 'policy', 'lean_oppose', 'direct', NULL, 't'),
      ('r-hinted', 'hinted', 'policy', 'lean_oppose', 'indirect', NULL, 't'),
      ('r-voted-to-delay', 'voted-to-delay', 'policy', 'lean_oppose', 'direct', NULL, 't');
    INSERT INTO stances (id, question_id, decider_id, position, summary, updated_at) VALUES ('policy:ann', 'policy', 'ann', 'lean_support', 'Judged by an editor.', 't');
    INSERT INTO proposals (id, source_id, origin, status, created_at) VALUES ('p', 'paper', 'model', 'reviewed', 't'), ('lead', 'paper', 'news_search', 'pending', 't');
    INSERT INTO proposal_items (id, proposal_id, decider_id, question_id, act_id, kind, quote, reading, bearing, position, summary) VALUES
      ('i-says', 'p', 'ann', 'policy', 'a1', 'says', 'q', 'support', 'direct', 'support', 'For it.'),
      ('i-commits', 'p', 'ann', 'bill', 'a2', 'commits', 'q', 'support', 'direct', NULL, NULL),
      ('i-does', 'p', 'ann', 'policy', 'a3', 'does', 'q', 'oppose', 'direct', NULL, NULL),
      ('i-indirect', 'p', 'ann', 'policy', 'a4', 'does', 'q', 'support', 'indirect', NULL, NULL),
      ('i-lean', 'p', 'ann', 'policy', 'a5', 'says', 'q', 'lean_oppose', 'direct', 'lean_oppose', NULL),
      ('i-lean-does', 'p', 'ann', 'policy', 'a6', 'does', 'q', 'lean_oppose', 'direct', NULL, NULL),
      ('i-lead', 'lead', 'ann', 'policy', 'a7', 'says', 'A search excerpt.', NULL, 'direct', NULL, NULL);
  `)
  db.exec(migration('0012_review_model.sql'))
  const columns = (table: string) => all(db, `SELECT name FROM pragma_table_info('${table}')`).map((c) => c.name)

  it('gives each reading a weight in place of its bearing: indirect is passing, a commitment or use of office concrete, words clear', () => {
    expect(Object.fromEntries(all(db, `SELECT id, weight FROM readings WHERE id IN ('r-said', 'r-signed', 'r-signed-parent', 'r-voted', 'r-aside', 'r-other-vote')`).map((r) => [r.id, r.weight]))).toEqual({
      'r-said': 'clear',
      'r-signed': 'concrete',
      'r-signed-parent': 'concrete',
      'r-voted': 'concrete',
      'r-aside': 'passing',
      'r-other-vote': 'passing',
    })
    expect(columns('readings')).not.toContain('bearing')
  })

  it('turns a reading that leaned against into a passing reading against, and leaves a concrete one concrete', () => {
    expect(all(db, `SELECT id, position, weight FROM readings WHERE id IN ('r-hedged', 'r-hinted', 'r-voted-to-delay') ORDER BY id`)).toEqual([
      { id: 'r-hedged', position: 'oppose', weight: 'passing' },
      { id: 'r-hinted', position: 'oppose', weight: 'passing' },
      { id: 'r-voted-to-delay', position: 'oppose', weight: 'concrete' },
    ])
    expect(all(db, `SELECT position, via_question_id FROM readings WHERE id IN ('r-said', 'r-signed-parent', 'r-aside') ORDER BY id`)).toEqual([
      { position: 'mixed', via_question_id: null },
      { position: 'support', via_question_id: null },
      { position: 'support', via_question_id: 'bill' },
    ])
  })

  it('gives every proposal item that claims a reading a weight by the same rule, and a lead none', () => {
    expect(all(db, `SELECT id, reading, weight FROM proposal_items ORDER BY id`)).toEqual([
      { id: 'i-commits', reading: 'support', weight: 'concrete' },
      { id: 'i-does', reading: 'oppose', weight: 'concrete' },
      { id: 'i-indirect', reading: 'support', weight: 'passing' },
      { id: 'i-lead', reading: null, weight: null },
      { id: 'i-lean', reading: 'oppose', weight: 'passing' },
      { id: 'i-lean-does', reading: 'oppose', weight: 'concrete' },
      { id: 'i-says', reading: 'support', weight: 'clear' },
    ])
  })

  it('drops what a proposal item no longer carries and adds the passage, empty', () => {
    const names = columns('proposal_items')
    for (const gone of ['bearing', 'position', 'summary']) expect(names).not.toContain(gone)
    expect(all(db, `SELECT DISTINCT passage FROM proposal_items`)).toEqual([{ passage: null }])
  })

  it('leaves no question implying a lean against on its parent, which a reading can no longer be', () => {
    expect(all(db, `SELECT id, implies_on_parent FROM questions ORDER BY id`)).toEqual([
      { id: 'bill', implies_on_parent: 'support' },
      { id: 'letter', implies_on_parent: 'oppose' },
      { id: 'policy', implies_on_parent: null },
    ])
  })

  it('drops stances and carries none over as a position set by hand', () => {
    expect(all(db, `SELECT name FROM sqlite_master WHERE name = 'stances'`)).toEqual([])
    expect(count(db, 'set_positions')).toBe(0)
  })

  it('adds the new columns empty, keeps every row and breaks no reference', () => {
    expect(all(db, `SELECT excerpt, passage FROM reports`)).toEqual([{ excerpt: 'As printed.', passage: null }])
    expect(all(db, `SELECT id, unread FROM proposals ORDER BY id`)).toEqual([
      { id: 'lead', unread: null },
      { id: 'p', unread: null },
    ])
    expect(all(db, `SELECT DISTINCT decides_on FROM questions`)).toEqual([{ decides_on: null }])
    expect([count(db, 'readings'), count(db, 'proposal_items')]).toEqual([9, 7])
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  it('refuses a weight outside the three, and a second set position for one person on one question', () => {
    expect(() => db.exec(`INSERT INTO readings (id, act_id, question_id, position, weight, created_at) VALUES ('x', 'said', 'bill', 'support', 'heavy', 't')`)).toThrow(/CHECK/)
    expect(() => db.exec(`INSERT INTO proposal_items (id, proposal_id, decider_id, question_id, act_id, quote, weight) VALUES ('x', 'p', 'ann', 'policy', 'a', 'q', 'direct')`)).toThrow(/CHECK/)
    db.exec(`INSERT INTO set_positions (id, question_id, decider_id, position, reason, set_at) VALUES ('policy:ann', 'policy', 'ann', 'lean_oppose', 'Said so.', 't')`)
    expect(() => db.exec(`INSERT INTO set_positions (id, question_id, decider_id, position, reason, set_at) VALUES ('again', 'policy', 'ann', 'support', 'Said so.', 't')`)).toThrow(/UNIQUE/)
  })

  it('links two questions once, as a smaller step or as related', () => {
    db.exec(`INSERT INTO question_relations (id, question_id, related_id, kind) VALUES ('policy>bill', 'policy', 'bill', 'smaller_step')`)
    expect(() => db.exec(`INSERT INTO question_relations (id, question_id, related_id, kind) VALUES ('again', 'policy', 'bill', 'related')`)).toThrow(/UNIQUE/)
    expect(() => db.exec(`INSERT INTO question_relations (id, question_id, related_id, kind) VALUES ('x', 'bill', 'policy', 'bigger_step')`)).toThrow(/CHECK/)
    expect(() => db.exec(`INSERT INTO question_relations (id, question_id, related_id, kind) VALUES ('y', 'policy', 'gone', 'related')`)).toThrow(/FOREIGN KEY/)
  })
})

describe('the seed', () => {
  let seed = ''
  beforeAll(() => {
    execFileSync(process.execPath, [new URL('scripts/build-seed.ts', root).pathname], { stdio: 'ignore' })
    seed = readFileSync(new URL('seed/out/seed.sql', root), 'utf8')
  })

  it('loads into the migrated schema, and loads again without duplicating anything', () => {
    const db = database()
    db.exec(seed)
    const tables = ['sources', 'acts', 'reports', 'reviews', 'decisions', 'set_positions', 'question_relations', 'questions', 'question_deciders', 'offices', 'office_holders', 'question_offices', 'question_bodies', 'bodies', 'seats', 'roles']
    const first = tables.map((t) => count(db, t))
    expect(count(db, 'acts')).toBeGreaterThan(0)
    expect(count(db, 'reports')).toBe(count(db, 'acts'))
    db.exec(seed)
    expect(tables.map((t) => count(db, t))).toEqual(first)
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  it('holds no demo body', () => {
    const db = database()
    db.exec(seed)
    expect(all(db, `SELECT id FROM bodies WHERE is_demo = 1`)).toEqual([])
    expect(all(db, `SELECT url FROM sources WHERE url LIKE '%example.com%'`)).toEqual([])
  })

  it('accounts for each member of Halifax Regional Council once in its ferry fare vote', () => {
    const db = database()
    db.exec(seed)
    const votes = all(db, `SELECT r.alignment, COUNT(*) AS n FROM decisions r JOIN acts a ON a.id = r.act_id
      WHERE r.question_id = 'halifax-ferry-fares' AND a.kind = 'does' GROUP BY r.alignment ORDER BY r.alignment`)
    expect(votes).toEqual([{ alignment: 'against', n: 11 }, { alignment: 'aligned', n: 3 }])
    expect(all(db, `SELECT COUNT(*) AS n FROM seats WHERE body_id = 'halifax-regional-council'`)[0].n).toBe(17)
    expect(all(db, `SELECT COUNT(DISTINCT a.decider_id) AS n FROM acts a JOIN decisions r ON r.act_id = a.id WHERE r.question_id = 'halifax-ferry-fares' AND a.kind = 'does'`)[0].n).toBe(14)
    expect(all(db, `SELECT COUNT(*) AS n FROM acts a JOIN decisions r ON r.act_id = a.id WHERE r.question_id = 'halifax-ferry-fares' AND a.primary_source_id IS NOT NULL`)[0].n).toBe(0)
  })

  describe('seed/remove-demo.sql', () => {
    const removeDemo = readFileSync(new URL('seed/remove-demo.sql', root), 'utf8')
    const tables = ['blocs', 'bloc_members', 'bloc_questions', 'group_speakers', 'party_colors', 'bodies', 'seats', 'roles', 'deciders', 'questions', 'set_positions', 'question_relations', 'question_deciders', 'question_bodies', 'question_offices', 'offices', 'office_holders', 'sources', 'acts', 'reports', 'reviews', 'decisions', 'proposals', 'proposal_items', 'proposal_notes', 'proposal_contexts', 'proposal_mentions', 'comments', 'article_reads', 'archive_attempts']
    const counts = (db: DatabaseSync) => Object.fromEntries(tables.map((t) => [t, count(db, t)]))

    it('takes out a demo council and what readers added to it, and leaves every other row', () => {
      const db = database()
      db.exec(seed)
      // A real source a demo act also cites, and a real person's thread, both of which stay.
      db.exec(`
        INSERT INTO auth_users (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ('u', '', 'u@reader.test', 1, '2026-11-01', '2026-11-01');
        INSERT INTO people (id, created_at) VALUES ('u', '2026-11-01');
        INSERT INTO comments (id, thread_id, person_id, body, created_at) VALUES ('c-real', 'm4a:' || (SELECT id FROM deciders WHERE id NOT LIKE 'demo-%' LIMIT 1), 'u', 'B', '2026-11-01');
      `)
      const before = counts(db)
      const sharedSource = all(db, `SELECT id FROM sources LIMIT 1`)[0].id
      db.exec(readFileSync(new URL('seed/out/e2e-fixture.sql', root), 'utf8'))
      db.exec(`
        INSERT INTO sources (id, url, created_at) VALUES ('src-reader', 'https://example.com/harbor-ledger/sato', '2026-11-01');
        INSERT INTO proposals (id, source_id, origin, created_at) VALUES ('p-demo', 'src-reader', 'reader', '2026-11-01');
        INSERT INTO proposal_items (id, proposal_id, decider_id, question_id, act_id, excerpt) VALUES ('i-demo', 'p-demo', 'demo-bartholomew-sato', 'free-ferry', NULL, 'Words.');
        INSERT INTO proposal_notes (id, proposal_id, proposal_item_id, kind, body, created_at) VALUES ('n-item', 'p-demo', 'i-demo', 'submitter', 'Note.', '2026-11-01'), ('n-whole', 'p-demo', NULL, 'submitter', 'Note.', '2026-11-01');
        INSERT INTO proposal_contexts (id, proposal_id, proposal_item_id, before, after) VALUES ('x-demo', 'p-demo', 'i-demo', 'Before.', 'After.');
        INSERT INTO proposal_mentions (id, proposal_id, decider_id, words) VALUES ('m-demo', 'p-demo', 'demo-bartholomew-sato', 'Named.');
        INSERT INTO comments (id, thread_id, person_id, body, created_at) VALUES ('c-demo', 'free-ferry:demo-bartholomew-sato', 'u', 'B', '2026-11-01');
        INSERT INTO article_reads (source_id, question_id, read_at, outcome) VALUES ('src-reader', 'free-ferry', '2026-11-01', 'no_acts');
        INSERT INTO blocs (id, body_id, name) SELECT 'bloc-demo', body_id, 'Dock wards' FROM questions WHERE id = 'free-ferry';
        INSERT INTO bloc_members (id, bloc_id, decider_id) VALUES ('m-demo', 'bloc-demo', 'demo-bartholomew-sato');
        INSERT INTO bloc_questions (id, bloc_id, question_id) VALUES ('q-demo', 'bloc-demo', 'free-ferry');
        INSERT INTO group_speakers (id, bloc_id, decider_id) VALUES ('s-demo', 'bloc-demo', 'demo-bartholomew-sato');
        INSERT INTO party_colors (id, body_id, affiliation, color) SELECT 'c-demo', body_id, 'Tidewater', '#123456' FROM questions WHERE id = 'free-ferry';
        INSERT INTO archive_attempts (source_id, tried_at, outcome) VALUES ((SELECT id FROM sources WHERE url = 'https://example.com/harbor-city/1'), '2026-11-01', 'gave_up');
        INSERT INTO reports (id, source_id, act_id, created_at) VALUES ('rep-shared', '${sharedSource}', 'demo-e1', '2026-11-01');
      `)
      expect(count(db, 'bodies')).toBeGreaterThan(before.bodies)
      db.exec(removeDemo)
      expect(counts(db)).toEqual(before)
      expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
      expect(all(db, `SELECT name FROM sqlite_master WHERE name LIKE 'removed_%'`)).toEqual([])
    })

    it('changes nothing in a database with no demo body, and can run again', () => {
      const db = database()
      db.exec(seed)
      const before = counts(db)
      db.exec(removeDemo)
      db.exec(removeDemo)
      expect(counts(db)).toEqual(before)
    })
  })

  it('finds the source a database already holds for a URL instead of adding another', () => {
    const db = database()
    const url = /INSERT INTO sources \(id, url, title, kind, created_at\) VALUES \('[^']+', '([^']+)'/.exec(seed)![1]
    db.prepare(`INSERT INTO sources (id, url, created_at) VALUES ('held', ?, '2026-01-01')`).run(url)
    db.exec(seed)
    expect(all(db, `SELECT id FROM sources WHERE url = '${url}'`)).toEqual([{ id: 'held' }])
    expect(all(db, `SELECT COUNT(*) AS n FROM reports WHERE source_id = 'held'`)[0].n).toBeGreaterThan(0)
  })

  it('writes every seeded reading as a decision by the editors’ shared account, one per act, and no review', () => {
    const db = database()
    db.exec(seed)
    expect(count(db, 'decisions')).toBe(count(db, 'acts'))
    expect(all(db, `SELECT DISTINCT decided_by FROM decisions`)).toEqual([{ decided_by: EDITORS_ID }])
    expect(count(db, 'reviews')).toBe(0)
  })

  it('replays over a database whose seeded reviews the migration copied into decisions, without a second decision for any act', () => {
    const db = database('0031')
    db.exec(seed.replaceAll(/^INSERT INTO decisions .*$/gm, ''))
    db.exec(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, created_at, updated_at)
      SELECT id, '${EDITORS_ID}', id, (SELECT id FROM questions LIMIT 1), 'support', 'clear', created_at, created_at FROM acts`)
    apply(db, '0031_decisions.sql')
    apply(db, '0032_decision_alignment.sql')
    const copied = count(db, 'decisions')
    expect(copied).toBe(count(db, 'acts'))
    db.exec(seed)
    expect(count(db, 'decisions')).toBe(copied)
  })

  it('keeps the time of a decision on file when it is replayed with another date for its act, and takes the reading from the replay', () => {
    const db = database()
    db.exec(seed)
    const [{ id, decided_at }] = all(db, `SELECT id, decided_at FROM decisions WHERE alignment = 'aligned' LIMIT 1`)
    db.exec(`UPDATE decisions SET alignment = 'against' WHERE id = '${id}'`)
    db.exec(seed.replaceAll(decided_at, '2031-01-01T00:00:00.000Z'))
    expect(all(db, `SELECT alignment, decided_at FROM decisions WHERE id = '${id}'`)).toEqual([{ alignment: 'aligned', decided_at }])
  })

  it('seeds an open ask of an office in Congress, with a holder now and one from the next term', () => {
    const db = database()
    db.exec(seed)
    expect(all(db, `SELECT q.parent_id, q.status, q.against_parent, o.label, b.next_term_on FROM questions q
      JOIN question_offices l ON l.question_id = q.id JOIN offices o ON o.id = l.office_id JOIN bodies b ON b.id = o.body_id WHERE q.id = 'm4a-s1506-markup'`)).toEqual([
      { parent_id: 'm4a', status: 'open', against_parent: 0, label: 'Chair, Senate Finance Committee', next_term_on: '2027-01-03' },
    ])
    expect(all(db, `SELECT d.name, h.starts_on, h.ends_on FROM office_holders h JOIN deciders d ON d.id = h.decider_id
      WHERE h.office_id = 'us-senate-finance-chair' ORDER BY h.starts_on IS NOT NULL`)).toEqual([
      { name: 'Mike Crapo', starts_on: null, ends_on: '2027-01-03' },
      { name: 'Ron Wyden', starts_on: '2027-01-03', ends_on: null },
    ])
    expect(all(db, `SELECT COUNT(*) AS n FROM decisions WHERE question_id = 'm4a-s1506-markup'`)[0].n).toBe(0)
  })

  it('moves an ask that named a person onto its office when the asks file is replayed alone', () => {
    const db = database()
    db.exec(seed)
    db.exec(`INSERT INTO question_deciders (id, question_id, decider_id, role_label) VALUES ('m4a-s1506-markup:W000779', 'm4a-s1506-markup', 'W000779', 'Ranking Member, Senate Finance Committee')`)
    db.exec(readFileSync(new URL('seed/out/us-congress-asks.sql', root), 'utf8'))
    expect(all(db, `SELECT COUNT(*) AS n FROM question_deciders WHERE question_id = 'm4a-s1506-markup'`)[0].n).toBe(0)
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  it('keeps a person an editor added to a seeded ask when the asks file is replayed', () => {
    const db = database()
    db.exec(seed)
    db.exec(`INSERT INTO question_deciders (id, question_id, decider_id, role_label) VALUES ('3b1f0c9e-7a52-4d0e-9c41-5e2a8f6d1b77', 'm4a-s1506-markup', 'W000779', NULL)`)
    db.exec(readFileSync(new URL('seed/out/us-congress-asks.sql', root), 'utf8'))
    expect(all(db, `SELECT decider_id FROM question_deciders WHERE question_id = 'm4a-s1506-markup'`)).toEqual([{ decider_id: 'W000779' }])
  })

  it('keeps a person an editor added, and their role on a seeded seat, when the seed is replayed', () => {
    const db = database()
    db.exec(seed)
    db.exec(`INSERT INTO deciders (id, slug, name, sort_name, external_id, url) VALUES ('9d2c4e1a-5b7f-4a60-8e3d-2f1b6c0a9e44', 'rosa-delgado-challenger', 'Rosa Delgado', 'Delgado, Rosa', NULL, NULL);
      INSERT INTO roles (id, seat_id, decider_id, contest, affiliation, starts_on, ends_on, certainty) VALUES ('6a0e8f3b-1c2d-4e5f-9a7b-3c4d5e6f7a8b', 'us-congress:CA-12', '9d2c4e1a-5b7f-4a60-8e3d-2f1b6c0a9e44', 'general', 'Green', '2027-01-03', NULL, 'possible');`)
    db.exec(seed)
    expect(all(db, `SELECT r.seat_id, d.name FROM roles r JOIN deciders d ON d.id = r.decider_id WHERE r.id = '6a0e8f3b-1c2d-4e5f-9a7b-3c4d5e6f7a8b'`)).toEqual([{ seat_id: 'us-congress:CA-12', name: 'Rosa Delgado' }])
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  it('keeps the next term an editor set on Congress when the asks file is replayed alone, and fills it in where there is none', () => {
    const db = database()
    db.exec(seed)
    const asks = readFileSync(new URL('seed/out/us-congress-asks.sql', root), 'utf8')
    const term = () => all(db, `SELECT next_term_on, next_term_label FROM bodies WHERE id = 'us-congress'`)
    const seeded = term()
    db.exec(`UPDATE bodies SET next_term_on = '2027-01-04', next_term_label = 'The next Congress' WHERE id = 'us-congress'`)
    db.exec(asks)
    expect(term()).toEqual([{ next_term_on: '2027-01-04', next_term_label: 'The next Congress' }])
    db.exec(`UPDATE bodies SET next_term_on = NULL, next_term_label = NULL WHERE id = 'us-congress'`)
    db.exec(asks)
    expect(term()).toEqual(seeded)
  })

  it('keeps a body an editor added, and seats an editor added to a seeded body, when the seed is replayed', () => {
    const db = database()
    db.exec(seed)
    db.exec(`INSERT INTO bodies (id, slug, name, jurisdiction, description, is_demo, sort, next_term_on, next_term_label) VALUES ('0b6f2c1e-8d4a-4f3b-9e7c-1a2b3c4d5e6f', 'lakeview-council', 'Lakeview Council', NULL, NULL, 0, 9, '2027-11-01', NULL);
      INSERT INTO seats (id, body_id, chamber, region, label, is_voting, next_election_on) VALUES
        ('5c3d2e1f-0a9b-4c8d-8e7f-6a5b4c3d2e1f', '0b6f2c1e-8d4a-4f3b-9e7c-1a2b3c4d5e6f', NULL, NULL, 'Ward 1', 1, NULL),
        ('7e6d5c4b-3a2f-4e1d-9c0b-8a7f6e5d4c3b', 'halifax-regional-council', NULL, NULL, 'District 17', 1, NULL);`)
    db.exec(seed)
    expect(all(db, `SELECT s.label, b.name, b.next_term_on FROM seats s JOIN bodies b ON b.id = s.body_id WHERE s.id IN ('5c3d2e1f-0a9b-4c8d-8e7f-6a5b4c3d2e1f', '7e6d5c4b-3a2f-4e1d-9c0b-8a7f6e5d4c3b') ORDER BY s.label`)).toEqual([
      { label: 'District 17', name: 'Halifax Regional Council', next_term_on: null },
      { label: 'Ward 1', name: 'Lakeview Council', next_term_on: '2027-11-01' },
    ])
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  it("puts a chamber's old name back on the seed's own seats when the seed is replayed, and leaves it on seats added on the site", () => {
    const db = database()
    db.exec(seed)
    db.exec(`INSERT INTO seats (id, body_id, chamber, region, label, is_voting, next_election_on) VALUES ('2f1e0d9c-8b7a-4f6e-9d5c-4b3a2f1e0d9c', 'us-congress', 'House', 'XX', 'XX-1', 1, NULL);
      UPDATE seats SET chamber = 'House of Representatives' WHERE body_id = 'us-congress' AND chamber = 'House';`)
    db.exec(seed)
    expect(all(db, `SELECT chamber, COUNT(*) AS n FROM seats WHERE body_id = 'us-congress' AND chamber LIKE 'House%' GROUP BY chamber ORDER BY chamber`)).toEqual([
      { chamber: 'House', n: expect.any(Number) },
      { chamber: 'House of Representatives', n: 1 },
    ])
  })

  it("keeps a holder an editor added to a seeded office when the asks file is replayed, and puts the seeded holding's dates back", () => {
    const db = database()
    db.exec(seed)
    const [seeded] = all(db, `SELECT id, ends_on FROM office_holders WHERE office_id = 'us-senate-finance-chair' AND starts_on IS NULL`)
    db.exec(`UPDATE office_holders SET ends_on = '2026-12-01' WHERE id = '${seeded.id}';
      INSERT INTO office_holders (id, office_id, decider_id, starts_on, ends_on, source_id, certainty) VALUES ('4d3c2b1a-0f9e-4d8c-b7a6-5f4e3d2c1b0a', 'us-senate-finance-chair', 'W000779', '2026-12-01', NULL, NULL, 'certain');`)
    db.exec(readFileSync(new URL('seed/out/us-congress-asks.sql', root), 'utf8'))
    expect(all(db, `SELECT ends_on FROM office_holders WHERE id = '${seeded.id}'`)).toEqual([{ ends_on: seeded.ends_on }])
    expect(all(db, `SELECT decider_id FROM office_holders WHERE id = '4d3c2b1a-0f9e-4d8c-b7a6-5f4e3d2c1b0a'`)).toEqual([{ decider_id: 'W000779' }])
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  describe('members-elect', () => {
    // Whoever certainly or likely holds each seat on a day. Those who only may
    // hold it are left out, as on the pages.
    const holders = (db: DatabaseSync, day: string, where = '1', certainty = `r.certainty <> 'possible'`) =>
      all(db, `SELECT s.id AS seat, s.chamber, r.affiliation, r.certainty, d.name FROM roles r JOIN seats s ON s.id = r.seat_id JOIN deciders d ON d.id = r.decider_id
        WHERE s.body_id = 'us-congress' AND (r.starts_on IS NULL OR r.starts_on <= '${day}') AND (r.ends_on IS NULL OR '${day}' < r.ends_on) AND ${certainty} AND ${where}`)
    const tally = (rows: Record<string, any>[]) => rows.reduce<Record<string, number>>((n, r) => ((n[r.affiliation] = (n[r.affiliation] ?? 0) + 1), n), {})

    it('never puts two people in one seat, before or after the term starts', () => {
      const db = database()
      db.exec(seed)
      for (const day of ['2026-11-19', '2027-01-02', '2027-01-03', '2027-06-01']) {
        const seats = holders(db, day).map((r) => r.seat)
        expect(seats.length).toBe(new Set(seats).size)
      }
    })

    it('never has one person holding two seats at once', () => {
      const db = database()
      db.exec(seed)
      for (const day of ['2026-11-19', '2027-01-03']) {
        const names = holders(db, day).map((r) => r.name)
        expect(names.length).toBe(new Set(names).size)
      }
    })

    it('fills the Senate from the day the term starts, and the House but for the seats still undecided', () => {
      const db = database()
      db.exec(seed)
      expect(tally(holders(db, '2027-01-03', `s.chamber = 'Senate'`))).toEqual({ Democrat: 54, Independent: 2, Republican: 44 })
      const house = holders(db, '2027-01-03', `s.chamber = 'House' AND s.is_voting = 1`)
      // 435 less the two Louisiana seats that go to a runoff on December 12
      expect(house.length).toBe(433)
      // 258 called, and two more who lead in a recount
      expect(tally(house).Democrat).toBe(260)
      expect(house.filter((r) => r.certainty === 'likely').map((r) => r.name).sort()).toEqual(['Chuck Hubbard', 'Jake Johnson'])
    })

    it('leaves today as it is', () => {
      const db = database()
      db.exec(seed)
      expect(tally(holders(db, '2026-11-19', `s.chamber = 'Senate'`))).toEqual({ Democrat: 45, Independent: 2, Republican: 53 })
      expect(holders(db, '2026-11-19', `d.id LIKE 'elect-%'`)).toEqual([])
    })

    it('moves a sitting member to a new seat under the id they already have, with their record', () => {
      const db = database()
      db.exec(seed)
      const seatsOf = (day: string) => holders(db, day, `d.name = 'Chris Pappas'`).map((r) => r.seat)
      expect(seatsOf('2026-11-19')).toEqual(['us-congress:NH-1'])
      expect(seatsOf('2027-01-03')).toEqual(['us-congress:NH-sen-2'])
      expect(all(db, `SELECT COUNT(*) AS n FROM deciders WHERE name = 'Chris Pappas'`)[0].n).toBe(1)
    })

    it('gives a seat in a recount to whoever leads, as likely, with the holder as possible', () => {
      const db = database()
      db.exec(seed)
      const claims = (day: string) => holders(db, day, `s.id = 'us-congress:MN-1'`, '1').map((r) => [r.name, r.certainty]).sort()
      expect(claims('2026-11-19')).toEqual([['Brad Finstad', 'certain']])
      expect(claims('2027-01-03')).toEqual([
        ['Brad Finstad', 'possible'],
        ['Jake Johnson', 'likely'],
      ])
      expect(all(db, `SELECT DISTINCT contest FROM roles WHERE seat_id = 'us-congress:MN-1' AND starts_on IS NOT NULL`)).toEqual([{ contest: 'recount' }])
    })

    it('leaves a seat going to a runoff with nobody holding it, and both candidates possible', () => {
      const db = database()
      db.exec(seed)
      expect(holders(db, '2027-01-03', `s.id IN ('us-congress:LA-5', 'us-congress:LA-6')`)).toEqual([])
      expect(holders(db, '2027-01-03', `s.id = 'us-congress:LA-5'`, '1').map((r) => [r.name, r.certainty]).sort()).toEqual([
        ['Gabe Firment', 'possible'],
        ['Pat Moore', 'possible'],
      ])
    })

    it('marks the incoming committee chair as likely', () => {
      const db = database()
      db.exec(seed)
      expect(all(db, `SELECT d.name, h.certainty FROM office_holders h JOIN deciders d ON d.id = h.decider_id WHERE h.office_id = 'us-senate-finance-chair' ORDER BY h.starts_on IS NOT NULL`)).toEqual([
        { name: 'Mike Crapo', certainty: 'certain' },
        { name: 'Ron Wyden', certainty: 'likely' },
      ])
    })
  })
})

describe('0013_presumed_weight', () => {
  const db = database('0013')
  db.exec(`
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann');
    INSERT INTO questions (id, slug, body_id, kind, title, short_title) VALUES ('policy', 'policy', 'b', 'position', 'Policy?', 'Policy');
    INSERT INTO sources (id, url, created_at) VALUES ('s', 'https://news.example/a', '2026-01-01');
    INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('a', 'ann', 'does', '2026-01-01', 'Voted.', '2026-01-01');
    INSERT INTO readings (id, act_id, question_id, position, weight, created_at) VALUES ('r', 'a', 'policy', 'support', 'concrete', '2026-01-01');
    INSERT INTO proposals (id, source_id, origin, created_at) VALUES ('p', 's', 'model', '2026-01-01');
    INSERT INTO proposal_items (id, proposal_id, decider_id, question_id, act_id, kind, quote, reading, weight) VALUES
      ('read', 'p', 'ann', 'policy', 'x', 'says', 'Words.', 'support', 'passing'), ('lead', 'p', 'ann', 'policy', 'y', 'says', 'Excerpt.', NULL, NULL);
  `)
  db.exec(migration('0013_presumed_weight.sql'))

  it('keeps every weight as it was, a lead still having none', () => {
    expect(all(db, `SELECT weight FROM readings`)).toEqual([{ weight: 'concrete' }])
    expect(all(db, `SELECT id, weight FROM proposal_items ORDER BY id`)).toEqual([{ id: 'lead', weight: null }, { id: 'read', weight: 'passing' }])
  })

  it('takes a presumed weight, and still refuses one that is not a weight', () => {
    db.exec(`UPDATE readings SET weight = 'presumed'; UPDATE proposal_items SET weight = 'presumed' WHERE id = 'read'`)
    expect(() => db.exec(`UPDATE readings SET weight = 'heavy'`)).toThrow()
    expect(() => db.exec(`UPDATE proposal_items SET weight = 'heavy' WHERE id = 'read'`)).toThrow()
  })
})

describe('0017_source_published_from', () => {
  const db = database('0017')
  db.exec(`
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann');
    INSERT INTO sources (id, url, title, published_on, archive_url, created_at) VALUES
      ('dated', 'https://news.example/dated', 'Dated by hand', '2018-07-19', 'https://web.archive.org/web/1/https://news.example/dated', '2026-01-01'),
      ('undated', 'https://news.example/undated', 'No date', NULL, NULL, '2026-01-02');
    INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('a', 'ann', 'says', '2018-07-19', 'Words.', '2026-01-01');
    INSERT INTO reports (id, source_id, act_id, created_at) VALUES ('r', 'dated', 'a', '2026-01-01');
    INSERT INTO proposals (id, source_id, origin, created_at) VALUES ('p', 'undated', 'model', '2026-01-02');
  `)
  db.exec(migration('0017_source_published_from.sql'))

  it('marks a date already on a source as an editor’s, and leaves an undated source with no origin', () => {
    expect(all(db, `SELECT id, published_on, published_on_from, archive_url FROM sources ORDER BY id`)).toEqual([
      { id: 'dated', published_on: '2018-07-19', published_on_from: 'editor', archive_url: 'https://web.archive.org/web/1/https://news.example/dated' },
      { id: 'undated', published_on: null, published_on_from: null, archive_url: null },
    ])
    expect([count(db, 'reports'), count(db, 'proposals')]).toEqual([1, 1])
  })

  it('takes the three origins and refuses anything else', () => {
    db.exec(`UPDATE sources SET published_on_from = 'page' WHERE id = 'undated'`)
    db.exec(`UPDATE sources SET published_on_from = 'search' WHERE id = 'undated'`)
    expect(() => db.exec(`UPDATE sources SET published_on_from = 'model' WHERE id = 'undated'`)).toThrow()
  })
})

describe('0018_reads_point_at_sources', () => {
  const db = database('0018')
  db.exec(`
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO questions (id, slug, body_id, kind, title, short_title) VALUES ('q1', 'q1', 'b', 'position', 'One?', 'One'), ('q2', 'q2', 'b', 'position', 'Two?', 'Two');
    INSERT INTO sources (id, url, title, published_on, published_on_from, created_at) VALUES ('on-file', 'https://news.example/on-file', 'On file', '2018-07-19', 'page', '2026-01-01');
    INSERT INTO article_reads (url, question_id, read_at, outcome, model, detail) VALUES
      ('https://news.example/on-file', 'q1', '2026-11-01T00:00:00Z', 'queued', 'm', NULL),
      ('https://news.example/nothing', 'q1', '2026-11-02T00:00:00Z', 'no_acts', 'm', 'Nothing.'),
      ('https://news.example/nothing', 'q2', '2026-11-03T00:00:00Z', 'no_acts', 'm', NULL);
  `)
  db.exec(migration('0018_reads_point_at_sources.sql'))

  it('gives an article read with nothing found a source of its own, dated by its first read', () => {
    expect(all(db, `SELECT url, title, created_at FROM sources WHERE id <> 'on-file'`)).toEqual([{ url: 'https://news.example/nothing', title: null, created_at: '2026-11-02T00:00:00Z' }])
    expect(all(db, `SELECT title, published_on FROM sources WHERE id = 'on-file'`)).toEqual([{ title: 'On file', published_on: '2018-07-19' }])
  })

  it('keeps every read, pointed at its source', () => {
    expect(all(db, `SELECT s.url, r.question_id, r.outcome, r.detail FROM article_reads r JOIN sources s ON s.id = r.source_id ORDER BY r.read_at`)).toEqual([
      { url: 'https://news.example/on-file', question_id: 'q1', outcome: 'queued', detail: null },
      { url: 'https://news.example/nothing', question_id: 'q1', outcome: 'no_acts', detail: 'Nothing.' },
      { url: 'https://news.example/nothing', question_id: 'q2', outcome: 'no_acts', detail: null },
    ])
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })
})

describe('0019_signed_in_contributors', () => {
  const db = database('0019')
  db.exec(`
    INSERT INTO auth_users (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ('u', '', 'u@reader.test', 1, '2026-11-01', '2026-11-01');
    INSERT INTO people (id, display_name, muted_at, created_at) VALUES ('u', 'Una', '2026-11-02', '2026-11-01');
    INSERT INTO comments (id, thread_id, author_name, person_id, body, created_at) VALUES
      ('signed-in', 'hot:ann', 'Una', 'u', 'Signed in.', '2026-11-03'),
      ('signed-out', 'hot:ann', 'Visitor', NULL, 'Signed out.', '2026-11-04');
  `)
  db.exec(migration('0019_signed_in_contributors.sql'))

  it('keeps the comments of signed-in people and deletes the ones posted signed out', () => {
    expect(all(db, `SELECT * FROM comments`)).toEqual([{ id: 'signed-in', thread_id: 'hot:ann', person_id: 'u', body: 'Signed in.', created_at: '2026-11-03' }])
  })

  it('refuses a comment with no person, or with a person who does not exist', () => {
    expect(() => db.exec(`INSERT INTO comments (id, thread_id, person_id, body, created_at) VALUES ('none', 'hot:ann', NULL, 'x', '2026-11-05')`)).toThrow()
    expect(() => db.exec(`INSERT INTO comments (id, thread_id, person_id, body, created_at) VALUES ('nobody', 'hot:ann', 'no-such-person', 'x', '2026-11-05')`)).toThrow()
  })

  it('keeps each person and their name, without the muting', () => {
    expect(all(db, `SELECT * FROM people`)).toEqual([{ id: 'u', display_name: 'Una', created_at: '2026-11-01' }])
  })
})

describe('0021_reviews', () => {
  const db = database('0021')
  db.exec(`
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann');
    INSERT INTO questions (id, slug, body_id, parent_id, kind, title, short_title, implies_on_parent) VALUES
      ('policy', 'policy', 'b', NULL, 'position', 'Policy?', 'Policy', NULL),
      ('bill', 'bill', 'b', 'policy', 'formal_act', 'Signed the bill?', 'Bill', 'support');
    INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('signed', 'ann', 'commits', '2026-01-01', 'Cosponsored.', '2026-01-02');
    INSERT INTO readings (id, act_id, question_id, position, weight, via_question_id, created_at) VALUES
      ('on-bill', 'signed', 'bill', 'support', 'concrete', NULL, '2026-01-02'),
      ('implied', 'signed', 'policy', 'support', 'concrete', 'bill', '2026-01-02');
    INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('hinted', 'ann', 'says', '2026-02-01', 'Not so sure.', '2026-02-02');
    INSERT INTO readings (id, act_id, question_id, position, weight, via_question_id, created_at) VALUES ('leaning', 'hinted', 'policy', 'lean_oppose', 'clear', NULL, '2026-02-02');
  `)
  db.exec(migration('0021_reviews.sql'))

  it('keeps each reading read directly as a review by the editors', () => {
    expect(all(db, `SELECT id, reviewer_id, act_id, question_id, position, weight, based_on, updated_at FROM reviews WHERE act_id = 'signed'`)).toEqual([
      { id: 'on-bill', reviewer_id: EDITORS_ID, act_id: 'signed', question_id: 'bill', position: 'support', weight: 'concrete', based_on: null, updated_at: '2026-01-02' },
    ])
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  it('keeps a lean against left from before 0012 as a passing reading against, which a review can say', () => {
    expect(all(db, `SELECT position, weight FROM reviews WHERE id = 'leaning'`)).toEqual([{ position: 'oppose', weight: 'passing' }])
  })

  it('adds the editors as a person, with an account at an address that cannot receive mail', () => {
    expect(all(db, `SELECT p.display_name, u.email FROM people p JOIN auth_users u ON u.id = p.id WHERE p.id = '${EDITORS_ID}'`)).toEqual([
      { display_name: 'Editors', email: expect.stringMatching(/\.invalid$/) },
    ])
  })

  it('marks an act as the same as one other act, never as itself, and only by a person on file', () => {
    const mark = (act: string, sameAs: string, by: string = EDITORS_ID) => db.exec(`INSERT INTO same_acts (act_id, same_as_id, marked_by, marked_at) VALUES ('${act}', '${sameAs}', '${by}', 't')`)
    mark('hinted', 'signed')
    expect(() => mark('hinted', 'signed')).toThrow()
    expect(() => mark('signed', 'signed')).toThrow()
    expect(() => mark('signed', 'hinted', 'nobody')).toThrow()
    db.exec(`DELETE FROM same_acts`)
  })

  it('refuses a second review by one reviewer of one act on one question, and a reviewer who does not exist', () => {
    expect(() => db.exec(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, created_at, updated_at) VALUES ('again', '${EDITORS_ID}', 'signed', 'bill', 'oppose', 'clear', 't', 't')`)).toThrow()
    expect(() => db.exec(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, created_at, updated_at) VALUES ('stranger', 'nobody', 'signed', 'policy', 'oppose', 'clear', 't', 't')`)).toThrow()
  })
})

describe('0022_reviews_come_in', () => {
  const db = database('0022')
  db.exec(`
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann');
    INSERT INTO questions (id, slug, body_id, kind, title, short_title) VALUES ('policy', 'policy', 'b', 'position', 'Policy?', 'Policy');
    INSERT INTO sources (id, url, created_at) VALUES ('waiting-src', 'https://news.example/waiting', 't'), ('done-src', 'https://news.example/done', 't'), ('empty-src', 'https://news.example/empty', 't');
    INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('published', 'ann', 'says', '2026-01-01', 'I am for it.', 't');
    INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, created_at, updated_at) VALUES ('rv', '${EDITORS_ID}', 'published', 'policy', 'support', 'clear', 't', 't');
    INSERT INTO proposals (id, source_id, origin, status, created_at) VALUES ('waiting', 'waiting-src', 'model', 'pending', 't'), ('done', 'done-src', 'model', 'reviewed', 't');
    INSERT INTO proposal_items (id, proposal_id, decider_id, question_id, act_id, kind, quote, reading, weight, status) VALUES
      ('w1', 'waiting', 'ann', 'policy', 'not-yet', 'says', 'Maybe.', 'support', 'clear', 'pending'),
      ('kept', 'done', 'ann', 'policy', 'published', 'says', 'I am for it.', 'support', 'clear', 'accepted'),
      ('turned-down', 'done', 'ann', 'policy', 'never', 'says', 'Not really.', 'oppose', 'clear', 'rejected');
    INSERT INTO proposal_notes (id, proposal_id, proposal_item_id, kind, body, created_at) VALUES
      ('n-waiting', 'waiting', 'w1', 'submitter', 'Why.', 't'), ('n-turned-down', 'done', 'turned-down', 'review', 'Not in the article.', 't');
    INSERT INTO proposal_contexts (id, proposal_id, proposal_item_id, before, after) VALUES ('c-waiting', 'waiting', 'w1', 'b', 'a'), ('c-turned-down', 'done', 'turned-down', 'b', 'a'), ('c-kept', 'done', 'kept', 'b', 'a');
    INSERT INTO proposal_mentions (id, proposal_id, decider_id, words) VALUES ('m-waiting', 'waiting', 'ann', 'Named.');
    INSERT INTO article_reads (source_id, question_id, read_at, outcome) VALUES ('waiting-src', 'policy', 't', 'queued'), ('empty-src', 'policy', 't', 'no_acts');
  `)
  apply(db, '0022_reviews_come_in.sql')

  it('drops waiting proposals and what hangs off them, and lets the news search read their articles again', () => {
    expect(all(db, `SELECT id FROM proposals`)).toEqual([{ id: 'done' }])
    expect([count(db, 'proposal_mentions'), all(db, `SELECT id FROM proposal_contexts`), all(db, `SELECT source_id FROM article_reads`)]).toEqual([0, [{ id: 'c-kept' }], [{ source_id: 'empty-src' }]])
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  it("keeps a reviewed proposal's link to each act it published, and its editors' notes without a link to a dropped item", () => {
    expect(all(db, `SELECT id, proposal_id, decider_id, question_id, act_id, excerpt FROM proposal_items`)).toEqual([{ id: 'kept', proposal_id: 'done', decider_id: 'ann', question_id: 'policy', act_id: 'published', excerpt: null }])
    expect(all(db, `SELECT id, proposal_item_id FROM proposal_notes`)).toEqual([{ id: 'n-turned-down', proposal_item_id: null }])
  })

  it("names the news reader as the sender of the model's proposals, and as an agent", () => {
    expect(all(db, `SELECT submitted_by FROM proposals`)).toEqual([{ submitted_by: NEWS_READER_ID }])
    expect(all(db, `SELECT kind, display_name FROM people WHERE id = '${NEWS_READER_ID}'`)).toEqual([{ kind: 'agent', display_name: 'News reader' }])
  })

  it('keeps every act and review, and takes an act with no date and a review that says nothing', () => {
    expect([count(db, 'acts'), count(db, 'reviews')]).toEqual([1, 1])
    db.exec(`INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('undated', 'ann', 'says', NULL, 'Some day.', 't')`)
    db.exec(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, created_at, updated_at) VALUES ('nothing', '${EDITORS_ID}', 'undated', 'policy', NULL, NULL, 't', 't')`)
    expect(all(db, `SELECT position, weight FROM reviews WHERE id = 'rv'`)).toEqual([{ position: 'support', weight: 'clear' }])
    expect(() => db.exec(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, created_at, updated_at) VALUES ('odd', '${NEWS_READER_ID}', 'undated', 'policy', 'maybe', NULL, 't', 't')`)).toThrow()
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })
})

describe('0023_editor_roles', () => {
  const db = database('0023')
  db.exec(`
    INSERT INTO auth_users (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('ann-account', '', 'ann@example.org', 1, 't', 't');
    INSERT INTO people (id, kind, display_name, created_at) VALUES ('ann-account', 'person', 'Ann', 't');
    INSERT INTO auth_sessions (id, expiresAt, token, createdAt, updatedAt, userId) VALUES ('s', 't', 'tok', 't', 't', 'ann-account');
    INSERT INTO role_assignments (id, person_id, role, granted_at) VALUES ('r', 'ann-account', 'editor', 't');
    INSERT INTO sources (id, url, title, created_at) VALUES ('src', 'https://news.example/a', 'A', 't');
    INSERT INTO proposals (id, source_id, origin, status, created_at, reviewed_at) VALUES
      ('done', 'src', 'reader', 'reviewed', 't', 't'),
      ('waiting', 'src', 'reader', 'pending', 't', NULL);
  `)
  db.exec(migration('0023_editor_roles.sql'))

  it('makes everyone who has signed in a member, keeping their session', () => {
    expect(all(db, `SELECT u.role, u.banned, p.role AS shown, p.deactivated_at FROM auth_users u JOIN people p ON p.id = u.id WHERE u.id = 'ann-account'`)).toEqual([{ role: 'member', banned: 0, shown: 'member', deactivated_at: null }])
    expect(count(db, 'auth_sessions')).toBe(1)
    expect(all(db, `SELECT name FROM sqlite_master WHERE name = 'role_assignments'`)).toEqual([])
  })

  it('keeps the identity the editor token wrote as an editor that is banned, so no editor can act yet', () => {
    expect(all(db, `SELECT role, banned FROM auth_users WHERE id = '${EDITORS_ID}'`)).toEqual([{ role: 'editor', banned: 1 }])
    expect(all(db, `SELECT role, deactivated_at IS NOT NULL AS deactivated FROM people WHERE id = '${EDITORS_ID}'`)).toEqual([{ role: 'editor', deactivated: 1 }])
    expect(all(db, `SELECT id FROM auth_users WHERE role = 'editor' AND coalesce(banned, 0) = 0`)).toEqual([])
  })

  it('records the editors as the reviewer of every proposal already reviewed', () => {
    expect(all(db, `SELECT id, reviewed_by FROM proposals ORDER BY id`)).toEqual([
      { id: 'done', reviewed_by: EDITORS_ID },
      { id: 'waiting', reviewed_by: null },
    ])
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  it('refuses a change that leaves no editor who can act, and allows one that leaves another', () => {
    db.exec(`UPDATE auth_users SET role = 'editor' WHERE id = 'ann-account'`)
    expect(() => db.exec(`UPDATE auth_users SET role = 'member' WHERE id = 'ann-account'`)).toThrow(/last editor/)
    expect(() => db.exec(`UPDATE auth_users SET banned = 1 WHERE id = 'ann-account'`)).toThrow(/last editor/)
    expect(() => db.exec(`DELETE FROM auth_users WHERE id = 'ann-account'`)).toThrow(/last editor/)
    db.exec(`INSERT INTO auth_users (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES ('bea', '', 'bea@example.org', 1, 't', 't', 'editor')`)
    db.exec(`UPDATE auth_users SET role = 'member' WHERE id = 'ann-account'`)
    expect(all(db, `SELECT id FROM auth_users WHERE role = 'editor' AND coalesce(banned, 0) = 0`)).toEqual([{ id: 'bea' }])
  })
})

describe('0024_review_based_on', () => {
  const db = database('0024')
  db.exec(`
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann');
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO questions (id, slug, body_id, kind, title, short_title) VALUES ('q', 'q', 'b', 'position', 'Q?', 'Q'), ('other', 'other', 'b', 'position', 'Other?', 'Other');
    INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('kept', 'ann', 'says', '2026-11-01', 'Yes.', 't'), ('deleted', 'ann', 'says', '2026-11-02', 'Yes.', 't');
    INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, based_on, created_at, updated_at) VALUES
      ('kept-first', '${NEWS_READER_ID}', 'kept', 'q', 'support', 'clear', NULL, 't', 't'),
      ('kept-copy', '${EDITORS_ID}', 'kept', 'q', 'support', 'clear', 'kept-first', 't', 't'),
      ('deleted-first', '${NEWS_READER_ID}', 'deleted', 'q', 'support', 'clear', NULL, 't', 't'),
      ('deleted-copy', '${EDITORS_ID}', 'deleted', 'q', 'support', 'clear', 'deleted-first', 't', 't');
  `)
  apply(db, '0024_review_based_on.sql')

  it('keeps what each review started from', () => {
    expect(all(db, `SELECT id, based_on FROM reviews WHERE act_id = 'kept' ORDER BY id`)).toEqual([
      { id: 'kept-copy', based_on: 'kept-first' },
      { id: 'kept-first', based_on: null },
    ])
  })

  it('lets a review someone confirmed be deleted, leaving the copy with nothing to point at', () => {
    db.exec(`DELETE FROM reviews WHERE id = 'deleted-first'`)
    expect(all(db, `SELECT id, position, based_on FROM reviews WHERE act_id = 'deleted'`)).toEqual([{ id: 'deleted-copy', position: 'support', based_on: null }])
  })

  it('refuses a review started from one that does not exist', () => {
    expect(() => db.exec(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, based_on, created_at, updated_at) VALUES ('x', '${NEWS_READER_ID}', 'kept', 'other', 'mixed', 'clear', 'missing', 't', 't')`)).toThrow(/FOREIGN KEY/)
  })
})

describe('0025_reviews_stopped', () => {
  const db = database('0025')
  db.exec(`
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann');
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO questions (id, slug, body_id, kind, title, short_title) VALUES ('q', 'q', 'b', 'position', 'Q?', 'Q');
    INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('a', 'ann', 'says', '2026-11-01', 'Yes.', 't');
    INSERT INTO auth_users (id, name, email, emailVerified, createdAt, updatedAt, banned) VALUES ('mia', '', 'mia@example.org', 1, 't', 't', 1);
    INSERT INTO people (id, kind, display_name, role, deactivated_at, created_at) VALUES ('mia', 'person', 'Mia', 'member', '2026-12-01T00:00:00.000Z', 't');
    INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, created_at, updated_at) VALUES ('r', 'mia', 'a', 'q', 'support', 'clear', 't', 't');
  `)
  apply(db, '0025_reviews_stopped.sql')

  it('keeps every review counting, a deactivated person’s included, until an editor chooses otherwise', () => {
    expect(all(db, `SELECT id, deactivated_at, reviews_stopped_at FROM people ORDER BY id`)).toEqual([
      { id: EDITORS_ID, deactivated_at: '2026-11-26T00:00:00.000Z', reviews_stopped_at: null },
      { id: 'mia', deactivated_at: '2026-12-01T00:00:00.000Z', reviews_stopped_at: null },
      { id: NEWS_READER_ID, deactivated_at: null, reviews_stopped_at: null },
    ])
    expect(count(db, 'reviews')).toBe(1)
  })
})

describe('0026_site_time_zone', () => {
  const db = database('0026')
  apply(db, '0026_site_time_zone.sql')

  it('adds the one row of site settings, on UTC as the site was before', () => {
    expect(all(db, `SELECT id, time_zone FROM site`)).toEqual([{ id: 'site', time_zone: 'UTC' }])
  })

  it('refuses a second row', () => {
    expect(() => db.exec(`INSERT INTO site (id, time_zone) VALUES ('other', 'UTC')`)).toThrow(/CHECK/)
  })
})

describe('0027_other_names', () => {
  const db = database('0027')
  db.exec(`INSERT INTO deciders (id, slug, name, sort_name, external_id) VALUES
    ('ann', 'ann', 'Ann', 'Ann', NULL),
    ('S000033', 'bernard-sanders', 'Bernard Sanders', 'Sanders, Bernard', 'S000033'),
    ('G000586', 'jesus-g-chuy-garcia', 'Jesús G. "Chuy" García', 'García, Jesús', 'G000586'),
    ('C001103', 'someone-else', 'Someone Else', 'Else, Someone', NULL)`)
  apply(db, '0027_other_names.sql')

  it('gives everyone on file no other names, but the seeded members of Congress whose data has one', () => {
    expect(all(db, `SELECT id, other_names FROM deciders ORDER BY id`)).toEqual([
      { id: 'C001103', other_names: '[]' },
      { id: 'G000586', other_names: '["Chuy García"]' },
      { id: 'S000033', other_names: '["Bernie Sanders"]' },
      { id: 'ann', other_names: '[]' },
    ])
  })

  it('takes a person written without the column, as the code deployed before it writes one', () => {
    db.exec(`INSERT INTO deciders (id, slug, name, sort_name, external_id, url) VALUES ('bob', 'bob', 'Bob', 'Bob', NULL, NULL)`)
    db.exec(`INSERT OR REPLACE INTO deciders (id, slug, name, sort_name, external_id, url) VALUES ('ann', 'ann', 'Ann A.', 'A., Ann', NULL, NULL)`)
    expect(all(db, `SELECT id, other_names FROM deciders WHERE id IN ('ann', 'bob') ORDER BY id`)).toEqual([
      { id: 'ann', other_names: '[]' },
      { id: 'bob', other_names: '[]' },
    ])
  })

  it('keeps a list of names, and refuses anything that is not a list', () => {
    db.exec(`UPDATE deciders SET other_names = '["Annie","A. Nn"]' WHERE id = 'ann'`)
    expect(all(db, `SELECT value FROM deciders d, json_each(d.other_names) WHERE d.id = 'ann'`)).toEqual([{ value: 'Annie' }, { value: 'A. Nn' }])
    expect(() => db.exec(`UPDATE deciders SET other_names = 'Annie' WHERE id = 'ann'`)).toThrow(/CHECK/)
    expect(() => db.exec(`UPDATE deciders SET other_names = '{"a":1}' WHERE id = 'ann'`)).toThrow(/CHECK/)
    expect(() => db.exec(`UPDATE deciders SET other_names = NULL WHERE id = 'ann'`)).toThrow(/NOT NULL/)
  })
})

describe('0027_source_addresses', () => {
  const db = database('0027')
  db.exec(`
    INSERT INTO sources (id, url, title, created_at) VALUES
      ('plain', 'https://news.example/a', 'A', '2026-01-01'),
      ('tracked', 'https://news.example/a?utm_source=x', 'A, tracked', '2026-01-02'),
      ('shouting', 'HTTPS://News.example/b', 'B', '2026-01-03'),
      ('unaddressed', NULL, 'A letter', '2026-01-04');
  `)
  const before = all(db, `SELECT * FROM sources ORDER BY id`)
  apply(db, '0027_source_addresses.sql')

  it('changes no stored source, so the deployed code finds each under the address it stored', () => {
    expect(all(db, `SELECT * FROM sources ORDER BY id`)).toEqual(before)
  })

  it('starts with no other addresses', () => {
    expect(count(db, 'source_addresses')).toBe(0)
  })

  it('keeps an address for one source only, and only for a source on file', () => {
    db.exec(`INSERT INTO source_addresses (url, source_id, created_at) VALUES ('https://news.example/a?cid=1', 'plain', 't')`)
    expect(() => db.exec(`INSERT INTO source_addresses (url, source_id, created_at) VALUES ('https://news.example/a?cid=1', 'shouting', 't')`)).toThrow(/UNIQUE/)
    expect(() => db.exec(`INSERT INTO source_addresses (url, source_id, created_at) VALUES ('https://news.example/c', 'missing', 't')`)).toThrow(/FOREIGN KEY/)
  })

  it('lists two sources for one page as an address kept for one that is the address of the other', () => {
    db.exec(`INSERT INTO source_addresses (url, source_id, created_at) VALUES ('https://news.example/a?utm_source=x', 'plain', 't')`)
    expect(
      all(db, `SELECT a.url, a.source_id AS keep, s.id AS duplicate FROM source_addresses a JOIN sources s ON s.url = a.url AND s.id <> a.source_id`),
    ).toEqual([{ url: 'https://news.example/a?utm_source=x', keep: 'plain', duplicate: 'tracked' }])
  })

  it('drops a source’s other addresses with the source', () => {
    db.exec(`DELETE FROM sources WHERE id = 'plain'`)
    expect(count(db, 'source_addresses')).toBe(0)
  })
})

describe('0031_decisions', () => {
  const db = database('0031')
  db.exec(`
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann');
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO questions (id, slug, body_id, kind, title, short_title) VALUES ('q', 'q', 'b', 'position', 'Q?', 'Q'), ('other', 'other', 'b', 'position', 'Other?', 'Other');
    INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('a', 'ann', 'says', '2026-11-01', 'Yes.', 't'), ('b', 'ann', 'says', '2026-11-02', 'No.', 't');
    INSERT INTO auth_users (id, name, email, emailVerified, createdAt, updatedAt, role, banned) VALUES
      ('ed', '', 'ed@example.org', 1, 't', 't', 'editor', 0),
      ('gone', '', 'gone@example.org', 1, 't', 't', 'editor', 1),
      ('once', '', 'once@example.org', 1, 't', 't', 'member', 0),
      ('mia', '', 'mia@example.org', 1, 't', 't', 'member', 0);
    INSERT INTO people (id, kind, display_name, role, deactivated_at, reviews_stopped_at, created_at) VALUES
      ('ed', 'person', 'Ed', 'editor', NULL, NULL, 't'),
      ('gone', 'person', 'Gone', 'editor', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', 't'),
      ('once', 'person', 'Once an editor', 'member', NULL, NULL, 't'),
      ('mia', 'person', 'Mia', 'member', NULL, NULL, 't');
    INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, based_on, created_at, updated_at) VALUES
      ('by-shared', '${EDITORS_ID}', 'a', 'q', 'support', 'concrete', NULL, '2026-11-02T00:00:00.000Z', '2026-11-02T00:00:00.000Z'),
      ('by-ed', 'ed', 'a', 'q', 'oppose', 'clear', NULL, '2026-11-03T00:00:00.000Z', '2026-11-05T00:00:00.000Z'),
      ('turned-down', 'ed', 'b', 'q', NULL, NULL, NULL, '2026-11-04T00:00:00.000Z', '2026-11-04T00:00:00.000Z'),
      ('by-gone', 'gone', 'b', 'other', 'mixed', 'passing', NULL, '2026-11-04T00:00:00.000Z', '2026-11-04T00:00:00.000Z'),
      ('by-once', 'once', 'a', 'other', 'support', 'clear', NULL, '2026-11-04T00:00:00.000Z', '2026-11-04T00:00:00.000Z'),
      ('by-mia', 'mia', 'a', 'q', 'support', 'clear', 'by-ed', '2026-11-06T00:00:00.000Z', '2026-11-06T00:00:00.000Z'),
      ('by-reader', '${NEWS_READER_ID}', 'b', 'q', 'support', 'clear', NULL, '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z');
  `)
  const reviewsBefore = all(db, `SELECT * FROM reviews ORDER BY id`)
  apply(db, '0031_decisions.sql')

  it('copies each review by someone who is an editor into a decision with the same id, at the time it was last changed', () => {
    expect(all(db, `SELECT id, act_id, question_id, position, weight, decided_by, decided_at FROM decisions ORDER BY id`)).toEqual([
      { id: 'by-ed', act_id: 'a', question_id: 'q', position: 'oppose', weight: 'clear', decided_by: 'ed', decided_at: '2026-11-05T00:00:00.000Z' },
      { id: 'by-gone', act_id: 'b', question_id: 'other', position: 'mixed', weight: 'passing', decided_by: 'gone', decided_at: '2026-11-04T00:00:00.000Z' },
      { id: 'by-shared', act_id: 'a', question_id: 'q', position: 'support', weight: 'concrete', decided_by: EDITORS_ID, decided_at: '2026-11-02T00:00:00.000Z' },
      { id: 'turned-down', act_id: 'b', question_id: 'q', position: null, weight: null, decided_by: 'ed', decided_at: '2026-11-04T00:00:00.000Z' },
    ])
  })

  it('copies nothing by a member, an agent, or someone who was an editor and is not now', () => {
    expect(all(db, `SELECT decided_by FROM decisions WHERE decided_by IN ('mia', 'once', '${NEWS_READER_ID}')`)).toEqual([])
  })

  it('leaves every review as it was, for the code deployed before it', () => {
    expect(all(db, `SELECT * FROM reviews ORDER BY id`)).toEqual(reviewsBefore)
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  it('takes several decisions on one act and question, and one that says nothing', () => {
    db.exec(`INSERT INTO decisions (id, act_id, question_id, position, weight, decided_by, decided_at) VALUES ('later', 'a', 'q', NULL, NULL, 'ed', '2026-12-10T00:00:00.000Z')`)
    expect(all(db, `SELECT COUNT(*) AS n FROM decisions WHERE act_id = 'a' AND question_id = 'q'`)[0].n).toBe(3)
  })

  it('refuses a decision with a position and no weight, one by nobody on file, and one on an act that is not on file', () => {
    const insert = (values: string) => () => db.exec(`INSERT INTO decisions (id, act_id, question_id, position, weight, decided_by, decided_at) VALUES ${values}`)
    expect(insert(`('half', 'a', 'q', 'support', NULL, 'ed', 't')`)).toThrow(/CHECK/)
    expect(insert(`('other-half', 'a', 'q', NULL, 'clear', 'ed', 't')`)).toThrow(/CHECK/)
    expect(insert(`('odd', 'a', 'q', 'maybe', 'clear', 'ed', 't')`)).toThrow(/CHECK/)
    expect(insert(`('stranger', 'a', 'q', 'support', 'clear', 'nobody', 't')`)).toThrow(/FOREIGN KEY/)
    expect(insert(`('no-act', 'gone-act', 'q', 'support', 'clear', 'ed', 't')`)).toThrow(/FOREIGN KEY/)
  })

  it('applies a second time, as on the Preview database: every decision on file stays as it is, and an editor’s review written since is copied', () => {
    db.exec(`UPDATE decisions SET position = 'mixed', weight = 'passing' WHERE id = 'by-ed'`)
    db.exec(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, based_on, created_at, updated_at) VALUES ('since', 'ed', 'b', 'other', 'oppose', 'clear', NULL, '2026-12-12T00:00:00.000Z', '2026-12-12T00:00:00.000Z')`)
    const onFile = all(db, `SELECT * FROM decisions ORDER BY id`)
    apply(db, '0031_decisions.sql')
    expect(all(db, `SELECT * FROM decisions WHERE id <> 'since' ORDER BY id`)).toEqual(onFile)
    expect(all(db, `SELECT position, weight, decided_by, decided_at FROM decisions WHERE id = 'since'`)).toEqual([{ position: 'oppose', weight: 'clear', decided_by: 'ed', decided_at: '2026-12-12T00:00:00.000Z' }])
  })
})

describe('0032_decision_alignment', () => {
  const db = database('0032')
  db.exec(`
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann');
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO questions (id, slug, body_id, kind, title, short_title) VALUES ('q', 'q', 'b', 'position', 'the q', 'Q'), ('other', 'other', 'b', 'position', 'the other', 'Other');
    INSERT INTO acts (id, decider_id, kind, occurred_on, body, created_at) VALUES ('a', 'ann', 'says', '2026-11-01', 'Yes.', 't'), ('b', 'ann', 'says', '2026-11-02', 'No.', 't');
    INSERT INTO auth_users (id, name, email, emailVerified, createdAt, updatedAt, role, banned) VALUES
      ('ed', '', 'ed@example.org', 1, 't', 't', 'editor', 0),
      ('mia', '', 'mia@example.org', 1, 't', 't', 'member', 0);
    INSERT INTO people (id, kind, display_name, role, deactivated_at, reviews_stopped_at, created_at) VALUES
      ('ed', 'person', 'Ed', 'editor', NULL, NULL, 't'),
      ('mia', 'person', 'Mia', 'member', NULL, NULL, 't');
    INSERT INTO reviews (id, reviewer_id, act_id, question_id, alignment, weight, based_on, created_at, updated_at) VALUES
      ('copied', 'ed', 'a', 'q', 'against', 'clear', NULL, '2026-11-03T00:00:00.000Z', '2026-12-20T00:00:00.000Z'),
      ('since', 'ed', 'b', 'q', 'against', 'clear', NULL, '2026-12-12T00:00:00.000Z', '2026-12-12T00:00:00.000Z'),
      ('nothing-since', 'ed', 'b', 'other', NULL, NULL, NULL, '2026-12-13T00:00:00.000Z', '2026-12-13T00:00:00.000Z'),
      ('by-mia', 'mia', 'a', 'other', 'aligned', 'clear', NULL, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z');
    INSERT INTO decisions (id, act_id, question_id, position, weight, decided_by, decided_at) VALUES
      ('copied', 'a', 'q', 'support', 'clear', 'ed', '2026-11-03T00:00:00.000Z'),
      ('made', 'a', 'q', 'oppose', 'concrete', 'ed', '2026-12-01T00:00:00.000Z'),
      ('leaning', 'a', 'other', 'lean_support', 'passing', 'ed', '2026-12-02T00:00:00.000Z'),
      ('unsure', 'b', 'other', 'mixed', 'clear', 'ed', '2026-12-03T00:00:00.000Z'),
      ('nothing', 'b', 'other', NULL, NULL, 'ed', '2026-12-04T00:00:00.000Z');
  `)
  const reviewsBefore = all(db, `SELECT * FROM reviews ORDER BY id`)
  apply(db, '0032_decision_alignment.sql')
  const decisions = (where: string) => all(db, `SELECT id, act_id, question_id, alignment, weight, decided_by, decided_at FROM decisions WHERE ${where} ORDER BY id`)

  it('keeps every decision on file as it was made, with its direction as alignment with the question', () => {
    expect(decisions(`id NOT LIKE '%since'`)).toEqual([
      { id: 'copied', act_id: 'a', question_id: 'q', alignment: 'aligned', weight: 'clear', decided_by: 'ed', decided_at: '2026-11-03T00:00:00.000Z' },
      { id: 'leaning', act_id: 'a', question_id: 'other', alignment: 'lean_aligned', weight: 'passing', decided_by: 'ed', decided_at: '2026-12-02T00:00:00.000Z' },
      { id: 'made', act_id: 'a', question_id: 'q', alignment: 'against', weight: 'concrete', decided_by: 'ed', decided_at: '2026-12-01T00:00:00.000Z' },
      { id: 'nothing', act_id: 'b', question_id: 'other', alignment: null, weight: null, decided_by: 'ed', decided_at: '2026-12-04T00:00:00.000Z' },
      { id: 'unsure', act_id: 'b', question_id: 'other', alignment: 'mixed', weight: 'clear', decided_by: 'ed', decided_at: '2026-12-03T00:00:00.000Z' },
    ])
  })

  it('copies no review written since 0031, an editor’s included, since an editor’s review is no longer their decision', () => {
    expect(decisions(`id LIKE '%since'`)).toEqual([])
    expect(count(db, 'decisions')).toBe(5)
  })

  it('leaves every review as it was, and no row pointing at one that is not there', () => {
    expect(all(db, `SELECT * FROM reviews ORDER BY id`)).toEqual(reviewsBefore)
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  it('keeps the indexes, and no table or column under the old names', () => {
    expect(all(db, `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'decisions' AND name NOT LIKE 'sqlite_%' ORDER BY name`).map((i) => i.name)).toEqual(['decisions_act', 'decisions_decided_by', 'decisions_question'])
    expect(all(db, `SELECT name FROM pragma_table_info('decisions') ORDER BY cid`).map((c) => c.name)).toEqual(['id', 'act_id', 'question_id', 'alignment', 'weight', 'decided_by', 'decided_at'])
    expect(all(db, `SELECT name FROM sqlite_master WHERE name = 'decisions_new'`)).toEqual([])
  })

  it('refuses a decision with a direction and no weight, a direction under its old name, one by nobody on file, and one on an act that is not on file', () => {
    const insert = (values: string) => () => db.exec(`INSERT INTO decisions (id, act_id, question_id, alignment, weight, decided_by, decided_at) VALUES ${values}`)
    expect(insert(`('half', 'a', 'q', 'aligned', NULL, 'ed', 't')`)).toThrow(/CHECK/)
    expect(insert(`('other-half', 'a', 'q', NULL, 'clear', 'ed', 't')`)).toThrow(/CHECK/)
    expect(insert(`('old-name', 'a', 'q', 'support', 'clear', 'ed', 't')`)).toThrow(/CHECK/)
    expect(insert(`('stranger', 'a', 'q', 'aligned', 'clear', 'nobody', 't')`)).toThrow(/FOREIGN KEY/)
    expect(insert(`('no-act', 'gone-act', 'q', 'aligned', 'clear', 'ed', 't')`)).toThrow(/FOREIGN KEY/)
  })
})

describe('0030_framed_questions', () => {
  const db = database('0030')
  db.exec(`
    INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body');
    INSERT INTO deciders (id, slug, name, sort_name) VALUES ('ann', 'ann', 'Ann', 'Ann'), ('bob', 'bob', 'Bob', 'Bob');
    INSERT INTO questions (id, slug, body_id, parent_id, kind, title, short_title, description, implies_on_parent) VALUES
      ('ka-commons', 'commons', 'b', NULL, 'position', 'Whether to protect common lands, forests, and lakes, and their traditional uses by local people', 'Commons', NULL, NULL),
      ('ka-tank-buffer-amendment', 'tanks', 'b', 'ka-commons', 'position', 'Whether to oppose the 2025 amendment that sets tank buffer zones by area', 'Tanks', 'What it does. A yes here means opposing the amendment.', 'support'),
      ('mine', 'mine', 'b', NULL, 'position', 'Do they support lowering the age to 55?', 'Age 55', 'Kept.', NULL),
      ('top-oppose', 'top-oppose', 'b', NULL, 'position', 'Whether to oppose the dam', 'Dam', NULL, NULL),
      ('free-ferry', 'free-ferry', 'b', NULL, 'position', 'An editor''s own words?', 'Ferry', NULL, NULL);
    INSERT INTO acts (id, decider_id, kind, body, created_at) VALUES ('a1', 'ann', 'says', 'One', 't'), ('a2', 'ann', 'says', 'Two', 't'), ('a3', 'ann', 'says', 'Three', 't');
    INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, created_at, updated_at) VALUES
      ('r1', '${EDITORS_ID}', 'a1', 'ka-tank-buffer-amendment', 'support', 'clear', 't', 't'),
      ('r2', '${EDITORS_ID}', 'a2', 'ka-tank-buffer-amendment', 'oppose', 'clear', 't', 't'),
      ('r3', '${EDITORS_ID}', 'a3', 'mine', NULL, NULL, 't', 't');
    INSERT INTO set_positions (id, question_id, decider_id, position, reason, set_at) VALUES ('mine:ann', 'mine', 'ann', 'lean_oppose', 'Because.', 't');
  `)
  apply(db, '0030_framed_questions.sql')
  const both = (table: string, id: string) => all(db, `SELECT position, alignment FROM ${table} WHERE id = '${id}'`)[0]

  it('names each reading by whether it is aligned with the question as it is asked, and changes what none of them says', () => {
    expect(all(db, `SELECT id, position, alignment FROM reviews ORDER BY id`)).toEqual([
      { id: 'r1', position: 'support', alignment: 'aligned' },
      { id: 'r2', position: 'oppose', alignment: 'against' },
      { id: 'r3', position: null, alignment: null },
    ])
    expect(all(db, `SELECT * FROM set_positions`)).toEqual([{ id: 'mine:ann', question_id: 'mine', decider_id: 'ann', position: 'lean_oppose', alignment: 'lean_against', reason: 'Because.', set_at: 't' }])
    expect(all(db, `PRAGMA foreign_key_check`)).toEqual([])
  })

  it('turns a title into what the question is about, and flags a sub-question asked the other way round', () => {
    expect(all(db, `SELECT id, title, description, against_parent FROM questions ORDER BY id`)).toEqual([
      { id: 'free-ferry', title: "An editor's own words?", description: null, against_parent: 0 },
      { id: 'ka-commons', title: 'protecting common lands, forests, and lakes, and their traditional uses by local people', description: null, against_parent: 0 },
      { id: 'ka-tank-buffer-amendment', title: 'the 2025 amendment that sets tank buffer zones by area', description: 'What it does.', against_parent: 1 },
      { id: 'mine', title: 'lowering the age to 55', description: 'Kept.', against_parent: 0 },
      { id: 'top-oppose', title: 'Whether to oppose the dam', description: null, against_parent: 0 },
    ])
  })

  it('keeps the two names of a reading in step, whichever version of the code writes it', () => {
    db.exec(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, position, weight, created_at, updated_at) VALUES ('old', '${EDITORS_ID}', 'a1', 'mine', 'lean_support', 'clear', 't', 't')`)
    expect(both('reviews', 'old')).toEqual({ position: 'lean_support', alignment: 'lean_aligned' })
    db.exec(`UPDATE reviews SET position = 'oppose' WHERE id = 'old'`)
    expect(both('reviews', 'old')).toEqual({ position: 'oppose', alignment: 'against' })
    db.exec(`UPDATE reviews SET position = NULL, weight = NULL WHERE id = 'old'`)
    expect(both('reviews', 'old')).toEqual({ position: null, alignment: null })

    db.exec(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, alignment, weight, created_at, updated_at) VALUES ('new', '${EDITORS_ID}', 'a2', 'mine', 'aligned', 'clear', 't', 't')`)
    expect(both('reviews', 'new')).toEqual({ position: 'support', alignment: 'aligned' })
    db.exec(`UPDATE reviews SET alignment = 'mixed' WHERE id = 'new'`)
    expect(both('reviews', 'new')).toEqual({ position: 'mixed', alignment: 'mixed' })
    db.exec(`UPDATE reviews SET alignment = NULL, weight = NULL WHERE id = 'new'`)
    expect(both('reviews', 'new')).toEqual({ position: null, alignment: null })
  })

  it('refuses a review that arrives with a weight and no direction, as an old tab would send it', () => {
    expect(() => db.exec(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, weight, created_at, updated_at) VALUES ('lost', '${EDITORS_ID}', 'a3', 'ka-commons', 'clear', 't', 't')`)).toThrow(/Reload the page/)
    db.exec(`INSERT INTO reviews (id, reviewer_id, act_id, question_id, created_at, updated_at) VALUES ('nothing', '${EDITORS_ID}', 'a3', 'ka-commons', 't', 't')`)
    expect(both('reviews', 'nothing')).toEqual({ position: null, alignment: null })
  })

  it('does the same for a position set by hand', () => {
    db.exec(`INSERT INTO set_positions (id, question_id, decider_id, position, reason, set_at) VALUES ('mine:bob', 'mine', 'bob', 'support', 'R', 't')`)
    expect(both('set_positions', 'mine:bob')).toEqual({ position: 'support', alignment: 'aligned' })
    db.exec(`UPDATE set_positions SET alignment = 'lean_against' WHERE id = 'mine:bob'`)
    expect(both('set_positions', 'mine:bob')).toEqual({ position: 'lean_oppose', alignment: 'lean_against' })
    db.exec(`DELETE FROM set_positions WHERE id = 'mine:bob'; INSERT INTO set_positions (id, question_id, decider_id, alignment, reason, set_at) VALUES ('mine:bob', 'mine', 'bob', 'against', 'R', 't')`)
    expect(both('set_positions', 'mine:bob')).toEqual({ position: 'oppose', alignment: 'against' })
  })
})

describe('the files in migrations/', () => {
  // 0027_other_names.sql has the same number. Both were applied under these names before numbers had to differ, and renaming either would apply it again.
  const SECOND_0027 = '0027_source_addresses.sql'
  const numberOf = (name: string) => Number.parseInt(name, 10)

  it('starts each file name with its number', () => {
    expect(migrations.filter((name) => !Number.isInteger(numberOf(name)))).toEqual([])
  })

  it('gives each file a number no other file has', () => {
    const names = migrations.filter((name) => name !== SECOND_0027)
    const numbers = names.map(numberOf)
    expect(names.filter((_, i) => numbers.indexOf(numbers[i]) !== i)).toEqual([])
  })
})

describe('0035_reader_settings', () => {
  const db = database('0036')

  it('searches once a day and adds no rule for quotes, as the site did before', () => {
    expect(all(db, `SELECT * FROM reader_settings`)).toEqual([{ id: 'reader', frequency: 'daily', name_near_quote: 0 }])
  })

  it('holds one row', () => {
    expect(() => db.exec(`INSERT INTO reader_settings (id) VALUES ('another')`)).toThrow(/CHECK/)
  })
})

describe('0036_party_colors', () => {
  const db = database()
  db.exec(`INSERT INTO bodies (id, slug, name) VALUES ('b', 'b', 'Body')`)
  const add = (id: string, affiliation: string, color: string) => db.prepare(`INSERT INTO party_colors (id, body_id, affiliation, color) VALUES (?, 'b', ?, ?)`).run(id, affiliation, color)

  it('takes one colour for each spelling of a party, and nothing that is not a colour', () => {
    add('one', 'Tidewater', '#12abef')
    add('two', 'Tidewater Party', '#12abef')
    expect(() => add('again', 'Tidewater', '#000000')).toThrow(/UNIQUE/)
    for (const color of ['red', '#12ABEF', '#12abe', '#12abef;', 'url(x)']) expect(() => add('odd', 'Highland', color), color).toThrow(/CHECK/)
  })
})

describe('0033_site_date_style', () => {
  const db = database('0033')
  db.exec(`UPDATE site SET time_zone = 'Asia/Kolkata'`)
  apply(db, '0033_site_date_style.sql')

  it('writes dates month first, as the site did before, and keeps the time zone', () => {
    expect(all(db, `SELECT id, time_zone, date_style FROM site`)).toEqual([{ id: 'site', time_zone: 'Asia/Kolkata', date_style: 'month_first' }])
  })
})

describe('0034_question_direction_labels', () => {
  const db = database('0034')
  const add = (id: string) => db.exec(`INSERT INTO questions (id, slug, body_id, kind, title, short_title) VALUES ('${id}', '${id}', (SELECT id FROM bodies LIMIT 1), 'position', 'the ${id}', '${id}')`)
  db.exec(`INSERT INTO bodies (id, slug, name) VALUES ('council', 'council', 'Council')`)
  add('before')
  apply(db, '0034_question_direction_labels.sql')

  it('leaves the usual words on questions on file, and on one written by code that does not know the columns', () => {
    add('after')
    expect(all(db, `SELECT id, support_label, oppose_label FROM questions ORDER BY id`)).toEqual([
      { id: 'after', support_label: null, oppose_label: null },
      { id: 'before', support_label: null, oppose_label: null },
    ])
  })
})

describe('0037_day_first_dates', () => {
  const siteAfter = (before: string) => {
    const db = database('0037')
    db.exec(`UPDATE site SET time_zone = 'Asia/Kolkata', date_style = '${before}'`)
    apply(db, '0037_day_first_dates.sql')
    return db
  }

  it('sets a site on month first to day first, and keeps its time zone', () => {
    expect(all(siteAfter('month_first'), `SELECT id, time_zone, date_style FROM site`)).toEqual([{ id: 'site', time_zone: 'Asia/Kolkata', date_style: 'day_first' }])
  })

  it('leaves a site on year first as it is', () => {
    expect(all(siteAfter('year_first'), `SELECT date_style FROM site`)).toEqual([{ date_style: 'year_first' }])
  })

  it('gives a new row day first and still allows only the one row', () => {
    const db = siteAfter('month_first')
    expect(() => db.exec(`INSERT INTO site (id) VALUES ('other')`)).toThrow(/CHECK/)
    db.exec(`DELETE FROM site; INSERT INTO site (id) VALUES ('site')`)
    expect(all(db, `SELECT time_zone, date_style FROM site`)).toEqual([{ time_zone: 'UTC', date_style: 'day_first' }])
  })
})
