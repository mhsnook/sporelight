-- Who speaks for whom in a body, so a member with no record on a question can
-- be shown as presumed to stand where that speaker does. Nothing here says
-- where a member stands: that is worked out from the speaker's own record.

-- A named list of people in a body, such as the members for farming districts.
CREATE TABLE blocs (
  id TEXT PRIMARY KEY,
  body_id TEXT NOT NULL REFERENCES bodies(id),
  name TEXT NOT NULL,
  UNIQUE (body_id, name)
);

CREATE TABLE bloc_members (
  id TEXT PRIMARY KEY,
  bloc_id TEXT NOT NULL REFERENCES blocs(id),
  decider_id TEXT NOT NULL REFERENCES deciders(id),
  UNIQUE (bloc_id, decider_id)
);
CREATE INDEX bloc_members_decider ON bloc_members (decider_id);

-- Someone who speaks for a bloc, or for a party in a body. A party has no row
-- of its own: it is everyone whose role on a seat there has that affiliation.
CREATE TABLE group_speakers (
  id TEXT PRIMARY KEY,
  decider_id TEXT NOT NULL REFERENCES deciders(id),
  bloc_id TEXT REFERENCES blocs(id),
  body_id TEXT REFERENCES bodies(id),
  affiliation TEXT,
  CHECK ((bloc_id IS NOT NULL AND body_id IS NULL AND affiliation IS NULL) OR (bloc_id IS NULL AND body_id IS NOT NULL AND affiliation IS NOT NULL)),
  UNIQUE (bloc_id, decider_id),
  UNIQUE (body_id, affiliation, decider_id)
);
CREATE INDEX group_speakers_decider ON group_speakers (decider_id);
