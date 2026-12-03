import { describe, it, expect } from "bun:test";
import { readFileSync } from "node:fs";

/**
 * Source-level guards on the procurement and stock actions. These paths need a
 * database to run, so the tests pin the shape that makes them safe.
 */

const read = (p: string) => readFileSync(p, "utf8");
const po = read("app/(app)/inventory/purchase-orders/actions.ts");
const bills = read("app/(app)/inventory/supplier-bills/actions.ts");
const requests = read("app/(app)/inventory/purchase-requests/actions.ts");
const suppliers = read("app/(app)/inventory/suppliers/actions.ts");
const locations = read("app/(app)/inventory/locations/actions.ts");
const inventory = read("app/(app)/inventory/actions.ts");
const counts = read("app/(app)/inventory/stock-counts/actions.ts");
const docs = read("app/api/procurement/documents/[kind]/[id]/route.ts");

function body(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}`);
  expect(start).toBeGreaterThan(-1);
  const next = src.indexOf("\nexport async function ", start + 1);
  return src.slice(start, next === -1 ? undefined : next);
}

describe("GRN reversal is all or nothing", () => {
  const fn = body(po, "reverseGoodsReceivedAction");
  it("refuses by throwing inside the transaction, not by returning", () => {
    const tx = fn.slice(fn.indexOf("prisma.$transaction"), fn.indexOf("} catch (err)"));
    expect(tx).not.toMatch(/return \{ error:/);
    expect(tx).toContain("throw new GrnReversalError");
    expect(fn).toContain("err instanceof GrnReversalError");
  });
  it("a line the stock module refuses rolls the whole reversal back", () => {
    // Stock moves only through moveStock; its refusal is rethrown inside the
    // transaction, so earlier lines are undone (behaviour: stock-moves.test.ts).
    expect(fn).not.toContain("decrement:");
    expect(fn).toContain("await moveStock(tx");
    expect(fn).toMatch(/err instanceof StockRefused[\s\S]{0,120}throw new GrnReversalError/);
  });
});

describe("supplier bill payments", () => {
  const pay = body(bills, "createSupplierPaymentAction");
  // The payment itself is recorded by lib/commercial/supplier-payments.ts
  // (behaviour covered in supplier-payments.test.ts).
  const record = read("lib/commercial/supplier-payments.ts");
  it("increments paid atomically and re-checks for overpay", () => {
    expect(record).toContain("paidAmount: { increment: amount }");
    expect(record).toMatch(/updated\.paidAmount > updated\.totalAmount/);
    expect(pay).toContain("recordSupplierPayment(tx");
  });
  it("tells the user why a payment was refused, on the bill page", () => {
    expect(pay).toContain("redirect(flashError(billPath, OVER))");
    expect(pay).toContain('result.status === "DUPLICATE"');
  });
  it("audits a payment deletion only when one happened", () => {
    const del = body(bills, "deleteSupplierPaymentAction");
    expect(del).toMatch(/if \(deleted\) await writeSystemAuditEvent/);
  });
});

describe("purchase request conversion", () => {
  const convert = body(requests, "convertPurchaseRequestToPoAction");
  it("claims the approved request inside the transaction before creating the PO", () => {
    const claim = convert.indexOf('where: { id, orgId, status: "APPROVED" },\n        data: { status: "CONVERTED"');
    expect(claim).toBeGreaterThan(-1);
    expect(claim).toBeLessThan(convert.indexOf("tx.purchaseOrder.create"));
    expect(convert).toContain("claimed.count === 0");
  });
  it("explains refusals instead of returning silently", () => {
    expect(convert).not.toMatch(/\) return;\n/);
    expect(convert).toContain("flashError(requestPath");
  });
  it("raises the PO in the org's base currency", () => {
    expect(convert).toContain("currency: org.baseCurrency");
    expect(body(po, "createPurchaseOrderAction")).toContain("currency: org.baseCurrency");
  });
});

describe("ids from forms are checked against the org", () => {
  it("purchase requests check part ids", () => {
    expect(body(requests, "createPurchaseRequestAction")).toContain("partsBelongToOrg(orgId");
    expect(body(requests, "convertPurchaseRequestToPoAction")).toContain("partsBelongToOrg(orgId");
  });
  it("supplier prices check part ids", () => {
    for (const name of ["createSupplierPriceAction", "updateSupplierPriceAction"]) {
      expect(body(suppliers, name)).toContain("prisma.part.findFirst({ where: { id: partId, orgId }");
    }
  });
  it("stock locations check branch ids", () => {
    for (const name of ["createStockLocationAction", "updateStockLocationAction"]) {
      expect(body(locations, name)).toContain("branchBelongsToOrg(orgId, branchId)");
    }
  });
});

describe("redirects and errors reach the user", () => {
  it("adjustStockAction does not redirect inside its try", () => {
    const fn = body(inventory, "adjustStockAction");
    const tryBlock = fn.slice(fn.indexOf("try {"), fn.indexOf("} catch (err)"));
    expect(tryBlock).not.toContain("redirect(");
  });
  it("stock count approval maps refusals to a redirect", () => {
    const fn = body(counts, "approveStockCountAction");
    // The refusal is thrown by the stock-count module the action calls.
    expect(read("lib/inventory/stock-count.ts")).toContain("throw new StockCountRefused");
    expect(fn).toContain("err instanceof StockCountRefused");
  });
});

describe("procurement documents use the org's own name and currency", () => {
  it("has no hard-coded company or currency", () => {
    expect(docs).not.toContain('"Eagle Info Repair Manager"');
    expect(docs).not.toContain('"UGX"');
    expect(docs).toContain("org.baseCurrency");
  });
});

describe("request to purchase order", () => {
  it("takes a PO number only after the request has been claimed", () => {
    const src = read("app/(app)/inventory/purchase-requests/actions.ts");
    const fn = src.slice(src.indexOf("export async function convertPurchaseRequestToPoAction"));
    const claim = fn.indexOf('data: { status: "CONVERTED"');
    const refused = fn.indexOf("if (claimed.count === 0) throw new ConvertRefused");
    const number = fn.indexOf('nextUniversalNumber(orgId, "PO")');
    expect(claim).toBeGreaterThan(-1);
    expect(refused).toBeGreaterThan(claim);
    // A refused double submit never reaches the counter.
    expect(number).toBeGreaterThan(refused);
  });
});
