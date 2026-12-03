-- Drops the unused PosSession table, its enum and Sale.posSessionId.
--
-- Safe to run more than once and on a database where an earlier attempt
-- already removed them (development and scratch): every step is IF EXISTS.
-- Still refuses if the table or the column holds anything.
DO $$
DECLARE n bigint;
BEGIN
  IF to_regclass('public."PosSession"') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM "PosSession"' INTO n;
    IF n > 0 THEN RAISE EXCEPTION 'Refusing to drop "PosSession": it holds % row(s)', n; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'Sale' AND column_name = 'posSessionId') THEN
    EXECUTE 'SELECT count(*) FROM "Sale" WHERE "posSessionId" IS NOT NULL' INTO n;
    IF n > 0 THEN RAISE EXCEPTION 'Refusing to drop "Sale"."posSessionId": % sale(s) carry one', n; END IF;
  END IF;
END $$;

ALTER TABLE "Sale" DROP CONSTRAINT IF EXISTS "Sale_posSessionId_fkey";
DROP INDEX IF EXISTS "Sale_posSessionId_idx";
ALTER TABLE "Sale" DROP COLUMN IF EXISTS "posSessionId";
DROP TABLE IF EXISTS "PosSession";
DROP TYPE IF EXISTS "PosSessionStatus";
