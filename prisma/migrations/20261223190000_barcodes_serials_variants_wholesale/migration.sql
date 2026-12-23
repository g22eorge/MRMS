-- Barcodes, serial numbers, variants, packs, wholesale prices and credit
-- limits (ADR-015). Only adds: every new column is null or has a default, so
-- existing items, clients and sales behave as before.

-- CreateEnum
CREATE TYPE "ItemSerialStatus" AS ENUM ('IN_STOCK', 'IN_TRANSIT', 'SOLD', 'USED', 'SUPPLIER_RETURN', 'WRITTEN_OFF');

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "creditLimit" DECIMAL(18,2),
ADD COLUMN     "wholesale" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Part" ADD COLUMN     "barcode" TEXT,
ADD COLUMN     "groupId" TEXT,
ADD COLUMN     "packBarcode" TEXT,
ADD COLUMN     "packName" TEXT,
ADD COLUMN     "packSize" INTEGER,
ADD COLUMN     "trackSerials" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "variantLabel" TEXT,
ADD COLUMN     "wholesaleMinQty" INTEGER,
ADD COLUMN     "wholesalePrice" DECIMAL(18,2);

-- AlterTable
ALTER TABLE "PartStockTransaction" ADD COLUMN     "serials" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "creditAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SaleItem" ADD COLUMN     "locationId" TEXT,
ADD COLUMN     "packName" TEXT;

-- CreateTable
CREATE TABLE "ItemGroup" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "optionNames" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItemGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItemSerial" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "serial" TEXT NOT NULL,
    "status" "ItemSerialStatus" NOT NULL DEFAULT 'IN_STOCK',
    "locationId" TEXT,
    "grnId" TEXT,
    "saleItemId" TEXT,
    "invoiceLineId" TEXT,
    "jobId" TEXT,
    "transferId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItemSerial_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ItemGroup_orgId_idx" ON "ItemGroup"("orgId");

-- CreateIndex
CREATE INDEX "ItemSerial_orgId_serial_idx" ON "ItemSerial"("orgId", "serial");

-- CreateIndex
CREATE INDEX "ItemSerial_partId_status_locationId_idx" ON "ItemSerial"("partId", "status", "locationId");

-- CreateIndex
CREATE INDEX "ItemSerial_saleItemId_idx" ON "ItemSerial"("saleItemId");

-- CreateIndex
CREATE INDEX "ItemSerial_invoiceLineId_idx" ON "ItemSerial"("invoiceLineId");

-- CreateIndex
CREATE INDEX "ItemSerial_jobId_idx" ON "ItemSerial"("jobId");

-- CreateIndex
CREATE INDEX "ItemSerial_transferId_idx" ON "ItemSerial"("transferId");

-- CreateIndex
CREATE UNIQUE INDEX "ItemSerial_orgId_partId_serial_key" ON "ItemSerial"("orgId", "partId", "serial");

-- CreateIndex
CREATE INDEX "Part_groupId_idx" ON "Part"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "Part_orgId_barcode_key" ON "Part"("orgId", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "Part_orgId_packBarcode_key" ON "Part"("orgId", "packBarcode");

-- AddForeignKey
ALTER TABLE "Part" ADD CONSTRAINT "Part_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ItemGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemGroup" ADD CONSTRAINT "ItemGroup_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemSerial" ADD CONSTRAINT "ItemSerial_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemSerial" ADD CONSTRAINT "ItemSerial_partId_fkey" FOREIGN KEY ("partId") REFERENCES "Part"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemSerial" ADD CONSTRAINT "ItemSerial_saleItemId_fkey" FOREIGN KEY ("saleItemId") REFERENCES "SaleItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
