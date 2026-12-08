-- The date a sale's or invoice's cost of goods counts: when it was first fully
-- paid, never cleared (owner 2026-12-08, finding 21). Adds two nullable
-- columns and fills them from today's paid dates; nothing is dropped or tightened.
ALTER TABLE "Invoice" ADD COLUMN "costOfGoodsAt" TIMESTAMP(3);
ALTER TABLE "Sale" ADD COLUMN "costOfGoodsAt" TIMESTAMP(3);

UPDATE "Invoice" SET "costOfGoodsAt" = "paidAt" WHERE "paidAt" IS NOT NULL;
UPDATE "Sale" SET "costOfGoodsAt" = "paidAt" WHERE "paidAt" IS NOT NULL;
