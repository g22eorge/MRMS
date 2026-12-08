-- Campaigns belong to a branch (owner 2026-12-08, ADR-012).
-- 1. Adds a nullable branchId.
-- 2. Puts each campaign on its maker's branch where the maker has one of the
--    same business, otherwise on the business's main branch.
-- 3. Stops, changing nothing, if any campaign would be left without a branch
--    of its own business; then makes the column required.
-- No row is deleted.

ALTER TABLE "Campaign" ADD COLUMN "branchId" TEXT;

-- A business with campaigns and no main branch gets one, as before.
UPDATE "Branch" b SET "isDefault" = true
WHERE NOT EXISTS (SELECT 1 FROM "Branch" d WHERE d."orgId" = b."orgId" AND d."isDefault")
  AND b."id" = (SELECT o."id" FROM "Branch" o WHERE o."orgId" = b."orgId" ORDER BY o."createdAt", o."id" LIMIT 1);
INSERT INTO "Branch" ("id", "orgId", "name", "isDefault", "isActive", "createdAt", "updatedAt")
SELECT DISTINCT 'main_' || c."orgId", c."orgId", 'Main branch', true, true, now(), now()
FROM "Campaign" c
WHERE NOT EXISTS (SELECT 1 FROM "Branch" b WHERE b."orgId" = c."orgId");

UPDATE "Campaign" c SET "branchId" = COALESCE(
  (SELECT b."id" FROM "User" u JOIN "Branch" b ON b."id" = u."branchId" AND b."orgId" = c."orgId" WHERE u."id" = c."createdById"),
  (SELECT m."id" FROM "Branch" m WHERE m."orgId" = c."orgId" AND m."isDefault" ORDER BY m."createdAt", m."id" LIMIT 1)
)
WHERE c."branchId" IS NULL;

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM "Campaign" c
  WHERE c."branchId" IS NULL
     OR NOT EXISTS (SELECT 1 FROM "Branch" b WHERE b."id" = c."branchId" AND b."orgId" = c."orgId");
  IF n > 0 THEN RAISE EXCEPTION 'campaign branch backfill: % campaigns have no branch of their own business', n; END IF;
END $$;

ALTER TABLE "Campaign" ALTER COLUMN "branchId" SET NOT NULL;

CREATE INDEX "Campaign_orgId_branchId_idx" ON "Campaign"("orgId", "branchId");

ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
