-- Salaries: what each person is paid, advances and payslips (ADR-017).
-- Only adds three tables; nothing existing changes.

-- CreateTable
CREATE TABLE "StaffPay" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "monthlyPay" DECIMAL(18,2) NOT NULL,
    "paye" BOOLEAN NOT NULL DEFAULT false,
    "nssf" BOOLEAN NOT NULL DEFAULT false,
    "method" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "tin" TEXT,
    "nssfNumber" TEXT,
    "stoppedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffPay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffAdvance" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "staffPayId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "givenAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "expenseId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),
    "undoneById" TEXT,

    CONSTRAINT "StaffAdvance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payslip" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "staffPayId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tin" TEXT,
    "nssfNumber" TEXT,
    "basicPay" DECIMAL(18,2) NOT NULL,
    "extraPay" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "extraNote" TEXT,
    "paye" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "nssfEmployee" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "nssfEmployer" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "advanceTaken" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "netPay" DECIMAL(18,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "expenseId" TEXT,
    "payeExpenseId" TEXT,
    "nssfExpenseId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),
    "undoneById" TEXT,
    "undoReason" TEXT,
    "activeKey" TEXT,

    CONSTRAINT "Payslip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffPay_userId_key" ON "StaffPay"("userId");

-- CreateIndex
CREATE INDEX "StaffPay_orgId_stoppedAt_idx" ON "StaffPay"("orgId", "stoppedAt");

-- CreateIndex
CREATE INDEX "StaffPay_orgId_branchId_idx" ON "StaffPay"("orgId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "StaffAdvance_expenseId_key" ON "StaffAdvance"("expenseId");

-- CreateIndex
CREATE INDEX "StaffAdvance_orgId_givenAt_idx" ON "StaffAdvance"("orgId", "givenAt");

-- CreateIndex
CREATE INDEX "StaffAdvance_staffPayId_idx" ON "StaffAdvance"("staffPayId");

-- CreateIndex
CREATE UNIQUE INDEX "Payslip_expenseId_key" ON "Payslip"("expenseId");

-- CreateIndex
CREATE UNIQUE INDEX "Payslip_activeKey_key" ON "Payslip"("activeKey");

-- CreateIndex
CREATE INDEX "Payslip_orgId_month_idx" ON "Payslip"("orgId", "month");

-- CreateIndex
CREATE INDEX "Payslip_staffPayId_idx" ON "Payslip"("staffPayId");

-- CreateIndex
CREATE INDEX "Payslip_payeExpenseId_idx" ON "Payslip"("payeExpenseId");

-- CreateIndex
CREATE INDEX "Payslip_nssfExpenseId_idx" ON "Payslip"("nssfExpenseId");

-- AddForeignKey
ALTER TABLE "StaffPay" ADD CONSTRAINT "StaffPay_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffPay" ADD CONSTRAINT "StaffPay_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffPay" ADD CONSTRAINT "StaffPay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAdvance" ADD CONSTRAINT "StaffAdvance_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAdvance" ADD CONSTRAINT "StaffAdvance_staffPayId_fkey" FOREIGN KEY ("staffPayId") REFERENCES "StaffPay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAdvance" ADD CONSTRAINT "StaffAdvance_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAdvance" ADD CONSTRAINT "StaffAdvance_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_staffPayId_fkey" FOREIGN KEY ("staffPayId") REFERENCES "StaffPay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_payeExpenseId_fkey" FOREIGN KEY ("payeExpenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_nssfExpenseId_fkey" FOREIGN KEY ("nssfExpenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

