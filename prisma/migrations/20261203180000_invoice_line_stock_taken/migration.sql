-- An invoice line names a part either because the invoice sold it off the
-- shelf or only to record what the line is for (a converted quotation, a
-- repair job). Void and edit could not tell the two apart and put stock back
-- for both (issue #24). This column records what each line actually took.
--
-- Additive: one new column, default zero. Existing lines are marked from the
-- stock ledger: a part line took stock when the ledger holds the movement the
-- invoice pages write for it. Lines with no such movement stay at zero, so
-- voiding them returns nothing. No row is deleted and no stock is moved.
ALTER TABLE "InvoiceLine" ADD COLUMN "stockTakenQty" DECIMAL(18,3) NOT NULL DEFAULT 0;

DO $$
DECLARE marked_lines bigint; part_lines bigint;
BEGIN
  WITH marked AS (
    UPDATE "InvoiceLine" l
    SET "stockTakenQty" = abs(l.quantity) * coalesce(l."saleUomFactor", 1)
    FROM "Invoice" i
    WHERE i.id = l."invoiceId"
      AND i.status <> 'VOID'
      AND l."sourceType" = 'Part'
      AND l."sourceId" IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "PartStockTransaction" t
        WHERE t."orgId" = l."orgId" AND t."partId" = l."sourceId" AND t.type = 'OUT'
          AND (starts_with(t.reason, 'Invoice ' || i."invoiceNumber" || ':')
            OR starts_with(t.reason, 'Invoice edited (' || i."invoiceNumber" || '):'))
      )
    RETURNING 1
  ) SELECT count(*) INTO marked_lines FROM marked;
  SELECT count(*) INTO part_lines FROM "InvoiceLine" WHERE "sourceType" = 'Part' AND "sourceId" IS NOT NULL;
  RAISE NOTICE 'Invoice lines naming a part: %; marked as having taken stock: %', part_lines, marked_lines;
END $$;
