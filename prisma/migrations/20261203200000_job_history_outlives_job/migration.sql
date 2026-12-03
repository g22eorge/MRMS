-- Job history is kept when its job is deleted. The foreign key used to cascade,
-- so deleting a job deleted its whole history with it.
--
-- Loosening only: the job link becomes optional and is cleared, not followed,
-- when a job is deleted. Each row also gets the job's number, so it still says
-- which job it was about. No row is deleted. The organisation link is
-- unchanged: wiping a whole workspace still removes its history.
ALTER TABLE "AuditLog" ADD COLUMN "jobNumber" TEXT;

UPDATE "AuditLog" a SET "jobNumber" = j."jobNumber" FROM "Job" j WHERE j.id = a."jobId";

DO $$
DECLARE missing bigint;
BEGIN
  SELECT count(*) INTO missing FROM "AuditLog" WHERE "jobNumber" IS NULL;
  IF missing > 0 THEN
    RAISE EXCEPTION 'AuditLog: % rows did not get a job number; stopping', missing;
  END IF;
END $$;

ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_jobId_fkey";
ALTER TABLE "AuditLog" ALTER COLUMN "jobId" DROP NOT NULL;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- New history rows take the job's number as they are written, in the database,
-- so no writer can forget it and no later update of a history row is needed.
CREATE OR REPLACE FUNCTION "AuditLog_stamp_job_number"() RETURNS trigger AS $$
BEGIN
  IF NEW."jobNumber" IS NULL AND NEW."jobId" IS NOT NULL THEN
    SELECT j."jobNumber" INTO NEW."jobNumber" FROM "Job" j WHERE j.id = NEW."jobId";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AuditLog_stamp_job_number" BEFORE INSERT ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION "AuditLog_stamp_job_number"();
