-- The supplier's own invoice, or another paper, kept with a bill.
CREATE TABLE "SupplierBillFile" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "storageKey" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupplierBillFile_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SupplierBillFile_billId_idx" ON "SupplierBillFile"("billId");
CREATE INDEX "SupplierBillFile_orgId_idx" ON "SupplierBillFile"("orgId");

ALTER TABLE "SupplierBillFile" ADD CONSTRAINT "SupplierBillFile_billId_fkey" FOREIGN KEY ("billId") REFERENCES "SupplierBill"("id") ON DELETE CASCADE ON UPDATE CASCADE;
