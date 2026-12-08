-- Audit history outlives the accounts and the workspace it is about
-- (owner 2026-12-08, review finding 46).
--
-- Deleting a workspace used to fail on the audit log (an entry's author could
-- not be removed) or, had it got that far, take the audit log with it (the
-- entries were tied to the organisation). Now:
-- * AuditLog keeps its orgId as plain text, with no foreign key, and the
--   author's name on the row. Removing the author empties userId.
-- * UserAccessAudit gains its business and both names. Removing either
--   account empties its id instead of deleting the entry.
-- Names and the business are stamped by a trigger on insert, so the writers
-- do not change. Existing rows are filled from the accounts they name.
-- No row is deleted.

ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_orgId_fkey";
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_userId_fkey";
ALTER TABLE "UserAccessAudit" DROP CONSTRAINT "UserAccessAudit_actorUserId_fkey";
ALTER TABLE "UserAccessAudit" DROP CONSTRAINT "UserAccessAudit_targetUserId_fkey";

ALTER TABLE "AuditLog" ADD COLUMN "userName" TEXT,
ALTER COLUMN "userId" DROP NOT NULL;

ALTER TABLE "UserAccessAudit" ADD COLUMN "actorUserName" TEXT,
ADD COLUMN "orgId" TEXT,
ADD COLUMN "targetUserName" TEXT,
ALTER COLUMN "targetUserId" DROP NOT NULL,
ALTER COLUMN "actorUserId" DROP NOT NULL;

-- Fill the existing rows.
UPDATE "AuditLog" a SET "userName" = u."name" FROM "User" u WHERE u."id" = a."userId" AND a."userName" IS NULL;
UPDATE "UserAccessAudit" x SET
  "targetUserName" = (SELECT u."name" FROM "User" u WHERE u."id" = x."targetUserId"),
  "actorUserName" = (SELECT u."name" FROM "User" u WHERE u."id" = x."actorUserId"),
  "orgId" = COALESCE(
    (SELECT u."orgId" FROM "User" u WHERE u."id" = x."targetUserId"),
    (SELECT u."orgId" FROM "User" u WHERE u."id" = x."actorUserId")
  );

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM "AuditLog" WHERE "userName" IS NULL;
  IF n > 0 THEN RAISE EXCEPTION 'audit backfill: % audit entries have no author name', n; END IF;
  SELECT count(*) INTO n FROM "UserAccessAudit" WHERE "targetUserName" IS NULL OR "actorUserName" IS NULL;
  IF n > 0 THEN RAISE EXCEPTION 'audit backfill: % access entries are missing a name', n; END IF;
END $$;

CREATE OR REPLACE FUNCTION "AuditLog_stamp_user_name"() RETURNS trigger AS $$
BEGIN
  IF NEW."userName" IS NULL AND NEW."userId" IS NOT NULL THEN
    SELECT u."name" INTO NEW."userName" FROM "User" u WHERE u."id" = NEW."userId";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AuditLog_stamp_user_name" BEFORE INSERT ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION "AuditLog_stamp_user_name"();

CREATE OR REPLACE FUNCTION "UserAccessAudit_stamp_names"() RETURNS trigger AS $$
BEGIN
  IF NEW."targetUserName" IS NULL AND NEW."targetUserId" IS NOT NULL THEN
    SELECT u."name" INTO NEW."targetUserName" FROM "User" u WHERE u."id" = NEW."targetUserId";
  END IF;
  IF NEW."actorUserName" IS NULL AND NEW."actorUserId" IS NOT NULL THEN
    SELECT u."name" INTO NEW."actorUserName" FROM "User" u WHERE u."id" = NEW."actorUserId";
  END IF;
  IF NEW."orgId" IS NULL THEN
    SELECT u."orgId" INTO NEW."orgId" FROM "User" u WHERE u."id" = COALESCE(NEW."targetUserId", NEW."actorUserId");
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "UserAccessAudit_stamp_names" BEFORE INSERT ON "UserAccessAudit"
FOR EACH ROW EXECUTE FUNCTION "UserAccessAudit_stamp_names"();

CREATE INDEX "UserAccessAudit_orgId_createdAt_idx" ON "UserAccessAudit"("orgId", "createdAt");

ALTER TABLE "UserAccessAudit" ADD CONSTRAINT "UserAccessAudit_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "UserAccessAudit" ADD CONSTRAINT "UserAccessAudit_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
