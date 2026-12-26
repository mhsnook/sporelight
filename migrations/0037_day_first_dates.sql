-- Dates are written day first (31-08-2025) unless editors choose another style
-- on /admin. The row on file holds month first only because 0033 put it there:
-- no one had chosen a style. SQLite cannot change a column's default, and
-- nothing points at site, so the table is rebuilt with the row it holds.
CREATE TABLE site_new (
  id TEXT PRIMARY KEY CHECK (id = 'site'),
  time_zone TEXT NOT NULL DEFAULT 'UTC',
  date_style TEXT NOT NULL DEFAULT 'day_first'
);
INSERT INTO site_new (id, time_zone, date_style)
  SELECT id, time_zone, CASE date_style WHEN 'month_first' THEN 'day_first' ELSE date_style END FROM site;

DROP TABLE site;
ALTER TABLE site_new RENAME TO site;
