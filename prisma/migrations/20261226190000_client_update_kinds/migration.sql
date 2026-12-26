-- Which client messages go when a business sends only the ones that matter.
-- Empty: every stage is told, as before.
ALTER TABLE "Organization" ADD COLUMN "clientUpdateKinds" JSONB;
