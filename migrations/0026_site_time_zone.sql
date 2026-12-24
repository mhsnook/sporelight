-- Site-wide settings, in one row. time_zone is the IANA zone whose midnight
-- turns the site's day over: who holds a seat, whether a question has closed,
-- and the default dates on forms. It starts as UTC, which is what the site
-- used before this table, and editors change it on /admin.
CREATE TABLE site (
  id TEXT PRIMARY KEY CHECK (id = 'site'),
  time_zone TEXT NOT NULL DEFAULT 'UTC'
);

INSERT INTO site (id) VALUES ('site');
