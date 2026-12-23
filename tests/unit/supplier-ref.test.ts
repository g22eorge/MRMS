/**
 * A supplier's invoice is billed once (owner, 2026-12-23): the same supplier
 * number on a second live bill from that supplier is refused.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { billWithSupplierRef, cleanSupplierRef, duplicateSupplierRefMessage } from "@/lib/procurement/supplier-ref";
import { createOrg, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let otherOrgId: string;
let userId: string;
let supplierId: string;
let otherSupplierId: string;
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "supplier-ref")).id;
  otherOrgId = (await createOrg(db, "supplier-ref-other")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  supplierId = (await db.supplier.create({ data: { orgId, name: "Ref Supplier" } })).id;
  otherSupplierId = (await db.supplier.create({ data: { orgId, name: "Other Supplier" } })).id;
});
afterAll(teardownTestDb);

async function bill(org: string, supplier: string, supplierRef: string | null, status: "POSTED" | "CANCELLED" = "POSTED") {
  const owner = org === orgId ? userId : (await createUser(db, org, { role: "ADMIN" })).id;
  return db.supplierBill.create({
    data: {
      orgId: org, branchId: await mainBranch(db, org), supplierId: supplier, createdById: owner,
      billNumber: `BILL-REF-${Date.now()}-${n++}`, supplierRef, status, subtotal: 1000, totalAmount: 1000,
    },
    select: { id: true, billNumber: true },
  });
}

describe("the supplier's number", () => {
  test("is kept as typed, without stray spaces", () => {
    expect(cleanSupplierRef("  INV  0042 ")).toBe("INV 0042");
    expect(cleanSupplierRef("   ")).toBeNull();
    expect(cleanSupplierRef(null)).toBeNull();
  });

  test("already billed for the same supplier is found, ignoring case", async () => {
    const first = await bill(orgId, supplierId, "INV-77");
    const found = await billWithSupplierRef(db, { orgId, supplierId, supplierRef: "inv-77" });
    expect(found?.id).toBe(first.id);
  });

  test("on a cancelled bill, another supplier's bill or another business is free", async () => {
    await bill(orgId, supplierId, "INV-88", "CANCELLED");
    await bill(orgId, otherSupplierId, "INV-99");
    const otherSupplierForeign = await db.supplier.create({ data: { orgId: otherOrgId, name: "Foreign" } });
    await bill(otherOrgId, otherSupplierForeign.id, "INV-55");
    expect(await billWithSupplierRef(db, { orgId, supplierId, supplierRef: "INV-88" })).toBeNull();
    expect(await billWithSupplierRef(db, { orgId, supplierId, supplierRef: "INV-99" })).toBeNull();
    expect(await billWithSupplierRef(db, { orgId, supplierId, supplierRef: "INV-55" })).toBeNull();
  });

  test("a bill being edited does not clash with itself", async () => {
    const own = await bill(orgId, supplierId, "INV-66");
    expect(await billWithSupplierRef(db, { orgId, supplierId, supplierRef: "INV-66", exceptBillId: own.id })).toBeNull();
  });

  test("a bill without a number never clashes", async () => {
    await bill(orgId, supplierId, null);
    expect(await billWithSupplierRef(db, { orgId, supplierId, supplierRef: null })).toBeNull();
  });

  test("the refusal names the bill it is already on", () => {
    expect(duplicateSupplierRefMessage("INV-77", "EIS-BILL-2612-0004")).toBe("Supplier invoice INV-77 is already on bill BILL-2612-0004.");
  });
});

describe("a new bill", () => {
  const actions = readFileSync("app/(app)/inventory/supplier-bills/actions.ts", "utf8");
  test("is refused before it is written, and again inside the transaction", () => {
    expect(actions).toContain("billWithSupplierRef(prisma, { orgId, supplierId, supplierRef })");
    expect(actions).toContain("billWithSupplierRef(tx, { orgId, supplierId, supplierRef })");
    expect(actions).toContain("error instanceof DuplicateSupplierRef");
  });
});
