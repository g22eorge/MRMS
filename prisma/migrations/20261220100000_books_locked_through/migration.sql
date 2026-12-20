-- The last instant of the last closed day. Null: nothing is closed.
ALTER TABLE "Organization" ADD COLUMN "booksLockedThrough" TIMESTAMP(3);
