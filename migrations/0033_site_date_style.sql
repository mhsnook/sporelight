-- How the site writes dates: day_first (31-08-2025), month_first (08/31/2025)
-- or year_first (2025-08-31). Month first is what the site used before this
-- column, and editors change it on /admin. A value the code does not know
-- reads as month first, so the column has no CHECK to change with the list.
ALTER TABLE site ADD COLUMN date_style TEXT NOT NULL DEFAULT 'month_first';
