-- A decision gives its direction as alignment with the question, the name
-- reviews took in 0030. Nothing points at decisions, so the table is rebuilt
-- with every row it holds.
CREATE TABLE decisions_new (
  id TEXT PRIMARY KEY,
  act_id TEXT NOT NULL REFERENCES acts(id),
  question_id TEXT NOT NULL REFERENCES questions(id),
  alignment TEXT CHECK (alignment IN ('aligned', 'lean_aligned', 'mixed', 'against')),
  weight TEXT CHECK (weight IN ('presumed', 'passing', 'clear', 'concrete')),
  decided_by TEXT NOT NULL REFERENCES people(id),
  decided_at TEXT NOT NULL,
  CHECK ((alignment IS NULL) = (weight IS NULL))
);
INSERT INTO decisions_new (id, act_id, question_id, alignment, weight, decided_by, decided_at)
  SELECT id, act_id, question_id,
    json_extract('{"support":"aligned","lean_support":"lean_aligned","mixed":"mixed","oppose":"against"}', '$.' || position),
    weight, decided_by, decided_at
  FROM decisions;

-- The Preview database had 0031 some days before this file. Editors there have
-- reviewed since through code that writes no decision, so those reviews are
-- copied by the rule 0031 used. Production applies both files in one build and
-- has nothing left to copy.
INSERT INTO decisions_new (id, act_id, question_id, alignment, weight, decided_by, decided_at)
  SELECT r.id, r.act_id, r.question_id,
    CASE WHEN r.weight IS NULL THEN NULL ELSE r.alignment END,
    CASE WHEN r.alignment IS NULL THEN NULL ELSE r.weight END,
    r.reviewer_id, r.updated_at
  FROM reviews r JOIN people p ON p.id = r.reviewer_id
  WHERE p.role = 'editor' AND NOT EXISTS (SELECT 1 FROM decisions_new d WHERE d.id = r.id);

DROP TABLE decisions;
ALTER TABLE decisions_new RENAME TO decisions;
CREATE INDEX decisions_act ON decisions(act_id);
CREATE INDEX decisions_question ON decisions(question_id);
CREATE INDEX decisions_decided_by ON decisions(decided_by);
