-- InboundMessage.orgId becomes required (issue #16). An inbound WhatsApp on a
-- business number that matches no organisation is no longer stored: no org's
-- staff could ever see it, and it holds a client's number and text. This
-- reverses the note in 20261202150000_require_org_on_business_records that
-- kept the column optional for unroutable messages.
--
-- Rows with no orgId are first given the organisation of their job, then of
-- their client. If any are still left, nothing is changed and the migration
-- stops: those rows need looking at by hand, not deleting.

UPDATE "InboundMessage" x SET "orgId" = j."orgId"
  FROM "Job" j WHERE x."orgId" IS NULL AND j.id = x."jobId";
UPDATE "InboundMessage" x SET "orgId" = c."orgId"
  FROM "Client" c WHERE x."orgId" IS NULL AND c.id = x."clientId";

DO $$
DECLARE
  n bigint;
BEGIN
  SELECT count(*) INTO n FROM public."InboundMessage" WHERE "orgId" IS NULL;
  IF n > 0 THEN
    RAISE EXCEPTION 'InboundMessage rows with no organisation remain after the backfill: %', n;
  END IF;
END $$;

-- DropForeignKey
ALTER TABLE "InboundMessage" DROP CONSTRAINT "InboundMessage_orgId_fkey";

-- AlterTable
ALTER TABLE "InboundMessage" ALTER COLUMN "orgId" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "InboundMessage" ADD CONSTRAINT "InboundMessage_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
