-- The colour an editor chose for a party in a body, for the seat charts. A
-- party has no row of its own, so it is named as `roles.affiliation` spells it.
-- A party with no row here is given a colour by the page.
CREATE TABLE party_colors (
  id TEXT PRIMARY KEY,
  body_id TEXT NOT NULL REFERENCES bodies(id),
  affiliation TEXT NOT NULL,
  -- Pages put this in a style, and the sync room does not check what an editor writes.
  color TEXT NOT NULL CHECK (color GLOB '#[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]'),
  UNIQUE (body_id, affiliation)
);
