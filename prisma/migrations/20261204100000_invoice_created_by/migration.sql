-- Who raised an invoice. Adding only: a new optional column, an index and a
-- link to the user that is cleared (not followed) if the user is deleted.
-- No existing row is changed except the backfill below, which fills the new
-- column for invoices raised from a quotation with that quotation's author.
-- Invoices with no known author stay empty.
ALTER TABLE "Invoice" ADD COLUMN "createdById" TEXT;

UPDATE "Invoice" i
SET "createdById" = q."createdById"
FROM "Quotation" q
WHERE q."orgId" = i."orgId"
  AND q."convertedToInvoiceId" IS NOT NULL
  AND (q."convertedToInvoiceId" = i.id OR q."convertedToInvoiceId" = i."invoiceNumber");

CREATE INDEX "Invoice_orgId_createdById_idx" ON "Invoice"("orgId", "createdById");

ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
