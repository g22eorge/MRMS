-- Who a quotation or invoice is credited to on targets and Reports.
-- Nullable and additive: existing rows keep null and are credited to their
-- creator, so nothing is backfilled.
ALTER TABLE "Invoice" ADD COLUMN "salesPersonId" TEXT;
ALTER TABLE "Quotation" ADD COLUMN "salesPersonId" TEXT;

CREATE INDEX "Invoice_orgId_salesPersonId_idx" ON "Invoice"("orgId", "salesPersonId");

ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_salesPersonId_fkey" FOREIGN KEY ("salesPersonId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_salesPersonId_fkey" FOREIGN KEY ("salesPersonId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
