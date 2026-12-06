-- A deleted staff account that has history keeps its row (old records name
-- the person) and is marked here. Additive: no existing row changes.
ALTER TABLE "User" ADD COLUMN "deletedAt" TIMESTAMP(3);
