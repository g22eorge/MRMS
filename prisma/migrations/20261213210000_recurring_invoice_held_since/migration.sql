-- When the plan's monthly documents first and last stopped a recurring invoice.
-- Dates missed between the two are raised one by one. Added empty: nothing
-- existing changes.
ALTER TABLE "RecurringInvoice" ADD COLUMN "heldSince" TIMESTAMP(3), ADD COLUMN "heldUntil" TIMESTAMP(3);
