-- Other names a person is known by: a nickname, a short form, another
-- spelling. A JSON array of strings, as the sync layer stores an array column.
-- The news search matches them as it does the name.
ALTER TABLE deciders ADD COLUMN other_names TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(other_names) AND json_type(other_names) = 'array');

-- The members of Congress whose seed data gives another name, so the search
-- finds them without the seed being replayed over rows editors have changed.
-- A database without these rows is left as it is.
UPDATE deciders SET other_names = '["Bernie Sanders"]' WHERE id = 'S000033' AND external_id = 'S000033';
UPDATE deciders SET other_names = '["Rick Crawford"]' WHERE id = 'C001087' AND external_id = 'C001087';
UPDATE deciders SET other_names = '["Chuck Fleischmann"]' WHERE id = 'F000459' AND external_id = 'F000459';
UPDATE deciders SET other_names = '["Hank Johnson"]' WHERE id = 'J000288' AND external_id = 'J000288';
UPDATE deciders SET other_names = '["Bobby Scott"]' WHERE id = 'S000185' AND external_id = 'S000185';
UPDATE deciders SET other_names = '["Buddy Carter"]' WHERE id = 'C001103' AND external_id = 'C001103';
UPDATE deciders SET other_names = '["Chuy García"]' WHERE id = 'G000586' AND external_id = 'G000586';
