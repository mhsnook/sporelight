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

DROP TABLE decisions;
ALTER TABLE decisions_new RENAME TO decisions;
CREATE INDEX decisions_act ON decisions(act_id);
CREATE INDEX decisions_question ON decisions(question_id);
CREATE INDEX decisions_decided_by ON decisions(decided_by);
