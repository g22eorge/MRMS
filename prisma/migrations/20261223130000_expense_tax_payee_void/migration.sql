-- Expenses: VAT, tax withheld, payee and TIN, booked as owed, void (owner, 2026-12-23).
ALTER TABLE "Expense"
  ADD COLUMN "taxAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "withholdingAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "payee" TEXT,
  ADD COLUMN "payeeTin" TEXT,
  ADD COLUMN "bookedAt" TIMESTAMP(3),
  ADD COLUMN "voidedAt" TIMESTAMP(3),
  ADD COLUMN "voidedById" TEXT,
  ADD COLUMN "voidReason" TEXT,
  ADD COLUMN "voidLockedThrough" TIMESTAMP(3);

ALTER TABLE "ExpensePayment"
  ADD COLUMN "taxShare" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "withheld" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "onAccount" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "ExpenseFile" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "storageKey" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExpenseFile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExpenseFile_expenseId_idx" ON "ExpenseFile"("expenseId");
CREATE INDEX "ExpenseFile_orgId_idx" ON "ExpenseFile"("orgId");
ALTER TABLE "ExpenseFile" ADD CONSTRAINT "ExpenseFile_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE CASCADE ON UPDATE CASCADE;
