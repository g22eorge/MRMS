-- Additive only: two enums and four nullable columns on SupplierPrice.
CREATE TYPE "ItemCondition" AS ENUM ('NEW', 'REFURBISHED', 'UK_USED', 'USED');
CREATE TYPE "PriceSource" AS ENUM ('PRICE_LIST', 'WHATSAPP', 'EMAIL', 'PHONE', 'OTHER');

ALTER TABLE "SupplierPrice"
  ADD COLUMN "condition" "ItemCondition",
  ADD COLUMN "specs" TEXT,
  ADD COLUMN "source" "PriceSource",
  ADD COLUMN "sourceNote" TEXT;
