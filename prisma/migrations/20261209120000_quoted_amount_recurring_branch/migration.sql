-- Review findings 68 and 69 (owner 2026-12-08).
--
-- 68: a repair quotation keeps what it quoted. Two nullable columns on Job;
--     quotations issued before this have none and keep printing the bill.
-- 69: recurring invoices and expenses belong to a branch, and recurring
--     invoices carry a VAT switch. Existing templates go on their maker's
--     branch where the maker has one of the same business, otherwise on the
--     main branch, and keep no VAT, as they were raised until now. The
--     migration stops, changing nothing, if any would be left without a branch
--     of its own business. No row is deleted. (Development copy: none exist.)

ALTER TABLE "Job" ADD COLUMN "quotedAmount" DECIMAL(18,2);
ALTER TABLE "Job" ADD COLUMN "quotedVatApplicable" BOOLEAN;

ALTER TABLE "RecurringInvoice" ADD COLUMN "branchId" TEXT;
ALTER TABLE "RecurringInvoice" ADD COLUMN "vatApplicable" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "RecurringExpense" ADD COLUMN "branchId" TEXT;

-- A business with templates and no main branch gets one, as before.
UPDATE "Branch" b SET "isDefault" = true
WHERE NOT EXISTS (SELECT 1 FROM "Branch" d WHERE d."orgId" = b."orgId" AND d."isDefault")
  AND b."id" = (SELECT o."id" FROM "Branch" o WHERE o."orgId" = b."orgId" ORDER BY o."createdAt", o."id" LIMIT 1);
INSERT INTO "Branch" ("id", "orgId", "name", "isDefault", "isActive", "createdAt", "updatedAt")
SELECT DISTINCT 'main_' || t."orgId", t."orgId", 'Main branch', true, true, now(), now()
FROM (SELECT "orgId" FROM "RecurringInvoice" UNION SELECT "orgId" FROM "RecurringExpense") t
WHERE NOT EXISTS (SELECT 1 FROM "Branch" b WHERE b."orgId" = t."orgId");

UPDATE "RecurringInvoice" r SET "branchId" = COALESCE(
  (SELECT b."id" FROM "User" u JOIN "Branch" b ON b."id" = u."branchId" AND b."orgId" = r."orgId" WHERE u."id" = r."createdById"),
  (SELECT m."id" FROM "Branch" m WHERE m."orgId" = r."orgId" AND m."isDefault" ORDER BY m."createdAt", m."id" LIMIT 1)
)
WHERE r."branchId" IS NULL;

UPDATE "RecurringExpense" r SET "branchId" = COALESCE(
  (SELECT b."id" FROM "User" u JOIN "Branch" b ON b."id" = u."branchId" AND b."orgId" = r."orgId" WHERE u."id" = r."createdById"),
  (SELECT m."id" FROM "Branch" m WHERE m."orgId" = r."orgId" AND m."isDefault" ORDER BY m."createdAt", m."id" LIMIT 1)
)
WHERE r."branchId" IS NULL;

DO $$
DECLARE n integer;
BEGIN
  SELECT
    (SELECT count(*) FROM "RecurringInvoice" r WHERE r."branchId" IS NULL
       OR NOT EXISTS (SELECT 1 FROM "Branch" b WHERE b."id" = r."branchId" AND b."orgId" = r."orgId"))
  + (SELECT count(*) FROM "RecurringExpense" r WHERE r."branchId" IS NULL
       OR NOT EXISTS (SELECT 1 FROM "Branch" b WHERE b."id" = r."branchId" AND b."orgId" = r."orgId"))
  INTO n;
  IF n > 0 THEN RAISE EXCEPTION 'recurring branch backfill: % templates have no branch of their own business', n; END IF;
END $$;

ALTER TABLE "RecurringInvoice" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "RecurringExpense" ALTER COLUMN "branchId" SET NOT NULL;

CREATE INDEX "RecurringInvoice_orgId_branchId_idx" ON "RecurringInvoice"("orgId", "branchId");
CREATE INDEX "RecurringExpense_orgId_branchId_idx" ON "RecurringExpense"("orgId", "branchId");

ALTER TABLE "RecurringInvoice" ADD CONSTRAINT "RecurringInvoice_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
