-- ADR-012 groundwork: every branch-owned record gets a branch.
-- 1. Adds a nullable branchId to the record types that had none.
-- 2. Gives every business a main branch if it has none.
-- 3. Puts every existing record on a branch: its source's branch where it
--    has a source (an invoice follows its job, a payment its invoice or
--    sale), otherwise the business's main branch.
-- 4. Stops, changing nothing, if any record would be left without a branch.
-- No row is deleted and no existing branch value is overwritten.

-- AlterTable
ALTER TABLE "Complaint" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "CreditNote" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "DeliveryNote" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "ExpensePayment" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "GoodsReceived" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "PurchaseRequest" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "Quotation" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "Refund" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "RepairRequest" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "StockCount" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "StockTransfer" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "SupplierBill" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "SupplierPayment" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "WarrantyClaim" ADD COLUMN     "branchId" TEXT;

-- CreateIndex
CREATE INDEX "Complaint_orgId_branchId_idx" ON "Complaint"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "CreditNote_orgId_branchId_idx" ON "CreditNote"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "DeliveryNote_orgId_branchId_idx" ON "DeliveryNote"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "ExpensePayment_orgId_branchId_idx" ON "ExpensePayment"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "GoodsReceived_orgId_branchId_idx" ON "GoodsReceived"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "Invoice_orgId_branchId_idx" ON "Invoice"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "Payment_orgId_branchId_idx" ON "Payment"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_orgId_branchId_idx" ON "PurchaseOrder"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "PurchaseRequest_orgId_branchId_idx" ON "PurchaseRequest"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "Quotation_orgId_branchId_idx" ON "Quotation"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "Refund_orgId_branchId_idx" ON "Refund"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "RepairRequest_orgId_branchId_idx" ON "RepairRequest"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "StockCount_orgId_branchId_idx" ON "StockCount"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "StockTransfer_orgId_branchId_idx" ON "StockTransfer"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "SupplierBill_orgId_branchId_idx" ON "SupplierBill"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "SupplierPayment_orgId_branchId_idx" ON "SupplierPayment"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "WarrantyClaim_orgId_branchId_idx" ON "WarrantyClaim"("orgId", "branchId");

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryNote" ADD CONSTRAINT "DeliveryNote_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepairRequest" ADD CONSTRAINT "RepairRequest_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRequest" ADD CONSTRAINT "PurchaseRequest_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceived" ADD CONSTRAINT "GoodsReceived_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBill" ADD CONSTRAINT "SupplierBill_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCount" ADD CONSTRAINT "StockCount_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WarrantyClaim" ADD CONSTRAINT "WarrantyClaim_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTransfer" ADD CONSTRAINT "StockTransfer_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpensePayment" ADD CONSTRAINT "ExpensePayment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;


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
UPDATE "StockLocation" t SET "branchId" = m."id" FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "PurchaseRequest" t SET "branchId" = m."id" FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";
UPDATE "PurchaseOrder" t SET "branchId" = m."id" FROM "_main_branch" m WHERE t."branchId" IS NULL AND m."orgId" = t."orgId";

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

-- Stop if anything was missed.
DO $$
DECLARE t text; n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['Job','Sale','Lead','Expense','StockLocation','PurchaseRequest','PurchaseOrder','FieldVisit','Quotation','Invoice','Payment','Receipt','CreditNote','Refund','DeliveryNote','ExpensePayment','StockCount','StockTransfer','GoodsReceived','SupplierBill','SupplierPayment','Complaint','RepairRequest','WarrantyClaim']
  LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE "branchId" IS NULL', t) INTO n;
    IF n > 0 THEN RAISE EXCEPTION 'branch backfill: % rows of % have no branch', n, t; END IF;
  END LOOP;
END $$;
