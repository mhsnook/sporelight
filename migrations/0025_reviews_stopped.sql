-- When an editor deactivates someone and chooses that their reviews stop
-- counting, this is the time they stopped: reviews they had written by then do
-- not count, and while they stay deactivated none of theirs do. Reactivating
-- them can clear it. The public copy beside role and deactivated_at, kept by the
-- Worker; browsers read it to work out what each act reads as.
ALTER TABLE people ADD COLUMN reviews_stopped_at TEXT;
