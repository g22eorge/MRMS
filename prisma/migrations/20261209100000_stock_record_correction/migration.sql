-- Review finding 58 (owner 2026-12-08): old stock adjustments were saved as
-- additions when they set a count, and some stock was entered with no movement
-- at all, so a part's stock record no longer adds up to its quantity on hand.
-- One adjustment per such part closes the gap. Quantities on hand are not
-- changed; only the record is completed. On the development copy this is 17
-- parts of org_eis_01, -40,673 units in all.
--
-- Checked first: a part whose gap is not a whole number (a fraction left by a
-- unit conversion rather than a missing entry) stops the migration, so
-- nothing is guessed.
DO $$
DECLARE
  odd integer;
BEGIN
  WITH ledger AS (
    SELECT "partId",
           SUM(CASE type WHEN 'IN' THEN quantity WHEN 'OUT' THEN -quantity ELSE quantity END) AS total
    FROM "PartStockTransaction" GROUP BY "partId"
  )
  SELECT COUNT(*) INTO odd
  FROM "Part" p LEFT JOIN ledger l ON l."partId" = p.id
  WHERE ABS(p."qtyOnHand" - COALESCE(l.total, 0)) > 0.0005
    AND (p."qtyOnHand" - COALESCE(l.total, 0)) <> ROUND(p."qtyOnHand" - COALESCE(l.total, 0));
  IF odd > 0 THEN
    RAISE EXCEPTION 'stock_record_correction: % part(s) differ by a fraction; check them by hand before correcting', odd;
  END IF;
END $$;

WITH ledger AS (
  SELECT "partId",
         SUM(CASE type WHEN 'IN' THEN quantity WHEN 'OUT' THEN -quantity ELSE quantity END) AS total
  FROM "PartStockTransaction" GROUP BY "partId"
)
INSERT INTO "PartStockTransaction" (id, "partId", "orgId", type, quantity, reason, "createdAt")
SELECT 'fix58_' || md5(p.id || clock_timestamp()::text),
       p.id,
       p."orgId",
       'ADJUST',
       p."qtyOnHand" - COALESCE(l.total, 0),
       'Record correction: earlier movements did not add up to the quantity on hand (review finding 58). Quantity unchanged.',
       NOW()
FROM "Part" p LEFT JOIN ledger l ON l."partId" = p.id
WHERE ABS(p."qtyOnHand" - COALESCE(l.total, 0)) > 0.0005;
