-- What editors choose about the news reader on /news/reader, in one row.
-- frequency is how often the scheduled search runs: hourly, six_hourly,
-- twice_daily, daily or asked (only when an editor starts it). Daily is what
-- the site did before this table. A value the code does not know reads as
-- daily, so the column has no CHECK to change with the list. name_near_quote
-- is whether a quote is kept only when its speaker is named near it.
-- A table of its own rather than columns on site: party-db sends every column
-- of a synced table to every browser and lets the sync room write it, and
-- these are written only through the Worker's route.
CREATE TABLE reader_settings (
  id TEXT PRIMARY KEY CHECK (id = 'reader'),
  frequency TEXT NOT NULL DEFAULT 'daily',
  name_near_quote INTEGER NOT NULL DEFAULT 0
);

INSERT INTO reader_settings (id) VALUES ('reader');
