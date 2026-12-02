-- Eleven status-like columns held free text, so the database accepted any
-- value, typos included. This turns them into enums. Values are the ones the
-- code writes; every row in production fits them at the time of writing.
--
-- Prisma's generated SQL would drop each column and add it back empty. This
-- converts in place with ALTER COLUMN ... TYPE ... USING, which keeps the data
-- and the existing indexes.
--
-- First, every existing value is checked against its enum. If any does not
-- fit, nothing is changed and the migration stops, naming the column, the
-- value and how many rows hold it: those rows need looking at by hand.

DO $$
DECLARE
  c record;
  bad text := '';
  r record;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('Payment',              'kind',       ARRAY['PAYMENT','DEPOSIT','PARTIAL','BALANCE','REFUND','ADJUSTMENT']),
    ('Photo',                'visibility', ARRAY['INTERNAL','CLIENT']),
    ('DiagnosisReport',      'visibility', ARRAY['INTERNAL','CLIENT']),
    ('WarrantyClaim',        'status',     ARRAY['OPEN','RESOLVED','REJECTED']),
    ('RepairMessage',        'authorType', ARRAY['STAFF','CUSTOMER']),
    ('SystemAnnouncement',   'level',      ARRAY['INFO','WARNING','CRITICAL']),
    ('RecurringInvoice',     'frequency',  ARRAY['WEEKLY','MONTHLY','MONTH_END','QUARTERLY','ANNUAL']),
    ('RecurringExpense',     'frequency',  ARRAY['WEEKLY','MONTHLY','MONTH_END','QUARTERLY','ANNUAL']),
    ('LeadActivity',         'type',       ARRAY['NOTE','CALL','EMAIL','MEETING','STATUS_CHANGE','CONVERSION']),
    ('PartStockTransaction', 'sourceType', ARRAY['GRN','ADJUSTMENT','TRANSFER','STOCK_COUNT']),
    ('InvoiceLine',          'sourceType', ARRAY['Part','Custom','QuotationItem','Quotation'])
  ) AS v(tbl, col, allowed)
  LOOP
    FOR r IN EXECUTE format(
      'SELECT %1$I AS val, count(*) AS n FROM public.%2$I
        WHERE %1$I IS NOT NULL AND NOT (%1$I = ANY ($1)) GROUP BY 1',
      c.col, c.tbl) USING c.allowed
    LOOP
      bad := bad || format(' %s.%s=%L (%s)', c.tbl, c.col, r.val, r.n);
    END LOOP;
  END LOOP;
  IF bad <> '' THEN
    RAISE EXCEPTION 'Values that fit no enum value:%', bad;
  END IF;
END $$;

CREATE TYPE "PaymentKind" AS ENUM ('PAYMENT', 'DEPOSIT', 'PARTIAL', 'BALANCE', 'REFUND', 'ADJUSTMENT');
CREATE TYPE "ContentVisibility" AS ENUM ('INTERNAL', 'CLIENT');
CREATE TYPE "WarrantyClaimStatus" AS ENUM ('OPEN', 'RESOLVED', 'REJECTED');
CREATE TYPE "RepairMessageAuthor" AS ENUM ('STAFF', 'CUSTOMER');
CREATE TYPE "AnnouncementLevel" AS ENUM ('INFO', 'WARNING', 'CRITICAL');
CREATE TYPE "RecurringFrequency" AS ENUM ('WEEKLY', 'MONTHLY', 'MONTH_END', 'QUARTERLY', 'ANNUAL');
CREATE TYPE "LeadActivityType" AS ENUM ('NOTE', 'CALL', 'EMAIL', 'MEETING', 'STATUS_CHANGE', 'CONVERSION');
CREATE TYPE "StockSourceType" AS ENUM ('GRN', 'ADJUSTMENT', 'TRANSFER', 'STOCK_COUNT');
CREATE TYPE "InvoiceLineSource" AS ENUM ('Part', 'Custom', 'QuotationItem', 'Quotation');

-- A text default cannot be cast to an enum, so columns with one drop it,
-- change type, and set it again.
ALTER TABLE "Payment" ALTER COLUMN "kind" DROP DEFAULT,
  ALTER COLUMN "kind" TYPE "PaymentKind" USING "kind"::"PaymentKind",
  ALTER COLUMN "kind" SET DEFAULT 'PAYMENT';

ALTER TABLE "Photo" ALTER COLUMN "visibility" DROP DEFAULT,
  ALTER COLUMN "visibility" TYPE "ContentVisibility" USING "visibility"::"ContentVisibility",
  ALTER COLUMN "visibility" SET DEFAULT 'INTERNAL';

ALTER TABLE "DiagnosisReport" ALTER COLUMN "visibility" DROP DEFAULT,
  ALTER COLUMN "visibility" TYPE "ContentVisibility" USING "visibility"::"ContentVisibility",
  ALTER COLUMN "visibility" SET DEFAULT 'INTERNAL';

ALTER TABLE "WarrantyClaim" ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "WarrantyClaimStatus" USING "status"::"WarrantyClaimStatus",
  ALTER COLUMN "status" SET DEFAULT 'OPEN';

ALTER TABLE "SystemAnnouncement" ALTER COLUMN "level" DROP DEFAULT,
  ALTER COLUMN "level" TYPE "AnnouncementLevel" USING "level"::"AnnouncementLevel",
  ALTER COLUMN "level" SET DEFAULT 'INFO';

ALTER TABLE "RepairMessage"
  ALTER COLUMN "authorType" TYPE "RepairMessageAuthor" USING "authorType"::"RepairMessageAuthor";
ALTER TABLE "RecurringInvoice"
  ALTER COLUMN "frequency" TYPE "RecurringFrequency" USING "frequency"::"RecurringFrequency";
ALTER TABLE "RecurringExpense"
  ALTER COLUMN "frequency" TYPE "RecurringFrequency" USING "frequency"::"RecurringFrequency";
ALTER TABLE "LeadActivity"
  ALTER COLUMN "type" TYPE "LeadActivityType" USING "type"::"LeadActivityType";
ALTER TABLE "PartStockTransaction"
  ALTER COLUMN "sourceType" TYPE "StockSourceType" USING "sourceType"::"StockSourceType";
ALTER TABLE "InvoiceLine"
  ALTER COLUMN "sourceType" TYPE "InvoiceLineSource" USING "sourceType"::"InvoiceLineSource";
