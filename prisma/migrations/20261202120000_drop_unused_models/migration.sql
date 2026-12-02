-- Twelve tables that no code reads or writes: the repair-workflow records
-- (RepairTask, QualityCheck, CustomerApproval, DeviceSpecification), finance
-- and inventory scaffolding (PaymentAllocation, DocumentTaxLine,
-- InvoiceAttachment, InventoryCategory, ReorderRule) and three that were never
-- wired up (ConversationMessage, CommunicationTemplateVersion, FileAsset).
--
-- Dropping a table loses its rows, so this refuses to run if any of them holds
-- data. That cannot happen through the app, which never wrote to them; if it
-- fires, something outside the app did, and the rows need looking at first.
DO $$
DECLARE
  t text;
  n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'InvoiceAttachment', 'DeviceSpecification', 'RepairTask', 'CustomerApproval',
    'QualityCheck', 'InventoryCategory', 'ReorderRule', 'DocumentTaxLine',
    'PaymentAllocation', 'ConversationMessage', 'CommunicationTemplateVersion',
    'FileAsset'
  ] LOOP
    IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n;
      IF n > 0 THEN
        RAISE EXCEPTION 'Refusing to drop "%": it holds % row(s)', t, n;
      END IF;
    END IF;
  END LOOP;
END $$;

-- DropForeignKey
ALTER TABLE "InvoiceAttachment" DROP CONSTRAINT "InvoiceAttachment_invoiceId_fkey";

-- DropForeignKey
ALTER TABLE "InvoiceAttachment" DROP CONSTRAINT "InvoiceAttachment_uploadedById_fkey";

-- DropForeignKey
ALTER TABLE "PaymentAllocation" DROP CONSTRAINT "PaymentAllocation_orgId_fkey";

-- DropForeignKey
ALTER TABLE "PaymentAllocation" DROP CONSTRAINT "PaymentAllocation_paymentId_fkey";

-- DropTable
DROP TABLE "InvoiceAttachment";

-- DropTable
DROP TABLE "DeviceSpecification";

-- DropTable
DROP TABLE "RepairTask";

-- DropTable
DROP TABLE "CustomerApproval";

-- DropTable
DROP TABLE "QualityCheck";

-- DropTable
DROP TABLE "InventoryCategory";

-- DropTable
DROP TABLE "ReorderRule";

-- DropTable
DROP TABLE "DocumentTaxLine";

-- DropTable
DROP TABLE "PaymentAllocation";

-- DropTable
DROP TABLE "ConversationMessage";

-- DropTable
DROP TABLE "CommunicationTemplateVersion";

-- DropTable
DROP TABLE "FileAsset";

