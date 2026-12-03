-- Issue #19: a part reservation records the location it is held at, so the
-- part leaves stock from that location when fitted and the reserved count is
-- released at the same place it was taken.
--
-- Open (RESERVED) reservations were made at the organisation's oldest active
-- location, which migration 20261203120000_stock_default_location made the
-- default, so they are given that location. Settled reservations keep null.
-- Nothing is lost or tightened: the column is nullable, and an open
-- reservation left without a location (its organisation has no default yet)
-- is settled at the default location by lib/inventory/job-parts.ts.
ALTER TABLE "PartReservation" ADD COLUMN "locationId" TEXT;

UPDATE "PartReservation" r SET "locationId" = d."id"
FROM "Job" j
JOIN "StockLocation" d ON d."orgId" = j."orgId" AND d."isDefault"
WHERE j."id" = r."jobId" AND r."status" = 'RESERVED';
