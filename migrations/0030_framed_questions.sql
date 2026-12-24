-- A question's title becomes the thing it is about, and the app asks whether to
-- support it or whether to oppose it. A review or a set position says whether
-- someone is aligned with the question as it is asked, or against it.
--
-- The code deployed before this one still reads and writes `position` and
-- `implies_on_parent`, so both stay, and triggers copy each write of one name
-- to the other. A later migration drops the triggers, then those columns.

-- Set on a sub-question about something that goes against what its parent is
-- about. It is then asked with the other verb.
ALTER TABLE questions ADD COLUMN against_parent INTEGER NOT NULL DEFAULT 0 CHECK (against_parent IN (0, 1));

ALTER TABLE reviews ADD COLUMN alignment TEXT CHECK (alignment IN ('aligned', 'lean_aligned', 'mixed', 'against'));
UPDATE reviews SET alignment = json_extract('{"support":"aligned","lean_support":"lean_aligned","mixed":"mixed","lean_oppose":"lean_against","oppose":"against"}', '$.' || position);
CREATE TRIGGER reviews_alignment_on_insert AFTER INSERT ON reviews WHEN new.alignment IS NULL AND new.position IS NOT NULL
  BEGIN UPDATE reviews SET alignment = json_extract('{"support":"aligned","lean_support":"lean_aligned","mixed":"mixed","lean_oppose":"lean_against","oppose":"against"}', '$.' || new.position) WHERE id = new.id; END;
CREATE TRIGGER reviews_position_on_insert AFTER INSERT ON reviews WHEN new.position IS NULL AND new.alignment IS NOT NULL
  BEGIN UPDATE reviews SET position = json_extract('{"aligned":"support","lean_aligned":"lean_support","mixed":"mixed","lean_against":"lean_oppose","against":"oppose"}', '$.' || new.alignment) WHERE id = new.id; END;
CREATE TRIGGER reviews_alignment_on_update AFTER UPDATE OF position ON reviews WHEN new.position IS NOT old.position
  BEGIN UPDATE reviews SET alignment = json_extract('{"support":"aligned","lean_support":"lean_aligned","mixed":"mixed","lean_oppose":"lean_against","oppose":"against"}', '$.' || new.position) WHERE id = new.id; END;
CREATE TRIGGER reviews_position_on_update AFTER UPDATE OF alignment ON reviews WHEN new.alignment IS NOT old.alignment
  BEGIN UPDATE reviews SET position = json_extract('{"aligned":"support","lean_aligned":"lean_support","mixed":"mixed","lean_against":"lean_oppose","against":"oppose"}', '$.' || new.alignment) WHERE id = new.id; END;

-- A tab opened before the deploy still sends `position`, which party-db drops as
-- a column it no longer knows. Without this the review would be stored with a
-- weight and no direction.
CREATE TRIGGER reviews_need_a_direction BEFORE INSERT ON reviews WHEN new.weight IS NOT NULL AND new.alignment IS NULL AND new.position IS NULL
  BEGIN SELECT RAISE(ABORT, 'This review came without a direction. Reload the page and send it again.'); END;

-- Nothing points at set_positions, so it can be rebuilt, which lets a row be
-- written without `position`.
CREATE TABLE set_positions_new (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL REFERENCES questions(id),
  decider_id TEXT NOT NULL REFERENCES deciders(id),
  position TEXT CHECK (position IN ('support', 'lean_support', 'mixed', 'lean_oppose', 'oppose')),
  alignment TEXT CHECK (alignment IN ('aligned', 'lean_aligned', 'mixed', 'lean_against', 'against')),
  reason TEXT NOT NULL,
  set_at TEXT NOT NULL,
  UNIQUE (question_id, decider_id),
  CHECK (position IS NOT NULL OR alignment IS NOT NULL)
);
INSERT INTO set_positions_new (id, question_id, decider_id, position, alignment, reason, set_at)
  SELECT id, question_id, decider_id, position, json_extract('{"support":"aligned","lean_support":"lean_aligned","mixed":"mixed","lean_oppose":"lean_against","oppose":"against"}', '$.' || position), reason, set_at FROM set_positions;
DROP TABLE set_positions;
ALTER TABLE set_positions_new RENAME TO set_positions;
CREATE TRIGGER set_positions_alignment_on_insert AFTER INSERT ON set_positions WHEN new.alignment IS NULL AND new.position IS NOT NULL
  BEGIN UPDATE set_positions SET alignment = json_extract('{"support":"aligned","lean_support":"lean_aligned","mixed":"mixed","lean_oppose":"lean_against","oppose":"against"}', '$.' || new.position) WHERE id = new.id; END;
CREATE TRIGGER set_positions_position_on_insert AFTER INSERT ON set_positions WHEN new.position IS NULL AND new.alignment IS NOT NULL
  BEGIN UPDATE set_positions SET position = json_extract('{"aligned":"support","lean_aligned":"lean_support","mixed":"mixed","lean_against":"lean_oppose","against":"oppose"}', '$.' || new.alignment) WHERE id = new.id; END;
CREATE TRIGGER set_positions_alignment_on_update AFTER UPDATE OF position ON set_positions WHEN new.position IS NOT old.position
  BEGIN UPDATE set_positions SET alignment = json_extract('{"support":"aligned","lean_support":"lean_aligned","mixed":"mixed","lean_oppose":"lean_against","oppose":"against"}', '$.' || new.position) WHERE id = new.id; END;
CREATE TRIGGER set_positions_position_on_update AFTER UPDATE OF alignment ON set_positions WHEN new.alignment IS NOT old.alignment
  BEGIN UPDATE set_positions SET position = json_extract('{"aligned":"support","lean_aligned":"lean_support","mixed":"mixed","lean_against":"lean_oppose","against":"oppose"}', '$.' || new.alignment) WHERE id = new.id; END;

-- Titles that can be told by how they start, an editor's own included. No review
-- changes: each already answers the question as it is asked, and a title that
-- asked whether to oppose something keeps asking that through the new column.
UPDATE questions SET title = rtrim(substr(title, 17), '? ') WHERE title LIKE 'Do they support _%';
UPDATE questions SET title = rtrim(substr(title, 23), '? ') WHERE title LIKE 'Have they cosponsored _%';
UPDATE questions SET title = rtrim(substr(title, 24), '? ') WHERE title LIKE 'Have they signed on to _%';
UPDATE questions SET title = rtrim(substr(title, 24), '? ') WHERE title LIKE 'Has the state ratified _%';
UPDATE questions SET title = rtrim(substr(title, 20), '? ') WHERE title LIKE 'Whether to support _%';
UPDATE questions SET title = rtrim(substr(title, 19), '? '), against_parent = 1 WHERE title LIKE 'Whether to oppose _%' AND parent_id IS NOT NULL;
UPDATE questions SET description = replace(description, ' A yes here means opposing the amendment.', '') WHERE id = 'ka-tank-buffer-amendment';
-- The seed's other titles, each only while it is still as the seed wrote it.
UPDATE questions SET title = 'a committee markup of S. 1506' WHERE id = 'm4a-s1506-markup' AND title = 'Will they commit to a markup?';
UPDATE questions SET title = 'waiving Alderney ferry fares while the service is reduced' WHERE id = 'halifax-ferry-fares' AND title = 'Should Alderney ferry fares be waived while the service is reduced?';
UPDATE questions SET title = 'protecting common lands, forests, and lakes, and their traditional uses by local people' WHERE id = 'ka-commons' AND title = 'Whether to protect common lands, forests, and lakes, and their traditional uses by local people';
UPDATE questions SET title = 'a buffer zone for quarries of 1 km around reserved forests' WHERE id = 'ka-quarry-buffer' AND title = 'Whether to widen the buffer zone for quarries to 1 km around reserved forests';
UPDATE questions SET title = 'eco-sensitive zone status for the Durgadahalli forest' WHERE id = 'ka-durgadahalli-esz' AND title = 'Whether to grant eco-sensitive zone status to the Durgadahalli forest';
UPDATE questions SET title = 'a fare-free harbor ferry' WHERE id = 'free-ferry' AND title = 'Should the harbor ferry be free to ride?';
UPDATE questions SET title = 'publishing the fiscal note before the vote' WHERE id = 'free-ferry-fiscal-note' AND title = 'Will she publish the fiscal note before the vote?';
UPDATE questions SET title = 'the pledge not to take cruise line money' WHERE id = 'no-cruise-money' AND title = 'Have they pledged not to take cruise line money?';
UPDATE questions SET title = 'a ferry that is free for city card holders only' WHERE id = 'free-ferry-card' AND title = 'Should the ferry be free for city card holders only?';
UPDATE questions SET title = 'keeping the cruise ship berth fee' WHERE id = 'berth-fee' AND title = 'Should the cruise ship berth fee stay?';
