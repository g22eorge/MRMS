-- Document links made before this instant no longer open. Null: all open.
ALTER TABLE "Organization" ADD COLUMN "documentLinksValidFrom" TIMESTAMP(3);
