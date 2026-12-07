-- ADR-012, last step: every branch-owned record must have a branch.
-- 20261207090000_branch_on_every_record backfilled the column; this one
-- repeats that backfill for anything written since (and for CashierShift,
-- which it did not cover), then makes the column required.
--
-- 1. Gives every business a main branch if it has none (same ids and rules
--    as the earlier migration and lib/branches/scope.ts ensureMainBranch).
-- 2. Puts every record with no branch on its source's branch, else the main
--    branch.
-- 3. Stops, changing nothing, if any record is still without a branch, or
--    points at a branch that does not exist or belongs to another business.
-- 4. Makes "branchId" NOT NULL. The foreign keys were ON DELETE SET NULL,
--    which a NOT NULL column cannot honour, so they become ON DELETE RESTRICT:
--    a branch that still has records cannot be deleted.
--
-- Left optional on purpose: User (staff with no branch see everything),
-- StockLocation (a location may be business-wide) and SalesTarget
-- (whole-business and department targets have no branch).
-- No row is deleted and no existing branch value is overwritten.

-- A business with branches but no main one: the oldest becomes main.
UPDATE "Branch" b SET "isDefault" = true
WHERE NOT EXISTS (SELECT 1 FROM "Branch" d WHERE d."orgId" = b."orgId" AND d."isDefault")
  AND b."id" = (SELECT o."id" FROM "Branch" o WHERE o."orgId" = b."orgId" ORDER BY o."createdAt", o."id" LIMIT 1);

-- A business with no branch at all gets one.
INSERT INTO "Branch" ("id", "orgId", "name", "isDefault", "isActive", "createdAt", "updatedAt")
SELECT 'main_' || o."id", o."id", 'Main branch', true, true, now(), now()
FROM "Organization" o
WHERE NOT EXISTS (SELECT 1 FROM "Branch" b WHERE b."orgId" = o."id");

CREATE TEMP TABLE "_main_branch" ON COMMIT DROP AS
SELECT DISTINCT ON ("orgId") "orgId", "id" FROM "Branch" WHERE "isDefault" ORDER BY "orgId", "createdAt", "id";

-- Records with no source: the main branch.
UPDATE "Job" t SET "branchId" = m."id" FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "Sale" t SET "branchId" = m."id" FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "Lead" t SET "branchId" = m."id" FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "Expense" t SET "branchId" = m."id" FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "PurchaseRequest" t SET "branchId" = m."id" FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "PurchaseOrder" t SET "branchId" = m."id" FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "CashierShift" t SET "branchId" = m."id" FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";

-- Records that follow a source, falling back to the main branch.
UPDATE "FieldVisit" t SET "branchId" = COALESCE((SELECT j."branchId" FROM "Job" j WHERE j."id" = t."jobId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "Quotation" t SET "branchId" = COALESCE((SELECT j."branchId" FROM "Job" j WHERE j."id" = t."jobId"), (SELECT l."branchId" FROM "Lead" l WHERE l."id" = t."leadId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "Invoice" t SET "branchId" = COALESCE((SELECT j."branchId" FROM "Job" j WHERE j."id" = t."jobId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "Payment" t SET "branchId" = COALESCE((SELECT i."branchId" FROM "Invoice" i WHERE i."id" = t."invoiceId"), (SELECT s."branchId" FROM "Sale" s WHERE s."id" = t."saleId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "Receipt" t SET "branchId" = COALESCE((SELECT p."branchId" FROM "Payment" p WHERE p."id" = t."paymentId"), (SELECT i."branchId" FROM "Invoice" i WHERE i."id" = t."invoiceId"), (SELECT s."branchId" FROM "Sale" s WHERE s."id" = t."saleId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "CreditNote" t SET "branchId" = COALESCE((SELECT i."branchId" FROM "Invoice" i WHERE i."id" = t."invoiceId"), (SELECT s."branchId" FROM "Sale" s WHERE s."id" = t."saleId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "Refund" t SET "branchId" = COALESCE((SELECT c."branchId" FROM "CreditNote" c WHERE c."id" = t."creditNoteId"), (SELECT i."branchId" FROM "Invoice" i WHERE i."id" = t."invoiceId"), (SELECT s."branchId" FROM "Sale" s WHERE s."id" = t."saleId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "DeliveryNote" t SET "branchId" = COALESCE((SELECT i."branchId" FROM "Invoice" i WHERE i."id" = t."invoiceId"), (SELECT s."branchId" FROM "Sale" s WHERE s."id" = t."saleId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "ExpensePayment" t SET "branchId" = COALESCE((SELECT e."branchId" FROM "Expense" e WHERE e."id" = t."expenseId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "StockCount" t SET "branchId" = COALESCE((SELECT l."branchId" FROM "StockLocation" l WHERE l."id" = t."locationId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "StockTransfer" t SET "branchId" = COALESCE((SELECT l."branchId" FROM "StockLocation" l WHERE l."id" = t."fromLocationId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "GoodsReceived" t SET "branchId" = COALESCE((SELECT l."branchId" FROM "StockLocation" l WHERE l."id" = t."locationId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "SupplierBill" t SET "branchId" = COALESCE((SELECT g."branchId" FROM "GoodsReceived" g WHERE g."id" = t."grnId"), (SELECT o."branchId" FROM "PurchaseOrder" o WHERE o."id" = t."poId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "SupplierPayment" t SET "branchId" = COALESCE((SELECT b."branchId" FROM "SupplierBill" b WHERE b."id" = t."billId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "Complaint" t SET "branchId" = COALESCE((SELECT j."branchId" FROM "Job" j WHERE j."id" = t."jobId"), (SELECT s."branchId" FROM "Sale" s WHERE s."id" = t."saleId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "RepairRequest" t SET "branchId" = COALESCE((SELECT j."branchId" FROM "Job" j WHERE j."id" = t."linkedJobId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "WarrantyClaim" t SET "branchId" = COALESCE((SELECT j."branchId" FROM "Job" j WHERE j."id" = t."originalJobId"), m."id")
FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";

-- Stop, changing nothing, if any record has no branch, a branch that does not
-- exist (CashierShift has no foreign key), or a branch of another business.
DO $$
DECLARE
  t text;
  missing bigint;
  wrong bigint;
  left_over text := '';
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'Job','Invoice','Payment','Refund','CreditNote','Sale','DeliveryNote','RepairRequest',
    'PurchaseRequest','PurchaseOrder','GoodsReceived','SupplierBill','SupplierPayment','StockCount',
    'WarrantyClaim','StockTransfer','Expense','ExpensePayment','Receipt','CashierShift','Complaint',
    'Lead','Quotation','FieldVisit'
  ] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE "branchId" IS NULL', t) INTO missing;
    EXECUTE format(
      'SELECT count(*) FROM public.%I r LEFT JOIN public."Branch" b ON b."id" = r."branchId" '
      'WHERE r."branchId" IS NOT NULL AND (b."id" IS NULL OR b."orgId" <> r."orgId")', t) INTO wrong;
    IF missing > 0 THEN
      left_over := left_over || format(' %s (%s with no branch)', t, missing);
    END IF;
    IF wrong > 0 THEN
      left_over := left_over || format(' %s (%s on a missing or other business''s branch)', t, wrong);
    END IF;
  END LOOP;
  IF left_over <> '' THEN
    RAISE EXCEPTION 'Records without a branch of their own business remain:%', left_over;
  END IF;
END $$;

-- SET NULL cannot apply to a required column: deleting a branch that still
-- has records is refused instead.
ALTER TABLE "Job" DROP CONSTRAINT "Job_branchId_fkey";
ALTER TABLE "Invoice" DROP CONSTRAINT "Invoice_branchId_fkey";
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_branchId_fkey";
ALTER TABLE "Refund" DROP CONSTRAINT "Refund_branchId_fkey";
ALTER TABLE "CreditNote" DROP CONSTRAINT "CreditNote_branchId_fkey";
ALTER TABLE "Sale" DROP CONSTRAINT "Sale_branchId_fkey";
ALTER TABLE "DeliveryNote" DROP CONSTRAINT "DeliveryNote_branchId_fkey";
ALTER TABLE "RepairRequest" DROP CONSTRAINT "RepairRequest_branchId_fkey";
ALTER TABLE "PurchaseRequest" DROP CONSTRAINT "PurchaseRequest_branchId_fkey";
ALTER TABLE "PurchaseOrder" DROP CONSTRAINT "PurchaseOrder_branchId_fkey";
ALTER TABLE "GoodsReceived" DROP CONSTRAINT "GoodsReceived_branchId_fkey";
ALTER TABLE "SupplierBill" DROP CONSTRAINT "SupplierBill_branchId_fkey";
ALTER TABLE "SupplierPayment" DROP CONSTRAINT "SupplierPayment_branchId_fkey";
ALTER TABLE "StockCount" DROP CONSTRAINT "StockCount_branchId_fkey";
ALTER TABLE "WarrantyClaim" DROP CONSTRAINT "WarrantyClaim_branchId_fkey";
ALTER TABLE "StockTransfer" DROP CONSTRAINT "StockTransfer_branchId_fkey";
ALTER TABLE "Expense" DROP CONSTRAINT "Expense_branchId_fkey";
ALTER TABLE "ExpensePayment" DROP CONSTRAINT "ExpensePayment_branchId_fkey";
ALTER TABLE "Receipt" DROP CONSTRAINT "Receipt_branchId_fkey";
ALTER TABLE "Complaint" DROP CONSTRAINT "Complaint_branchId_fkey";
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_branchId_fkey";
ALTER TABLE "Quotation" DROP CONSTRAINT "Quotation_branchId_fkey";
ALTER TABLE "FieldVisit" DROP CONSTRAINT "FieldVisit_branchId_fkey";

-- AlterTable
ALTER TABLE "Job" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "Invoice" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "Payment" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "Refund" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "CreditNote" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "Sale" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "DeliveryNote" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "RepairRequest" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "PurchaseRequest" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "PurchaseOrder" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "GoodsReceived" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "SupplierBill" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "SupplierPayment" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "StockCount" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "WarrantyClaim" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "StockTransfer" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "Expense" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "ExpensePayment" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "Receipt" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "CashierShift" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "Complaint" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "Lead" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "Quotation" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "FieldVisit" ALTER COLUMN "branchId" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DeliveryNote" ADD CONSTRAINT "DeliveryNote_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RepairRequest" ADD CONSTRAINT "RepairRequest_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseRequest" ADD CONSTRAINT "PurchaseRequest_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GoodsReceived" ADD CONSTRAINT "GoodsReceived_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierBill" ADD CONSTRAINT "SupplierBill_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockCount" ADD CONSTRAINT "StockCount_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WarrantyClaim" ADD CONSTRAINT "WarrantyClaim_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockTransfer" ADD CONSTRAINT "StockTransfer_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ExpensePayment" ADD CONSTRAINT "ExpensePayment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FieldVisit" ADD CONSTRAINT "FieldVisit_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
