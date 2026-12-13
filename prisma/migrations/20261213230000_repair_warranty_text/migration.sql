-- A business's own repair warranty, printed on its assessment reports.
-- Added empty: nothing existing changes.
ALTER TABLE "DocumentBrandingSettings" ADD COLUMN "repairWarrantyText" TEXT NOT NULL DEFAULT '';
