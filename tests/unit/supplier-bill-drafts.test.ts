/**
 * A draft bill is still being typed in: it is not owed, cannot be paid and is
 * not in the VAT return until it is posted. A bill can be changed until money
 * has been paid on it.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { billEditable, billStatusLabel, BOOKED_BILL_STATUSES, OWED_BILL_STATUSES } from "@/lib/procurement/bill-status";
import { recordSupplierPayment } from "@/lib/commercial/supplier-payments";
import { loadVatFigures } from "@/lib/finance/vat";
import { createOrg, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let supplierId: string;
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "bill-drafts")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  supplierId = (await db.supplier.create({ data: { orgId, name: "Draft Supplier" } })).id;
});
afterAll(teardownTestDb);

const DAY = new Date("2026-11-15T12:00:00Z");

async function bill(status: "DRAFT" | "POSTED", taxAmount = 180) {
  return db.supplierBill.create({
    data: {
      orgId, branchId: await mainBranch(db, orgId), supplierId, createdById: userId, currency: "UGX",
      billNumber: `BILL-DRAFT-${Date.now()}-${n++}`, status, subtotal: 1000, taxAmount, totalAmount: 1000 + taxAmount, issuedAt: DAY,
    },
    select: { id: true },
  });
}

describe("which bills are money", () => {
  test("a draft is neither owed nor booked", () => {
    expect(OWED_BILL_STATUSES).toEqual(["POSTED", "PART_PAID"]);
    expect(BOOKED_BILL_STATUSES).not.toContain("DRAFT");
    expect(BOOKED_BILL_STATUSES).not.toContain("CANCELLED");
    expect(billStatusLabel("DRAFT")).toBe("Draft");
    expect(billStatusLabel("POSTED")).toBe("To pay");
  });

  test("a bill can be changed until something is paid on it", () => {
    expect(billEditable({ status: "DRAFT", paidAmount: 0 })).toBe(true);
    expect(billEditable({ status: "POSTED", paidAmount: 0 })).toBe(true);
    expect(billEditable({ status: "POSTED", paidAmount: 1 })).toBe(false);
    expect(billEditable({ status: "PART_PAID", paidAmount: 500 })).toBe(false);
    expect(billEditable({ status: "CANCELLED", paidAmount: 0 })).toBe(false);
  });

  test("a draft cannot be paid; a posted bill can", async () => {
    const draft = await bill("DRAFT");
    const refused = await db.$transaction((tx) => recordSupplierPayment(tx, { orgId, userId, billId: draft.id, amount: 100, baseCurrency: "UGX", method: "CASH" }));
    expect(refused.status).toBe("NOT_FOUND");
    expect((await db.supplierPayment.count({ where: { billId: draft.id } }))).toBe(0);

    const posted = await bill("POSTED");
    const paid = await db.$transaction((tx) => recordSupplierPayment(tx, { orgId, userId, billId: posted.id, amount: 100, baseCurrency: "UGX", method: "CASH" }));
    expect(paid.status).toBe("RECORDED");
  });

  test("a draft's VAT is not claimed until it is posted", async () => {
    const window = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-11-30T23:59:59Z") };
    const before = await loadVatFigures({ orgId, baseCurrency: "UGX", ...window });
    const draft = await bill("DRAFT", 360);
    expect((await loadVatFigures({ orgId, baseCurrency: "UGX", ...window })).purchases.vat).toBe(before.purchases.vat);
    await db.supplierBill.update({ where: { id: draft.id }, data: { status: "POSTED" } });
    expect((await loadVatFigures({ orgId, baseCurrency: "UGX", ...window })).purchases.vat).toBe(before.purchases.vat + 360);
  });
});

describe("the screens and actions", () => {
  const actions = readFileSync("app/(app)/inventory/supplier-bills/actions.ts", "utf8");
  const list = readFileSync("app/(app)/inventory/supplier-bills/page.tsx", "utf8");
  const suppliers = readFileSync("app/(app)/inventory/suppliers/page.tsx", "utf8");
  const supplier = readFileSync("app/(app)/inventory/suppliers/[id]/page.tsx", "utf8");

  test("an edit claims the bill only while nothing is paid on it", () => {
    expect(actions).toContain('where: { id: bill.id, orgId, status: { in: ["DRAFT", "POSTED"] }, paidAmount: 0 }');
    expect(actions).toContain("exceptBillId: bill.id");
    expect(actions).toContain('action: "SUPPLIER_BILL_EDITED"');
  });

  test("posting moves a draft only", () => {
    expect(actions).toContain('where: { id, orgId, ...branchWhere(user), status: "DRAFT" }');
  });

  test("totals and overdue counts leave drafts out", () => {
    expect(list).toContain(`"status"::text IN ('POSTED', 'PART_PAID')`);
    for (const src of [list, suppliers, supplier]) expect(src).not.toMatch(/notIn: \["PAID", "CANCELLED"\]/);
    expect(suppliers).not.toContain('status: { not: "CANCELLED" } },\n        _sum');
  });
});
