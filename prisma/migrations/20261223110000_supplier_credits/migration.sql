-- Supplier credit notes: goods sent back or a price corrected after a bill.
-- AlterEnum
ALTER TYPE "StockSourceType" ADD VALUE 'SUPPLIER_RETURN';

-- AlterTable
ALTER TABLE "SupplierBill" ADD COLUMN     "creditedAmount" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "SupplierCredit" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "creditNumber" TEXT NOT NULL,
    "supplierRef" TEXT,
    "supplierId" TEXT NOT NULL,
    "billId" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'UGX',
    "exchangeRateToBase" DECIMAL(12,6),
    "subtotal" DECIMAL(18,2) NOT NULL,
    "taxAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(18,2) NOT NULL,
    "usedAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "reason" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierCredit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierCreditItem" (
    "id" TEXT NOT NULL,
    "creditId" TEXT NOT NULL,
    "grnItemId" TEXT,
    "partId" TEXT,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitCost" DECIMAL(18,2) NOT NULL,
    "lineTotal" DECIMAL(18,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierCreditItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierCreditUse" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "creditId" TEXT NOT NULL,
    "billId" TEXT,
    "amount" DECIMAL(18,2) NOT NULL,
    "method" "PaymentMethod",
    "reference" TEXT,
    "usedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierCreditUse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupplierCredit_creditNumber_key" ON "SupplierCredit"("creditNumber");

-- CreateIndex
CREATE INDEX "SupplierCredit_orgId_issuedAt_idx" ON "SupplierCredit"("orgId", "issuedAt");

-- CreateIndex
CREATE INDEX "SupplierCredit_supplierId_idx" ON "SupplierCredit"("supplierId");

-- CreateIndex
CREATE INDEX "SupplierCredit_billId_idx" ON "SupplierCredit"("billId");

-- CreateIndex
CREATE INDEX "SupplierCreditItem_creditId_idx" ON "SupplierCreditItem"("creditId");

-- CreateIndex
CREATE INDEX "SupplierCreditItem_grnItemId_idx" ON "SupplierCreditItem"("grnItemId");

-- CreateIndex
CREATE INDEX "SupplierCreditUse_creditId_idx" ON "SupplierCreditUse"("creditId");

-- CreateIndex
CREATE INDEX "SupplierCreditUse_billId_idx" ON "SupplierCreditUse"("billId");

-- CreateIndex
CREATE INDEX "SupplierCreditUse_orgId_usedAt_idx" ON "SupplierCreditUse"("orgId", "usedAt");

-- AddForeignKey
ALTER TABLE "SupplierCredit" ADD CONSTRAINT "SupplierCredit_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCredit" ADD CONSTRAINT "SupplierCredit_billId_fkey" FOREIGN KEY ("billId") REFERENCES "SupplierBill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCreditItem" ADD CONSTRAINT "SupplierCreditItem_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "SupplierCredit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCreditUse" ADD CONSTRAINT "SupplierCreditUse_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "SupplierCredit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCreditUse" ADD CONSTRAINT "SupplierCreditUse_billId_fkey" FOREIGN KEY ("billId") REFERENCES "SupplierBill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

