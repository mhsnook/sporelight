-- An editor's decision on what an act shows on a question. It stands over the
-- reviews of that pair and does not change when its author's role does. Rows
-- are added and never changed: the newest on a pair stands. position and weight
-- are both null when the editor decided the act says nothing on the question.
CREATE TABLE decisions (
  id TEXT PRIMARY KEY,
  act_id TEXT NOT NULL REFERENCES acts(id),
  question_id TEXT NOT NULL REFERENCES questions(id),
  position TEXT CHECK (position IN ('support', 'lean_support', 'mixed', 'oppose')),
  weight TEXT CHECK (weight IN ('presumed', 'passing', 'clear', 'concrete')),
  decided_by TEXT NOT NULL REFERENCES people(id),
  decided_at TEXT NOT NULL,
  CHECK ((position IS NULL) = (weight IS NULL))
);
CREATE INDEX decisions_act ON decisions(act_id);
CREATE INDEX decisions_question ON decisions(question_id);
CREATE INDEX decisions_decided_by ON decisions(decided_by);

-- Until now an editor's decision was their review, told apart by their role on
-- the day it was read. Every review by someone who is an editor today becomes a
-- decision with the same id. The review rows stay, because code deployed before
-- this migration still reads them; code that reads decisions leaves out a
-- review whose id a decision has.
INSERT INTO decisions (id, act_id, question_id, position, weight, decided_by, decided_at)
  SELECT r.id, r.act_id, r.question_id,
    CASE WHEN r.weight IS NULL THEN NULL ELSE r.position END,
    CASE WHEN r.position IS NULL THEN NULL ELSE r.weight END,
    r.reviewer_id, r.updated_at
  FROM reviews r JOIN people p ON p.id = r.reviewer_id
  WHERE p.role = 'editor';
