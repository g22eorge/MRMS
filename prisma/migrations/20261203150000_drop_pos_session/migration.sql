-- PosSession was never written by any code: the cashier dashboard read it and
-- always showed zero until 2026-12-03, when it was pointed at sale payments.
-- The owner chose to remove the table. CashierShift stays (it holds rows).
--
-- Dropping a table loses its rows and dropping Sale.posSessionId loses the
-- link, so this refuses to run if either holds anything. The app could not
-- have put it there; if it fires, something outside the app did, and the rows
-- need looking at first.
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM "PosSession";
  IF n > 0 THEN RAISE EXCEPTION 'Refusing to drop "PosSession": it holds % row(s)', n; END IF;
  SELECT count(*) INTO n FROM "Sale" WHERE "posSessionId" IS NOT NULL;
  IF n > 0 THEN RAISE EXCEPTION 'Refusing to drop "Sale"."posSessionId": % sale(s) carry one', n; END IF;
END $$;

-- DropForeignKey
ALTER TABLE "PosSession" DROP CONSTRAINT "PosSession_branchId_fkey";

-- DropForeignKey
ALTER TABLE "PosSession" DROP CONSTRAINT "PosSession_operatorId_fkey";

-- DropForeignKey
ALTER TABLE "PosSession" DROP CONSTRAINT "PosSession_orgId_fkey";

-- DropForeignKey
ALTER TABLE "Sale" DROP CONSTRAINT "Sale_posSessionId_fkey";

-- DropIndex
DROP INDEX "Sale_posSessionId_idx";

-- AlterTable
ALTER TABLE "Sale" DROP COLUMN "posSessionId";

-- DropTable
DROP TABLE "PosSession";

-- DropEnum
DROP TYPE "PosSessionStatus";
