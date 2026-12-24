-- The questions a bloc speaks on. A bloc with no rows here speaks on every
-- question put to its body. A question listed here covers the ones under it.
CREATE TABLE bloc_questions (
  id TEXT PRIMARY KEY,
  bloc_id TEXT NOT NULL REFERENCES blocs(id),
  question_id TEXT NOT NULL REFERENCES questions(id),
  UNIQUE (bloc_id, question_id)
);
CREATE INDEX bloc_questions_question ON bloc_questions (question_id);
