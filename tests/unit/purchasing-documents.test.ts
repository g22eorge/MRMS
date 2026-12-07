import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { renderToBuffer } from "@react-pdf/renderer";
import { readFileSync } from "node:fs";
import { createElement } from "react";

import { branchWhere } from "@/lib/branches/scope";
import {
  goodsReceivedBody, purchaseOrderBody, purchaseRequestBody, purchasingFilename, renderPurchasingPdf, supplierBillBody,
} from "@/lib/pdf/generate-purchasing";
import { PurchasingDocument } from "@/lib/pdf/PurchasingDocument";
import { prisma } from "@/lib/prisma";

// The four purchasing documents as house-style PDFs (review item X11).

const branding = { companyName: "Sample Repairs", companyAddressLine1: "Plot 1", companyAddressLine2: "", companyContacts: "0700 000000" };
const supplier = { name: "WeTech Supplies", contactName: "Agnes", email: null, phone: "+256 772 000 111", address: null };
const day = new Date("2026-12-05T08:00:00Z");
const items = [
  { description: "Laptop battery", quantity: 2, cost: 180_000 },
  { description: "SSD 512GB", quantity: 1, cost: 250_000 },
];

const samples = {
  "purchase-request": purchaseRequestBody({
    requestNumber: "PR-0042", status: "SUBMITTED", priority: "HIGH", createdAt: day, neededBy: null,
    reason: "Stock for December", notes: null, reviewNote: null, supplier, requestedBy: { name: "Alice" },
    reviewedBy: null, convertedPo: null,
    items: items.map((i) => ({ description: i.description, quantity: i.quantity, estimatedUnitCost: i.cost })),
  }, "UGX"),
  "purchase-order": purchaseOrderBody({
    id: "cpo0000abc123", reference: "PO-0007", status: "ORDERED", currency: "UGX", createdAt: day, orderedAt: day,
    expectedAt: null, notes: null, supplier, branch: { name: "Main", address: null, phone: null }, purchaseRequests: [],
    items: items.map((i) => ({ description: i.description, qtyOrdered: i.quantity, unitCost: i.cost, part: { sku: "BAT-1" } })),
  }, "UGX", { name: "Sample Repairs", address: "Plot 1" }),
  "goods-received": goodsReceivedBody({
    grnNumber: "GRN-0019", status: "POSTED", receivedAt: day, note: null, supplier,
    po: { id: "cpo0000abc123", reference: "PO-0007", items: [{ id: "poi1", qtyOrdered: 2 }] },
    location: { name: "Main store", code: null }, createdBy: { name: "Brian" },
    items: [{ description: "Laptop battery", quantity: 2, poItemId: "poi1" }, { description: "SSD 512GB", quantity: 1, poItemId: null }],
  }),
  "supplier-bill": supplierBillBody({
    billNumber: "BILL-0031", supplierRef: "WT-88213", status: "POSTED", currency: "USD", issuedAt: day, dueAt: null,
    subtotal: 610, taxAmount: 0, totalAmount: 610, paidAmount: 200, notes: null, supplier, po: null, grn: null,
    items: [{ description: "Laptop battery", quantity: 2, unitCost: 180, lineTotal: 360 }, { description: "SSD 512GB", quantity: 1, unitCost: 250, lineTotal: 250 }],
  }, "USD"),
};

async function render(body: (typeof samples)[keyof typeof samples]) {
  return Buffer.from(await renderToBuffer(createElement(PurchasingDocument, { ...body, branding }) as never));
}

describe("each purchasing document from sample data", () => {
  for (const [kind, body] of Object.entries(samples)) {
    test(`${kind} renders a one-page PDF`, async () => {
      const pdf = await render(body);
      expect(pdf.subarray(0, 4).toString("latin1")).toBe("%PDF");
      expect((pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length).toBe(1);
    });

    test(`${kind} carries its number and supplier, and no placeholder`, () => {
      expect(body.number).toMatch(/^(PR|PO|GRN|BILL)-/);
      const text = JSON.stringify(body);
      expect(text).toContain("WeTech Supplies");
      expect(text).not.toContain("N/A");
      expect(text).not.toContain("undefined");
    });
  }

  test("the totals are the document's own", () => {
    expect(samples["purchase-request"].totals.at(-1)?.value).toBe("UGX 610,000");
    expect(samples["purchase-order"].totals.at(-1)?.value).toBe("UGX 610,000");
    expect(samples["purchase-order"].rows[0].sub).toBe("SKU: BAT-1");
    expect(samples["goods-received"].rows.map((r) => r.cells)).toEqual([{ ordered: "2", received: "2" }, { ordered: "", received: "1" }]);
    const bill = samples["supplier-bill"];
    expect(bill.totals.map((t) => t.label)).toEqual(["Sub total", "Total", "Paid", "Balance due"]);
    expect(bill.totals.at(-1)?.value).toBe("USD 410.00");
    expect(bill.paidStamp).toBeNull();
  });

  test("a settled bill is marked Paid, a draft is marked as not final", () => {
    const paid = supplierBillBody({ ...billRecord(), status: "PAID", paidAmount: 610 }, "UGX");
    expect(paid.paidStamp).toBe("Paid");
    expect(paid.headline?.label).toBe("Amount paid");
    const draft = supplierBillBody({ ...billRecord(), status: "DRAFT", paidAmount: 610 }, "UGX");
    expect(draft.paidStamp).toBeNull();
    expect(draft.statusMark).toBe("Draft: not yet issued");
  });

  test("names the file after the document", () => {
    expect(purchasingFilename("purchase-order", "EIS/PO/2026/12/0007")).toBe("purchase-order-EIS-PO-2026-12-0007.pdf");
  });
});

function billRecord() {
  return {
    billNumber: "BILL-1", supplierRef: null, status: "POSTED", currency: "UGX", issuedAt: day, dueAt: null,
    subtotal: 610, taxAmount: 0, totalAmount: 610, paidAmount: 0, notes: null, supplier, po: null, grn: null, items: [],
  };
}

describe("the print route", () => {
  const route = readFileSync("app/api/procurement/documents/[kind]/[id]/route.ts", "utf8");

  test("answers with a PDF, inline unless asked to download", () => {
    expect(route).toContain("pdfAttachmentResponse(result.buffer, result.filename, pdfInline(request.nextUrl.searchParams))");
  });

  test("keeps its access checks and the branch limit", () => {
    expect(route).toContain('apiModuleDenied(orgId, "PURCHASE_ORDERS")');
    expect(route).toContain("can.manageInventory(user)");
    expect(route).toContain("const branch = branchWhere(user);");
    expect(route).toContain("renderPurchasingPdf({ kind, id, orgId, branch,");
    expect(readFileSync("lib/pdf/generate-purchasing.ts", "utf8")).toContain("const where = { id, orgId, ...branch };");
  });
});

// ── Lookup on the scratch database ─────────────────────────────────────────

const stamp = Date.now();
const orgId = `org_pdoc_${stamp}`;
const otherOrgId = `org_pdoc_o_${stamp}`;
const northId = `br_pdn_${stamp}`;
const southId = `br_pds_${stamp}`;
const userId = `u_pdoc_${stamp}`;
const supplierId = `sup_pdoc_${stamp}`;
const locationId = `loc_pdoc_${stamp}`;
const ids = { "purchase-request": `pr_${stamp}`, "purchase-order": `po_${stamp}`, "goods-received": `grn_${stamp}`, "supplier-bill": `bill_${stamp}` } as const;

const limited = { role: "OPS", branchId: northId };
const admin = { role: "ADMIN", branchId: northId };

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "Purchasing docs", slug: orgId } });
  await prisma.organization.create({ data: { id: otherOrgId, name: "Other business", slug: otherOrgId } });
  await prisma.branch.create({ data: { id: northId, orgId, name: "North", isDefault: true } });
  await prisma.branch.create({ data: { id: southId, orgId, name: "South" } });
  await prisma.user.create({ data: { id: userId, name: "Staff", email: `${orgId}@example.test`, orgId, role: "ADMIN" } });
  await prisma.supplier.create({ data: { id: supplierId, orgId, name: "WeTech Supplies" } });
  await prisma.stockLocation.create({ data: { id: locationId, orgId, branchId: southId, name: "South store" } });
  // Every record on the South branch.
  await prisma.purchaseRequest.create({ data: { id: ids["purchase-request"], orgId, branchId: southId, requestNumber: `T-PR-${stamp}`, requestedById: userId, supplierId } });
  await prisma.purchaseOrder.create({ data: { id: ids["purchase-order"], orgId, branchId: southId, supplierId, reference: `T-PO-${stamp}` } });
  await prisma.goodsReceived.create({ data: { id: ids["goods-received"], orgId, branchId: southId, grnNumber: `T-GRN-${stamp}`, supplierId, locationId, createdById: userId } });
  await prisma.supplierBill.create({ data: { id: ids["supplier-bill"], orgId, branchId: southId, billNumber: `T-BILL-${stamp}`, supplierId, subtotal: 50, totalAmount: 50, createdById: userId } });
});

afterAll(async () => {
  await prisma.supplierBill.deleteMany({ where: { orgId } });
  await prisma.goodsReceived.deleteMany({ where: { orgId } });
  await prisma.purchaseRequest.deleteMany({ where: { orgId } });
  await prisma.purchaseOrder.deleteMany({ where: { orgId } });
  await prisma.stockLocation.deleteMany({ where: { orgId } });
  await prisma.supplier.deleteMany({ where: { orgId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.branch.deleteMany({ where: { orgId } });
  await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
  await prisma.$disconnect();
});

describe("finding the record", () => {
  for (const kind of Object.keys(ids) as Array<keyof typeof ids>) {
    test(`${kind} of another business is not found`, async () => {
      const result = await renderPurchasingPdf({ kind, id: ids[kind], orgId: otherOrgId, branch: {}, baseCurrency: "UGX" });
      expect(result).toEqual({ ok: false, status: 404, error: "Not found" });
    });

    test(`${kind} of another branch is not found for someone limited to theirs`, async () => {
      const result = await renderPurchasingPdf({ kind, id: ids[kind], orgId, branch: branchWhere(limited), baseCurrency: "UGX" });
      expect(result).toEqual({ ok: false, status: 404, error: "Not found" });
    });

    test(`${kind} prints for an administrator of the business`, async () => {
      const result = await renderPurchasingPdf({ kind, id: ids[kind], orgId, branch: branchWhere(admin), baseCurrency: "UGX", orgName: "Purchasing docs" });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.buffer.subarray(0, 4).toString("latin1")).toBe("%PDF");
        expect(result.filename.startsWith(`${kind}-T-`)).toBe(true);
      }
    });
  }
});
