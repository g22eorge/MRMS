-- A person, team or branch can hold more than one target.
--
-- The old rule allowed one target per business, person and "period", but the
-- Targets page stores the kind of period there (MONTHLY, QUARTERLY, ANNUAL)
-- and the month, quarter or year itself in periodLabel. So a person's second
-- month, or a second measure in the same month, was refused.
--
-- The new rule is what the page means: one target per business, owner (whole
-- business, person, team or branch), kind of period, period and measure.
--
-- The index is written by hand and is not declared in schema.prisma, because
-- it needs two things Prisma's @@unique cannot say (Prisma does not see a
-- partial index, so it reports no drift and will not try to drop it):
--   * NULLS NOT DISTINCT: every target has empty columns (a person's target
--     has no team and no branch; a whole-business target has none of the
--     three), and Postgres otherwise treats each empty value as different
--     from every other, which would let any target be saved twice.
--   * the WHERE: a target whose person, team or branch has been removed keeps
--     its row with that column emptied (ON DELETE SET NULL). Those are left
--     out, so removing two teams that each had a December target cannot fail
--     on this index.
--
-- Stops, changing nothing, if existing targets already break the new rule.

DO $$
DECLARE
  clashes INTEGER;
BEGIN
  SELECT count(*) INTO clashes FROM (
    SELECT 1 FROM "SalesTarget"
     WHERE "entityType" = 'COMPANY'
        OR ("entityType" IN ('USER', 'INDIVIDUAL') AND "userId" IS NOT NULL)
        OR ("entityType" = 'DEPARTMENT' AND "departmentId" IS NOT NULL)
        OR ("entityType" = 'BRANCH' AND "branchId" IS NOT NULL)
     GROUP BY "orgId", "entityType", "userId", "departmentId", "branchId", "metric", "period", "periodLabel"
    HAVING count(*) > 1
  ) d;
  IF clashes > 0 THEN
    RAISE EXCEPTION 'Sales targets: % set(s) of targets share one business, owner, period and measure. Remove the duplicates first. Nothing was changed.', clashes;
  END IF;
END $$;

-- DropIndex
DROP INDEX "SalesTarget_orgId_userId_period_key";

-- CreateIndex
CREATE UNIQUE INDEX "SalesTarget_owner_metric_period_key"
  ON "SalesTarget"("orgId", "entityType", "userId", "departmentId", "branchId", "metric", "period", "periodLabel")
  NULLS NOT DISTINCT
  WHERE "entityType" = 'COMPANY'
     OR ("entityType" IN ('USER', 'INDIVIDUAL') AND "userId" IS NOT NULL)
     OR ("entityType" = 'DEPARTMENT' AND "departmentId" IS NOT NULL)
     OR ("entityType" = 'BRANCH' AND "branchId" IS NOT NULL);
