-- Receipts and refunds get the business's running number.
--
-- Receipts already have one (Receipt.receiptNumber, TAG/RCT/YYYY/MM/NNNN), but
-- a payment that reached the database without a Receipt row (imported, or
-- seeded) printed "RCPT-<part of its id>" instead. Refunds had no number at
-- all and printed "REF-<part of the id>".
--
-- 1. Adds Refund.refundNumber (nullable).
-- 2. Gives every payment that has no receipt a Receipt row with the next
--    number of its business for the month the payment was recorded.
--    Adjustments are left out: the app never issues a receipt for one.
-- 3. Gives every refund the next refund number (TAG/RFD/YYYY/MM/NNNN) of its
--    business for the month it was recorded.
--    Both go business by business in the order the records were made, through
--    the same counter new documents use (DocumentSequence), so the next new
--    number follows on and cannot collide. A number already in use is skipped,
--    exactly as nextDocumentNumber does.
-- 4. Stops, changing nothing, if a payment or refund would be left without a
--    number or two refunds of one business would share one.
-- 5. Adds the unique index on (orgId, refundNumber).
-- No row is deleted and no existing number is changed.

-- AlterTable
ALTER TABLE "Refund" ADD COLUMN     "refundNumber" TEXT;

-- The next number of a business for a document type and a moment, the way
-- nextDocumentNumber in lib/commercial/document-workflow.ts allocates it: the
-- document code from the business's branding (else its slug), the month in
-- Africa/Kampala time as the app runs, the counter moved on by one, and any
-- number already taken stepped over.
CREATE FUNCTION pg_temp.mrms_next_document_number(p_org TEXT, p_type TEXT, p_at TIMESTAMP(3)) RETURNS TEXT AS $$
DECLARE
  v_local  TIMESTAMP := (p_at AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Kampala';
  v_year   INTEGER := EXTRACT(YEAR FROM v_local)::int;
  v_month  INTEGER := EXTRACT(MONTH FROM v_local)::int;
  v_found  BOOLEAN := false;
  v_prefix TEXT;
  v_pad    INTEGER;
  v_value  INTEGER;
  v_number TEXT;
  v_taken  BOOLEAN;
BEGIN
  SELECT true, upper(regexp_replace(COALESCE(b."quotePrefix", 'EIS'), '^\s+|\s+$', '', 'g')), b."sequencePadLength"
    INTO v_found, v_prefix, v_pad
    FROM "DocumentBrandingSettings" b
   WHERE b."orgId" = p_org OR b.id = p_org
   ORDER BY (b."orgId" IS NOT DISTINCT FROM p_org) DESC
   LIMIT 1;
  IF COALESCE(v_found, false) THEN
    IF v_prefix IS NULL OR v_prefix = '' THEN v_prefix := 'EIS'; END IF;
  ELSE
    SELECT upper(regexp_replace(COALESCE(o.slug, ''), '^\s+|\s+$', '', 'g')) INTO v_prefix FROM "Organization" o WHERE o.id = p_org;
    IF v_prefix IS NULL OR v_prefix = '' THEN v_prefix := 'ORG'; END IF;
    SELECT b."sequencePadLength" INTO v_pad FROM "DocumentBrandingSettings" b WHERE b.id = 'singleton';
  END IF;
  IF v_pad IS NULL OR v_pad <= 0 THEN v_pad := 4; END IF;
  v_pad := GREATEST(3, v_pad);

  FOR attempt IN 1..100000 LOOP
    INSERT INTO "DocumentSequence" ("id", "orgId", "type", "year", "month", "value", "updatedAt")
    VALUES ('seq_' || md5(random()::text || clock_timestamp()::text || p_org || p_type), p_org, p_type, v_year, v_month, 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("orgId", "type", "year", "month")
    DO UPDATE SET "value" = "DocumentSequence"."value" + 1, "updatedAt" = CURRENT_TIMESTAMP
    RETURNING "value" INTO v_value;

    v_number := v_prefix || '/' || p_type || '/' || v_year::text || '/' || lpad(v_month::text, 2, '0') || '/'
      || CASE WHEN length(v_value::text) >= v_pad THEN v_value::text ELSE lpad(v_value::text, v_pad, '0') END;

    IF p_type = 'RCT' THEN
      -- Receipt numbers are unique across every business.
      SELECT EXISTS (SELECT 1 FROM "Receipt" r WHERE r."receiptNumber" = v_number) INTO v_taken;
    ELSE
      SELECT EXISTS (SELECT 1 FROM "Refund" f WHERE f."orgId" = p_org AND f."refundNumber" = v_number) INTO v_taken;
    END IF;
    IF NOT v_taken THEN RETURN v_number; END IF;
  END LOOP;
  RAISE EXCEPTION 'Could not find a free % number for business %', p_type, p_org;
END;
$$ LANGUAGE plpgsql;

-- A receipt for every payment that has none, oldest first within each business.
DO $$
DECLARE
  p RECORD;
BEGIN
  FOR p IN
    SELECT pay.id, pay."orgId", pay."invoiceId", pay."saleId", pay.amount, pay.currency, pay."exchangeRateToBase",
           pay."receivedAt", pay."createdAt", pay."createdById",
           COALESCE(pay."branchId", inv."branchId", sale."branchId") AS "branchId",
           COALESCE(inv."clientId", job."clientId", sale."clientId") AS "clientId"
      FROM "Payment" pay
      LEFT JOIN "Invoice" inv ON inv.id = pay."invoiceId"
      LEFT JOIN "Job" job ON job.id = inv."jobId"
      LEFT JOIN "Sale" sale ON sale.id = pay."saleId"
     WHERE pay.kind <> 'ADJUSTMENT'
       AND NOT EXISTS (SELECT 1 FROM "Receipt" r WHERE r."paymentId" = pay.id)
     ORDER BY pay."orgId", pay."createdAt", pay.id
  LOOP
    INSERT INTO "Receipt" ("id", "orgId", "receiptNumber", "paymentId", "saleId", "invoiceId", "branchId", "clientId",
                           "amount", "currency", "exchangeRateToBase", "issuedAt", "issuedById")
    VALUES ('rct_' || md5(p.id || random()::text || clock_timestamp()::text), p."orgId",
            pg_temp.mrms_next_document_number(p."orgId", 'RCT', p."createdAt"),
            p.id, p."saleId", p."invoiceId", p."branchId", p."clientId",
            p.amount, p.currency, p."exchangeRateToBase", p."receivedAt", p."createdById");
  END LOOP;
END $$;

-- A number for every refund, oldest first within each business.
DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN
    SELECT id, "orgId", "createdAt" FROM "Refund" WHERE "refundNumber" IS NULL ORDER BY "orgId", "createdAt", id
  LOOP
    UPDATE "Refund" SET "refundNumber" = pg_temp.mrms_next_document_number(f."orgId", 'RFD', f."createdAt") WHERE id = f.id;
  END LOOP;
END $$;

DROP FUNCTION pg_temp.mrms_next_document_number(TEXT, TEXT, TIMESTAMP(3));

-- Stop if anything is left without a number, or a number is shared.
DO $$
DECLARE
  missing_receipts INTEGER;
  missing_refunds  INTEGER;
  shared_refunds   INTEGER;
  shared_receipts  INTEGER;
BEGIN
  SELECT count(*) INTO missing_receipts FROM "Payment" pay
   WHERE pay.kind <> 'ADJUSTMENT' AND NOT EXISTS (SELECT 1 FROM "Receipt" r WHERE r."paymentId" = pay.id);
  IF missing_receipts > 0 THEN
    RAISE EXCEPTION 'Receipt numbers: % payment(s) would be left without a receipt number. Nothing was changed.', missing_receipts;
  END IF;

  SELECT count(*) INTO missing_refunds FROM "Refund" WHERE "refundNumber" IS NULL OR "refundNumber" = '';
  IF missing_refunds > 0 THEN
    RAISE EXCEPTION 'Refund numbers: % refund(s) would be left without a number. Nothing was changed.', missing_refunds;
  END IF;

  SELECT count(*) INTO shared_refunds FROM (
    SELECT 1 FROM "Refund" GROUP BY "orgId", "refundNumber" HAVING count(*) > 1
  ) d;
  IF shared_refunds > 0 THEN
    RAISE EXCEPTION 'Refund numbers: % number(s) would be used by more than one refund of a business. Nothing was changed.', shared_refunds;
  END IF;

  SELECT count(*) INTO shared_receipts FROM (
    SELECT 1 FROM "Receipt" GROUP BY "receiptNumber" HAVING count(*) > 1
  ) d;
  IF shared_receipts > 0 THEN
    RAISE EXCEPTION 'Receipt numbers: % number(s) would be used by more than one receipt. Nothing was changed.', shared_receipts;
  END IF;
END $$;

-- CreateIndex
CREATE UNIQUE INDEX "Refund_orgId_refundNumber_key" ON "Refund"("orgId", "refundNumber");
