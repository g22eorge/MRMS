-- Every business record belongs to an organisation. Thirteen tables allowed a
-- missing orgId; this makes it required on them. The six that stay optional
-- are deliberate: platform admins (User), platform-level events
-- (SystemAuditEvent), shared defaults (AiKnowledgeArticle,
-- CommunicationTemplate, CommunicationPolicy, DocumentBrandingSettings),
-- unroutable inbound messages (InboundMessage) and AI logs written by a
-- platform admin with no organisation (AiFeedback, AiPromptLog).
--
-- Rows with no orgId are first given the organisation of the record they
-- belong to. If any are still left after that, nothing is changed and the
-- migration stops, naming the table: the rows need looking at by hand.

-- Stock movements, photos and the job audit trail follow their part or job.
UPDATE "PartStockTransaction" t SET "orgId" = p."orgId"
  FROM "Part" p WHERE t."orgId" IS NULL AND p.id = t."partId" AND p."orgId" IS NOT NULL;
UPDATE "Photo" x SET "orgId" = j."orgId"
  FROM "Job" j WHERE x."orgId" IS NULL AND j.id = x."jobId";
UPDATE "AuditLog" x SET "orgId" = j."orgId"
  FROM "Job" j WHERE x."orgId" IS NULL AND j.id = x."jobId";

-- Notifications follow their job, otherwise the user they were for.
UPDATE "Notification" x SET "orgId" = j."orgId"
  FROM "Job" j WHERE x."orgId" IS NULL AND j.id = x."jobId";
UPDATE "Notification" x SET "orgId" = u."orgId"
  FROM "User" u WHERE x."orgId" IS NULL AND u.id = x."userId" AND u."orgId" IS NOT NULL;

-- Outbound messages follow whatever they were sent about.
UPDATE "OutboundMessage" x SET "orgId" = r."orgId"
  FROM "RepairRequest" r WHERE x."orgId" IS NULL AND r.id = x."repairRequestId" AND r."orgId" IS NOT NULL;
UPDATE "OutboundMessage" x SET "orgId" = j."orgId"
  FROM "Job" j WHERE x."orgId" IS NULL AND j.id = x."jobId";
UPDATE "OutboundMessage" x SET "orgId" = i."orgId"
  FROM "Invoice" i WHERE x."orgId" IS NULL AND i.id = x."invoiceId";
UPDATE "OutboundMessage" x SET "orgId" = c."orgId"
  FROM "Client" c WHERE x."orgId" IS NULL AND c.id = x."clientId";

-- Before the commercial product, repair requests came only through Eagle
-- Info's public form, so an unowned one, and a confirmation or alert about one,
-- is Eagle Info's.
UPDATE "RepairRequest" SET "orgId" = 'org_eis_01'
  WHERE "orgId" IS NULL AND EXISTS (SELECT 1 FROM "Organization" WHERE id = 'org_eis_01');
UPDATE "OutboundMessage" SET "orgId" = 'org_eis_01'
  WHERE "orgId" IS NULL AND "type"::text LIKE 'REPAIR\_REQUEST\_%'
    AND EXISTS (SELECT 1 FROM "Organization" WHERE id = 'org_eis_01');

-- Sales records follow their client, job or the staff member behind them.
UPDATE "Lead" x SET "orgId" = c."orgId"
  FROM "Client" c WHERE x."orgId" IS NULL AND c.id = x."clientId";
UPDATE "Lead" x SET "orgId" = u."orgId"
  FROM "User" u WHERE x."orgId" IS NULL AND u.id = COALESCE(x."createdById", x."assignedToId") AND u."orgId" IS NOT NULL;
UPDATE "Quotation" x SET "orgId" = j."orgId"
  FROM "Job" j WHERE x."orgId" IS NULL AND j.id = x."jobId";
UPDATE "Quotation" x SET "orgId" = c."orgId"
  FROM "Client" c WHERE x."orgId" IS NULL AND c.id = x."clientId";
UPDATE "Quotation" x SET "orgId" = l."orgId"
  FROM "Lead" l WHERE x."orgId" IS NULL AND l.id = x."leadId";
UPDATE "Quotation" x SET "orgId" = u."orgId"
  FROM "User" u WHERE x."orgId" IS NULL AND u.id = x."createdById" AND u."orgId" IS NOT NULL;
UPDATE "PosSession" x SET "orgId" = u."orgId"
  FROM "User" u WHERE x."orgId" IS NULL AND u.id = x."operatorId" AND u."orgId" IS NOT NULL;
UPDATE "FieldVisit" x SET "orgId" = j."orgId"
  FROM "Job" j WHERE x."orgId" IS NULL AND j.id = x."jobId";
UPDATE "FieldVisit" x SET "orgId" = u."orgId"
  FROM "User" u WHERE x."orgId" IS NULL AND u.id = x."scheduledById" AND u."orgId" IS NOT NULL;

-- Sequences and departments have nothing to inherit from: an unowned row
-- there stops the migration below.
DO $$
DECLARE
  t text;
  n bigint;
  left_over text := '';
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'PartStockTransaction', 'Photo', 'AuditLog', 'Notification', 'OutboundMessage',
    'RepairRequest', 'RepairRequestSequence', 'DocumentSequence', 'Department',
    'Lead', 'Quotation', 'PosSession', 'FieldVisit'
  ] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE "orgId" IS NULL', t) INTO n;
    IF n > 0 THEN
      left_over := left_over || format(' %s (%s)', t, n);
    END IF;
  END LOOP;
  IF left_over <> '' THEN
    RAISE EXCEPTION 'Rows with no organisation remain after the backfill:%', left_over;
  END IF;
END $$;

-- DropForeignKey
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_orgId_fkey";

-- DropForeignKey
ALTER TABLE "Notification" DROP CONSTRAINT "Notification_orgId_fkey";

-- DropForeignKey
ALTER TABLE "OutboundMessage" DROP CONSTRAINT "OutboundMessage_orgId_fkey";

-- DropForeignKey
ALTER TABLE "RepairRequest" DROP CONSTRAINT "RepairRequest_orgId_fkey";

-- DropForeignKey
ALTER TABLE "RepairRequestSequence" DROP CONSTRAINT "RepairRequestSequence_orgId_fkey";

-- DropForeignKey
ALTER TABLE "Department" DROP CONSTRAINT "Department_orgId_fkey";

-- DropForeignKey
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_orgId_fkey";

-- DropForeignKey
ALTER TABLE "Quotation" DROP CONSTRAINT "Quotation_orgId_fkey";

-- DropForeignKey
ALTER TABLE "PosSession" DROP CONSTRAINT "PosSession_orgId_fkey";

-- DropForeignKey
ALTER TABLE "FieldVisit" DROP CONSTRAINT "FieldVisit_orgId_fkey";

-- AlterTable
ALTER TABLE "PartStockTransaction" ALTER COLUMN "orgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Photo" ALTER COLUMN "orgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "AuditLog" ALTER COLUMN "orgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Notification" ALTER COLUMN "orgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "OutboundMessage" ALTER COLUMN "orgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "RepairRequest" ALTER COLUMN "orgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "RepairRequestSequence" ALTER COLUMN "orgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "DocumentSequence" ALTER COLUMN "orgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Department" ALTER COLUMN "orgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Lead" ALTER COLUMN "orgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Quotation" ALTER COLUMN "orgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "PosSession" ALTER COLUMN "orgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "FieldVisit" ALTER COLUMN "orgId" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundMessage" ADD CONSTRAINT "OutboundMessage_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepairRequest" ADD CONSTRAINT "RepairRequest_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepairRequestSequence" ADD CONSTRAINT "RepairRequestSequence_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Department" ADD CONSTRAINT "Department_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosSession" ADD CONSTRAINT "PosSession_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldVisit" ADD CONSTRAINT "FieldVisit_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

