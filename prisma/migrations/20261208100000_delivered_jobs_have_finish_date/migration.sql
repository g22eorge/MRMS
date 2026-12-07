-- Delivered counts as finished, like Completed (owner decision 2026-12-07).
-- Jobs delivered before that had no finish date, so every "finished in this
-- period" figure missed them. Give each its delivery date. Adds a value where
-- there was none; changes and removes nothing else.
UPDATE "Job"
SET "completedAt" = "deliveredAt"
WHERE "status" = 'DELIVERED' AND "completedAt" IS NULL AND "deliveredAt" IS NOT NULL;
