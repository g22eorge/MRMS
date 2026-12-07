import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { prisma } from "@/lib/prisma";

// ADR-012, last step: a job, invoice, payment and the other branch-owned
// records cannot exist without a branch. The database refuses a missing one,
// and a branch that still has records cannot be deleted from under them.

const stamp = Date.now();
const orgId = `org_brq_${stamp}`;
const branchId = `br_brq_${stamp}`;
const userId = `u_brq_${stamp}`;
const clientId = `c_brq_${stamp}`;
const jobId = `j_brq_${stamp}`;
const invoiceId = `inv_brq_${stamp}`;
const paymentId = `pay_brq_${stamp}`;

const MIGRATION = join(
  process.cwd(),
  "prisma/migrations/20261207200000_require_branch_on_business_records/migration.sql",
);

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "Branch required", slug: orgId } });
  await prisma.branch.create({ data: { id: branchId, orgId, name: "Main", isDefault: true } });
  await prisma.user.create({ data: { id: userId, orgId, email: `${userId}@example.test`, name: "BRQ", role: "ADMIN" } });
  await prisma.client.create({ data: { id: clientId, orgId, fullName: "BRQ client", phone: `07${String(stamp).slice(-8)}` } });
  await prisma.job.create({
    data: {
      id: jobId, orgId, branchId, jobNumber: `T-BRQ-${stamp}`, clientId, createdById: userId,
      deviceType: "TABLET", brand: "B", model: "M", issueDescription: "x",
    },
  });
  await prisma.invoice.create({ data: { id: invoiceId, orgId, branchId, jobId, invoiceNumber: `T-BRQ-INV-${stamp}`, totalAmount: 100 } });
  await prisma.payment.create({ data: { id: paymentId, orgId, branchId, invoiceId, amount: 40 } });
});

afterAll(async () => {
  await prisma.payment.deleteMany({ where: { orgId } });
  await prisma.invoice.deleteMany({ where: { orgId } });
  await prisma.job.deleteMany({ where: { orgId } });
  await prisma.client.deleteMany({ where: { orgId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.branch.deleteMany({ where: { orgId } });
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.$disconnect();
});

/** The Postgres error code a raw statement fails with, or null if it succeeded. */
async function sqlState(sql: string, ...params: unknown[]): Promise<string | null> {
  try {
    await prisma.$executeRawUnsafe(sql, ...params);
    return null;
  } catch (error) {
    const meta = (error as { meta?: { code?: string } }).meta;
    return meta?.code ?? String((error as Error).message);
  }
}

describe("a record without a branch", () => {
  test("is refused by the database for a job, an invoice and a payment", async () => {
    // 23502: not_null_violation.
    expect(await sqlState(`UPDATE "Job" SET "branchId" = NULL WHERE "id" = $1`, jobId)).toBe("23502");
    expect(await sqlState(`UPDATE "Invoice" SET "branchId" = NULL WHERE "id" = $1`, invoiceId)).toBe("23502");
    expect(await sqlState(`UPDATE "Payment" SET "branchId" = NULL WHERE "id" = $1`, paymentId)).toBe("23502");

    const kept = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { branchId: true } });
    expect(kept.branchId).toBe(branchId);
  });

  test("cannot be created through the client either", async () => {
    const refused = async (write: () => Promise<unknown>) => write().then(() => false, () => true);
    expect(await refused(() => prisma.invoice.create({ data: { orgId, invoiceNumber: `T-BRQ-NONE-${stamp}`, totalAmount: 1 } as never }))).toBe(true);
    expect(await refused(() => prisma.payment.create({ data: { orgId, amount: 1 } as never }))).toBe(true);
    expect(await prisma.invoice.count({ where: { orgId } })).toBe(1);
    expect(await prisma.payment.count({ where: { orgId } })).toBe(1);
  });

  test("a branch that still has records cannot be deleted", async () => {
    // 23001: restrict_violation (ON DELETE RESTRICT replaced SET NULL).
    expect(await sqlState(`DELETE FROM "Branch" WHERE "id" = $1`, branchId)).toBe("23001");
    expect(await prisma.branch.count({ where: { id: branchId } })).toBe(1);
  });
});

describe("the migration", () => {
  const sql = readFileSync(MIGRATION, "utf8");
  const firstSetNotNull = sql.indexOf("SET NOT NULL");

  test("checks for records with no branch before making the column required", () => {
    const check = sql.indexOf(`WHERE "branchId" IS NULL', t) INTO missing`);
    expect(check).toBeGreaterThan(-1);
    expect(firstSetNotNull).toBeGreaterThan(check);
  });

  test("checks for records on a missing branch or a branch of another business before making it required", () => {
    const check = sql.indexOf(`(b."id" IS NULL OR b."orgId" <> r."orgId")`);
    expect(check).toBeGreaterThan(-1);
    expect(firstSetNotNull).toBeGreaterThan(check);
    expect(sql).toContain("RAISE EXCEPTION");
  });

  test("covers every required table and leaves User, StockLocation and SalesTarget optional", () => {
    for (const table of [
      "Job", "Invoice", "Payment", "Refund", "CreditNote", "Sale", "DeliveryNote", "RepairRequest",
      "PurchaseRequest", "PurchaseOrder", "GoodsReceived", "SupplierBill", "SupplierPayment", "StockCount",
      "WarrantyClaim", "StockTransfer", "Expense", "ExpensePayment", "Receipt", "CashierShift", "Complaint",
      "Lead", "Quotation", "FieldVisit",
    ]) {
      expect(sql).toContain(`ALTER TABLE "${table}" ALTER COLUMN "branchId" SET NOT NULL;`);
    }
    for (const table of ["User", "StockLocation", "SalesTarget"]) {
      expect(sql).not.toContain(`ALTER TABLE "${table}" ALTER COLUMN "branchId" SET NOT NULL;`);
    }
    expect(sql).not.toMatch(/DELETE FROM/i);
  });
});
