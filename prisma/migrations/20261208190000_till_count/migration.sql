-- The daily till count (owner 2026-12-08, review finding 39): the count keeps
-- what should have been in the till and who counted it. Adds two nullable
-- columns; no row is changed.
ALTER TABLE "CashierShift" ADD COLUMN "expectedCash" DECIMAL(18,2),
ADD COLUMN "closedById" TEXT;
