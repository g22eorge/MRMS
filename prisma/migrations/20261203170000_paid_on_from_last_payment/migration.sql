-- A document's "paid on" date was reset to the moment of every payment-state
-- sync (a PDF download, a send, a receipt edit), so it could sit later than
-- the money actually arrived (issue #23). The code now dates it by the last
-- payment; this corrects the rows already stored.
--
-- Only settled documents that have a payment are touched, and only the date
-- moves. Jobs are left alone (their paid facts are under review in #11).
-- Nothing is deleted. The counts are reported in the migration output.
DO $$
DECLARE inv bigint; sal bigint;
BEGIN
  WITH last_payment AS (
    SELECT "invoiceId" AS id, max("receivedAt") AS at
    FROM "Payment" WHERE "invoiceId" IS NOT NULL AND kind <> 'REFUND' GROUP BY 1
  ), moved AS (
    UPDATE "Invoice" i SET "paidAt" = p.at
    FROM last_payment p
    WHERE p.id = i.id AND i.status = 'PAID' AND i."paidAt" IS NOT NULL AND i."paidAt" <> p.at
    RETURNING 1
  ) SELECT count(*) INTO inv FROM moved;

  WITH last_payment AS (
    SELECT "saleId" AS id, max("receivedAt") AS at
    FROM "Payment" WHERE "saleId" IS NOT NULL AND kind <> 'REFUND' GROUP BY 1
  ), moved AS (
    UPDATE "Sale" s SET "paidAt" = p.at
    FROM last_payment p
    WHERE p.id = s.id AND s."paidAt" IS NOT NULL AND s."paidAt" <> p.at
    RETURNING 1
  ) SELECT count(*) INTO sal FROM moved;

  RAISE NOTICE 'paid-on dates corrected: % invoice(s), % sale(s)', inv, sal;
END $$;
