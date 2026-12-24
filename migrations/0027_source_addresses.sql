-- Other addresses known for a source. `sources.url` is a source's canonical
-- address, in the form `sourceAddress` in shared/schema.ts gives; a page that
-- names a different address for itself (`rel="canonical"`) is stored under
-- that one, and the address it was found at is kept here so a later result
-- under either finds the same source.
--
-- No row in `sources` is changed here. Stored addresses are brought to the new
-- form by the Worker (`Tracker.readdressSources`), because the form is defined
-- by the platform's URL parser and cannot be restated in SQL without a second
-- definition that could disagree with it.
--
-- A row here whose url is also the url of a different source says the two
-- sources are one page and have not been merged:
--   SELECT a.url, a.source_id AS keep, s.id AS duplicate
--   FROM source_addresses a JOIN sources s ON s.url = a.url AND s.id <> a.source_id;
CREATE TABLE source_addresses (
  url TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE INDEX source_addresses_source ON source_addresses (source_id);
