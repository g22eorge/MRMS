-- ADR-008: every stock movement has a location, and a part's location rows
-- add up to its total.
--
-- 1. Each organisation gets a stored default location.
-- 2. PartLocationStock.qtyOnHand takes the same type as Part.qtyOnHand
--    (widening Int to numeric(18,3): no value changes).
-- 3. Stock that is on a part's total and on no location row is assigned to
--    the organisation's default location. So is a shortfall (stock sold with
--    no location named), which lowers the default location's row.
--
-- 4. Stock in transit between locations comes off the totals (see below).
--
-- Checked before anything is assigned: if a shortfall is larger than what the
-- default location holds, its row would go negative. That needs a person to
-- say where the stock really is, so the migration stops and changes nothing.

ALTER TABLE "StockLocation" ADD COLUMN "isDefault" BOOLEAN NOT NULL DEFAULT false;

-- An organisation that holds parts but has no active location gets one.
INSERT INTO "StockLocation" ("id", "orgId", "name", "isActive", "isDefault", "createdAt", "updatedAt")
SELECT 'loc_' || md5(o."orgId" || ':default'), o."orgId", 'Main store', true, false, now(), now()
FROM (SELECT DISTINCT "orgId" FROM "Part") o
WHERE NOT EXISTS (SELECT 1 FROM "StockLocation" l WHERE l."orgId" = o."orgId" AND l."isActive");

-- The default is the oldest active location.
UPDATE "StockLocation" SET "isDefault" = true
WHERE "id" IN (
  SELECT DISTINCT ON ("orgId") "id" FROM "StockLocation"
  WHERE "isActive" ORDER BY "orgId", "createdAt", "id"
);

ALTER TABLE "PartLocationStock" ALTER COLUMN "qtyOnHand" TYPE DECIMAL(18,3);

-- Stock in transit (dispatched, not yet received) is at no location. It was
-- left on the part's total; from now on it leaves the total on dispatch and
-- returns on receipt, so take what is in transit off the totals first. A total
-- smaller than what is in transit cannot be right: stop.
DO $$
DECLARE bad integer;
BEGIN
  SELECT count(*) INTO bad
  FROM "Part" p
  JOIN (
    SELECT i."partId", sum(CASE WHEN i."qtyDispatched" > 0 THEN i."qtyDispatched" ELSE i."quantity" END) AS q
    FROM "StockTransferItem" i JOIN "StockTransfer" t ON t."id" = i."transferId"
    WHERE t."status" = 'DISPATCHED' GROUP BY i."partId"
  ) transit ON transit."partId" = p."id"
  WHERE p."qtyOnHand" < transit.q;
  IF bad > 0 THEN
    RAISE EXCEPTION 'stock_default_location: % part(s) have more stock in transit than on their total', bad;
  END IF;
END $$;

UPDATE "Part" p SET "qtyOnHand" = p."qtyOnHand" - transit.q
FROM (
  SELECT i."partId", sum(CASE WHEN i."qtyDispatched" > 0 THEN i."qtyDispatched" ELSE i."quantity" END) AS q
  FROM "StockTransferItem" i JOIN "StockTransfer" t ON t."id" = i."transferId"
  WHERE t."status" = 'DISPATCHED' GROUP BY i."partId"
) transit
WHERE transit."partId" = p."id";

DO $$
DECLARE bad integer;
BEGIN
  SELECT count(*) INTO bad
  FROM "Part" p
  JOIN "StockLocation" d ON d."orgId" = p."orgId" AND d."isDefault"
  LEFT JOIN "PartLocationStock" dr ON dr."partId" = p."id" AND dr."locationId" = d."id"
  WHERE COALESCE(dr."qtyOnHand", 0)
        + p."qtyOnHand"
        - COALESCE((SELECT sum(s."qtyOnHand") FROM "PartLocationStock" s WHERE s."partId" = p."id"), 0) < 0;
  IF bad > 0 THEN
    RAISE EXCEPTION 'stock_default_location: % part(s) would get a negative quantity at the default location; correct their location stock first', bad;
  END IF;
END $$;

INSERT INTO "PartLocationStock" ("id", "orgId", "partId", "locationId", "qtyOnHand", "qtyReserved", "updatedAt")
SELECT 'pls_' || md5(p."id" || ':' || d."id"), p."orgId", p."id", d."id",
       p."qtyOnHand" - COALESCE((SELECT sum(s."qtyOnHand") FROM "PartLocationStock" s WHERE s."partId" = p."id"), 0),
       0, now()
FROM "Part" p
JOIN "StockLocation" d ON d."orgId" = p."orgId" AND d."isDefault"
WHERE p."qtyOnHand" <> COALESCE((SELECT sum(s."qtyOnHand") FROM "PartLocationStock" s WHERE s."partId" = p."id"), 0)
ON CONFLICT ("partId", "locationId")
DO UPDATE SET "qtyOnHand" = "PartLocationStock"."qtyOnHand" + EXCLUDED."qtyOnHand", "updatedAt" = now();
