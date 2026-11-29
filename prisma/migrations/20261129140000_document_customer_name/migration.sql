-- Name printed as the customer on an invoice or quotation, set by an admin
-- without changing the linked client, lines or totals. Existing documents keep
-- printing the client's own name (NULL).
ALTER TABLE "Invoice" ADD COLUMN "customerName" TEXT;
ALTER TABLE "Quotation" ADD COLUMN "customerName" TEXT;
