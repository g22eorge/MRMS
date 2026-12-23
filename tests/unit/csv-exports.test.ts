/**
 * The spreadsheet downloads, read as the person downloading them would:
 * plain headings, whole-file facts once at the top, dates on the business's
 * clock, money a spreadsheet can add up, and a totals row. Also that the
 * doors are where they were: the role checks and the organisation filter.
 */
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";

import { setupTestDb, teardownTestDb, createOrg, createUser, createLocation, mainBranch } from "./helpers";

let orgId = "";
let otherOrgId = "";
let userId = "";
let role = "ADMIN";
const userIds: string[] = [];

const sessionUser = () => ({ id: userId, orgId, role, accessMode: "FULL", permissions: [] as string[], email: "x@test.local" });

mock.module("@/lib/session", () => ({
  getCurrentUserRoleOptional: async () => ({ session: {}, user: sessionUser() }),
  // lib/platform-admin imports these by name; the export routes never call them.
  getCurrentUserRole: async () => ({ session: {}, user: sessionUser() }),
  requireSession: async () => ({ user: sessionUser() }),
  getSession: async () => ({ user: sessionUser() }),
}));
mock.module("@/lib/org-context", () => ({
  requireOrgSession: async () => ({ user: sessionUser(), orgId, org: { name: "Export Org", baseCurrency: "UGX", timezone: "Africa/Kampala" } }),
}));
mock.module("@/lib/module-access", () => ({ apiModuleDenied: async () => null }));

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
type Handler = (request: never) => Promise<Response>;
let reports: Handler;
let procurement: Handler;
let followups: Handler;
let audit: Handler;

const stamp = `${Date.now()}`;

/** The file as the lines above the table, its headings, its rows and its totals row. */
async function file(handler: Handler, url: string) {
  const res = await handler(new NextRequest(`http://localhost${url}`) as never);
  // The bytes as sent: `res.text()` may drop the byte-order mark while decoding.
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await res.arrayBuffer());
  const lines = text.replace(/^﻿/, "").split("\r\n").filter((l, i, all) => !(i === all.length - 1 && l === ""));
  const blank = lines.indexOf("");
  const about = Object.fromEntries(lines.slice(0, blank).map((l) => [l.slice(0, l.indexOf(",")), l.slice(l.indexOf(",") + 1)]));
  const table = lines.slice(blank + 1);
  return { res, text, about, headings: table[0]?.split(",") ?? [], rows: table.slice(1), total: table[table.length - 1] ?? "" };
}

beforeAll(async () => {
  db = await setupTestDb();
  const org = await createOrg(db, "csv-export");
  orgId = org.id;
  await db.organization.update({ where: { id: orgId }, data: { name: "Export Org" } });
  otherOrgId = (await createOrg(db, "csv-export-other")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  await db.user.update({ where: { id: userId }, data: { name: "Ada Admin" } });
  const tech = await createUser(db, orgId, { role: "TECHNICIAN_EXTERNAL" });
  await db.user.update({ where: { id: tech.id }, data: { name: "Tom Tech", phone: "+256700111222" } });
  const branch = await db.branch.create({ data: { orgId, name: "Kampala Road" } });
  const client = await db.client.create({ data: { orgId, fullName: "Kato John", phone: `+2567${stamp.slice(-8)}` } });
  const otherUser = await createUser(db, otherOrgId, { role: "ADMIN" });
  userIds.push(userId, tech.id, otherUser.id);

  // 22:30 UTC on the 14th is 01:30 on the 15th in Kampala.
  const lateOn14th = new Date("2026-11-14T22:30:00Z");
  const job = async (n: string, data: Record<string, unknown>) =>
    db.job.create({
      data: {
        orgId, branchId: await mainBranch(db, orgId), jobNumber: `CSV-${stamp}-${n}`, clientId: client.id, deviceType: "PHONE_ANDROID", brand: "B", model: "M",
        issueDescription: "x", createdById: userId, receivedAt: new Date("2026-11-10T08:00:00Z"), ...data,
      } as never,
    });
  const paidJob = await job("A", { repairPath: "EXTERNAL", assignedToId: tech.id, status: "COMPLETED", completedAt: lateOn14th, externalTechFee: 40000, clientBill: 100000 });
  await db.technicianPayout.create({ data: { orgId, jobId: paidJob.id, amount: 15000 } });
  await job("B", { repairPath: "EXTERNAL", assignedToId: tech.id, status: "IN_EXTERNAL_REPAIR" });
  await job("C", { repairPath: "IN_HOUSE", assignedToId: userId, status: "DELIVERED" });

  const invoice = await db.invoice.create({
    data: {
      orgId, invoiceNumber: `INV-${stamp}`, clientId: client.id, jobId: paidJob.id, invoiceType: "REPAIR", subject: "Screen repair",
      totalAmount: 118000, paidAmount: 50000, issuedAt: lateOn14th, createdById: userId, branchId: branch.id,
      lines: { create: [{ orgId, description: "Screen", unitPrice: 100000, lineTotal: 100000, taxAmount: 18000 }] },
    } as never,
  });
  await db.payment.createMany({
    data: [
      { orgId, invoiceId: invoice.id, branchId: branch.id, amount: 30000, method: "MOBILE_MONEY" },
      { orgId, invoiceId: invoice.id, branchId: branch.id, amount: 20000, method: "CASH" },
    ] as never,
  });
  await db.invoice.create({ data: { orgId: otherOrgId, branchId: await mainBranch(db, otherOrgId), invoiceNumber: `OTHER-INV-${stamp}`, totalAmount: 999, issuedAt: lateOn14th } as never });

  const sale = await db.sale.create({
    data: {
      orgId, saleNumber: `SALE-${stamp}`, status: "PAID", clientId: client.id, branchId: branch.id, createdById: userId,
      subtotal: 20000, vatAmount: 3600, totalAmount: 23600, paidAmount: 23600, paidAt: lateOn14th,
      items: { create: [{ description: "Charger", quantity: 2, unitPrice: 5000, lineTotal: 10000 }, { description: "Case", quantity: 1, unitPrice: 10000, lineTotal: 10000 }] },
    } as never,
  });
  await db.payment.create({ data: { orgId, branchId: await mainBranch(db, orgId), saleId: sale.id, amount: 23600, method: "CARD" } as never });

  await db.expense.create({ data: { orgId, expenseNumber: `EXP-${stamp}-1`, category: "RENT", description: "=SUM(A1)", amount: 60000, paidAmount: 60000, paidAt: lateOn14th, method: "BANK_TRANSFER", createdById: userId, branchId: branch.id } as never });
  await db.expense.create({ data: { orgId, branchId: await mainBranch(db, orgId), expenseNumber: `EXP-${stamp}-2`, category: "UTILITIES", description: "Power", amount: 40000, paidAmount: 10000, dueAt: new Date("2026-11-30T09:00:00Z"), createdAt: new Date("2026-11-12T09:00:00Z"), createdById: userId } as never });

  const lead = await db.lead.create({ data: { orgId, branchId: await mainBranch(db, orgId), fullName: "Lena Lead", phone: "0700000001", status: "QUALIFIED", estimatedValue: 500000, followUpAt: new Date(Date.now() + 86_400_000), campaignOptOutAt: new Date() } as never });
  await db.leadActivity.create({ data: { leadId: lead.id, userId, type: "CALL", note: "Called" } as never });

  const supplier = await db.supplier.create({ data: { orgId, name: "Parts Ltd" } });
  const location = await createLocation(db, orgId);
  const po = await db.purchaseOrder.create({
    data: { orgId, branchId: await mainBranch(db, orgId), supplierId: supplier.id, status: "ORDERED", reference: `PO-${stamp}`, currency: "USD", items: { create: [{ description: "Screens", qtyOrdered: 10, qtyReceived: 4, unitCost: 25 }] } } as never,
  });
  await db.purchaseOrder.create({ data: { orgId, branchId: await mainBranch(db, orgId), supplierId: supplier.id, status: "DRAFT", reference: `PO-${stamp}-DRAFT`, items: { create: [{ description: "Cables", qtyOrdered: 1, unitCost: 1000 }] } } as never });
  const grn = await db.goodsReceived.create({
    data: { orgId, branchId: await mainBranch(db, orgId), grnNumber: `GRN-${stamp}`, supplierId: supplier.id, poId: po.id, locationId: location.id, createdById: userId, items: { create: [{ description: "Screens", quantity: 4, unitCost: 25 }] } } as never,
  });
  await db.supplierBill.create({
    data: { orgId, branchId: await mainBranch(db, orgId), billNumber: `BILL-${stamp}`, supplierId: supplier.id, poId: po.id, grnId: grn.id, status: "PART_PAID", subtotal: 100000, taxAmount: 18000, totalAmount: 118000, paidAmount: 18000, createdById: userId } as never,
  });
  await db.purchaseRequest.create({
    data: { orgId, branchId: await mainBranch(db, orgId), requestNumber: `PR-${stamp}`, requestedById: userId, status: "SUBMITTED", reason: "Low stock", items: { create: [{ description: "Screens", quantity: 3, estimatedUnitCost: 20000 }, { description: "Glue", quantity: 1 }] } } as never,
  });
  await db.supplierBill.create({
    data: { orgId: otherOrgId, branchId: await mainBranch(db, otherOrgId), billNumber: `OTHER-BILL-${stamp}`, supplierId: (await db.supplier.create({ data: { orgId: otherOrgId, name: "Elsewhere" } })).id, subtotal: 1, totalAmount: 1, createdById: otherUser.id } as never,
  });

  ({ GET: reports } = (await import("../../app/api/reports/export/route")) as unknown as { GET: Handler });
  ({ GET: procurement } = (await import("../../app/api/procurement/export/route")) as unknown as { GET: Handler });
  ({ GET: audit } = (await import("../../app/api/audit/export/route")) as unknown as { GET: Handler });
  ({ GET: followups } = (await import("../../app/api/payout-followups/export/route")) as unknown as { GET: Handler });
});

afterAll(async () => {
  await db.systemAuditEvent.deleteMany({ where: { orgId } });
  await db.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await teardownTestDb();
});

const SENTENCE_CASE = /^[A-Z][^A-Z]*$/;

describe("the report downloads", () => {
  test("every report: byte-order mark, whole-file facts once at the top, sentence-case headings, no exported-at column", async () => {
    for (const type of ["pipeline-aging", "revenue-variance", "technician-performance", "external-payouts", "device-performance", "pos-sales", "invoices", "expenses", "inventory-stock", "leads", "staff-sales"]) {
      role = "ADMIN";
      const f = await file(reports, `/api/reports/export?type=${type}&month=2026-11`);
      expect(f.res.status).toBe(200);
      expect(f.text.startsWith("﻿")).toBe(true);
      expect(f.about.Business).toBe("Export Org");
      expect(f.about["Exported at"]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
      expect(f.headings.length).toBeGreaterThan(3);
      // One capital, at the start: "Invoice number", never "invoiceNumber".
      expect(f.headings.filter((heading) => heading !== "VAT" && heading !== "TIN" && !SENTENCE_CASE.test(heading)).map((heading) => `${type}: ${heading}`)).toEqual([]);
      expect(f.text).not.toContain("exportedAt");
      expect(f.res.headers.get("content-disposition")).toContain(`${type}-`);
    }
  });

  test("invoices: the accountant's columns, dates on the business's clock, payment methods, and totals", async () => {
    const f = await file(reports, "/api/reports/export?type=invoices&month=2026-11");
    expect(f.about.Period).toBe("2026-11");
    expect(f.headings).toEqual([
      "Invoice number", "Invoice type", "Client", "Client phone", "Job number", "Subject", "Status", "Issued", "Due", "Paid on", "Currency",
      "Subtotal", "VAT", "Total", "Paid", "Credited", "Balance", "Payment method", "Created by", "Salesperson", "Branch",
    ]);
    const row = f.rows.find((r) => r.startsWith(`INV-${stamp},`))!;
    // Issued 22:30 UTC on the 14th: the 15th in Kampala.
    expect(row).toContain(`,Repair,Kato John,'+2567${stamp.slice(-8)},CSV-${stamp}-A,Screen repair,Issued,2026-11-15,`);
    expect(row).toContain(",UGX,100000.00,18000.00,118000.00,50000.00,0.00,68000.00,");
    expect(row).toMatch(/"(Mobile money, Cash|Cash, Mobile money)",Ada Admin,Ada Admin,Kampala Road$/);
    expect(f.total).toBe("Total,,,,,,,,,,,100000.00,18000.00,118000.00,50000.00,0.00,68000.00,,,,");
    // Another business's invoice is not in the file.
    expect(f.text).not.toContain("OTHER-INV");
  });

  test("shop sales: client, items, subtotal, VAT, method and branch", async () => {
    const f = await file(reports, "/api/reports/export?type=pos-sales&month=2026-11");
    expect(f.headings).toEqual(["Sale number", "Paid", "Client", "Number of items", "Currency", "Subtotal", "Discount", "VAT", "Total", "Payment method", "Sold by", "Branch"]);
    expect(f.rows[0]).toBe(`SALE-${stamp},2026-11-15 01:30,Kato John,3,UGX,20000.00,0.00,3600.00,23600.00,Card,Ada Admin,Kampala Road`);
    expect(f.total).toBe("Total,,,3,,20000.00,0.00,3600.00,23600.00,,,");
  });

  test("expenses: part payment, due date and branch, a formula shown as text, and totals", async () => {
    const f = await file(reports, "/api/reports/export?type=expenses&month=2026-11");
    expect(f.headings).toEqual([
      "Expense number", "Category", "Description", "Supplier", "Paid to", "TIN", "Status", "Recorded", "Due", "Paid on", "Currency", "Amount", "VAT", "Tax withheld", "Paid so far", "Still owed",
      "Payment method", "Reference", "Recorded by", "Branch",
    ]);
    const paid = f.rows.find((r) => r.startsWith(`EXP-${stamp}-1,`))!;
    expect(paid).toContain(",Rent,'=SUM(A1),,,,Paid,");
    expect(paid).toContain(",UGX,60000.00,0.00,0.00,60000.00,0.00,Bank transfer,,Ada Admin,Kampala Road");
    const part = f.rows.find((r) => r.startsWith(`EXP-${stamp}-2,`))!;
    expect(part).toContain(",Utilities,Power,,,,Part paid,2026-11-12,2026-11-30,,UGX,40000.00,0.00,0.00,10000.00,30000.00,");
    expect(f.total).toBe("Total,,,,,,,,,,,100000.00,0.00,0.00,70000.00,30000.00,,,,");
  });

  test("outside technician pay: phone, paid and remaining; an open job with nothing owed is left out and said so", async () => {
    const f = await file(reports, "/api/reports/export?type=external-payouts");
    expect(f.headings).toEqual(["Job number", "Technician", "Technician phone", "Job status", "Completed", "Technician fee", "Amount paid", "Amount remaining", "Pay status", "Paid on", "Payment reference"]);
    expect(f.rows[0]).toBe(`CSV-${stamp}-A,Tom Tech,'+256700111222,Completed,2026-11-15,40000.00,15000.00,25000.00,Part paid,,`);
    expect(f.text).not.toContain(`CSV-${stamp}-B`);
    expect(f.about["Left out"]).toBe("1 open job with no fee set and nothing paid");
    expect(f.about.Currency).toBe("UGX");
    expect(f.total).toBe("Total,,,,,40000.00,15000.00,25000.00,,,");

    // Invoice approval alone opens the file, but not a staff phone number.
    role = "FRONT_DESK";
    const front = await file(reports, "/api/reports/export?type=external-payouts");
    expect(front.res.status).toBe(200);
    expect(front.headings).not.toContain("Technician phone");
    expect(front.text).not.toContain("256700111222");
    role = "ADMIN";
  });

  test("leads: interest, next follow-up, last activity and campaign opt-out", async () => {
    const f = await file(reports, "/api/reports/export?type=leads");
    expect(f.headings).toEqual(["Name", "Organisation", "Email", "Phone", "Stage", "Interest", "Source", "Expected value", "Owner", "Next follow-up", "Last activity", "Opted out of campaigns", "Created", "Last changed"]);
    // Qualified (40) + touched today (30) + a value (10) + a follow-up ahead (10) = 90: hot.
    expect(f.rows[0]).toMatch(/^Lena Lead,,,0700000001,Qualified,Hot,Walk in,500000\.00,,\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2},Yes,/);
  });

  test("device types: whole hours and days, and closed is named for what it counts", async () => {
    const f = await file(reports, "/api/reports/export?type=device-performance&month=2026-11");
    expect(f.headings).toEqual([
      "Device type", "Jobs received", "Still open", "Completed", "Delivered", "Closed", "Sent to an outside technician", "Repaired in house", "Completed (%)",
      "Average time to complete (hours)", "Average time to complete (days)", "Billed to clients", "Money left", "Money left per completed job", "Technician with most jobs",
    ]);
    // Received 08:00 on the 10th, completed 22:30 on the 14th: 110.5 hours.
    expect(f.rows[0]).toBe("Phone android,3,1,1,1,0,2,1,33.3,111,5,100000.00,100000.00,100000.00,Tom Tech");
  });

  test("sales by person: percentages are plain numbers in every column", async () => {
    await db.salesTarget.create({ data: { orgId, userId, period: "2026-11", periodLabel: "2026-11", metric: "REVENUE", targetRevenue: 200000, targetValue: 200000 } as never }).catch(() => undefined);
    const f = await file(reports, "/api/reports/export?type=staff-sales&month=2026-11");
    expect(f.headings).toEqual(["Name", "From repairs", "From shop sales", "From other invoices", "Total received", "Share of all received (%)", "Target", "Of target (%)"]);
    expect(f.text).not.toContain("%,");
    expect(f.text).not.toMatch(/\d%/);
  });

  test("the doors are where they were", async () => {
    role = "TECHNICIAN_EXTERNAL";
    for (const type of ["invoices", "expenses", "pos-sales", "staff-sales", "external-payouts", "revenue-variance", "inventory-stock", "leads", "pipeline-aging", "device-performance", "technician-performance"]) {
      expect((await reports(new NextRequest(`http://localhost/api/reports/export?type=${type}`) as never)).status).toBe(403);
    }
    for (const type of ["purchase-requests", "purchase-orders", "goods-received", "supplier-bills"]) {
      expect((await procurement(new NextRequest(`http://localhost/api/procurement/export?type=${type}`) as never)).status).toBe(403);
    }
    for (const section of ["invoices", "repairs", "bills", "tech", "payables"]) {
      expect((await followups(new NextRequest(`http://localhost/api/payout-followups/export?section=${section}`) as never)).status).toBe(403);
    }
    // Front desk approves invoices but does not run financial reports.
    role = "FRONT_DESK";
    expect((await reports(new NextRequest("http://localhost/api/reports/export?type=invoices") as never)).status).toBe(200);
    expect((await reports(new NextRequest("http://localhost/api/reports/export?type=expenses") as never)).status).toBe(403);
    expect((await reports(new NextRequest("http://localhost/api/reports/export?type=pos-sales") as never)).status).toBe(403);
    expect((await procurement(new NextRequest("http://localhost/api/procurement/export?type=supplier-bills") as never)).status).toBe(403);
    role = "ADMIN";
  });
});

describe("the purchasing downloads", () => {
  test("supplier bills: subtotal, VAT, currency, totals, and nothing of another business", async () => {
    const f = await file(procurement, "/api/procurement/export?type=supplier-bills");
    expect(f.about.Business).toBe("Export Org");
    expect(f.about.Report).toBe("Supplier bills");
    expect(f.headings).toEqual(["Bill number", "Supplier's own number", "Status", "Supplier", "Supplier TIN", "Purchase order number", "Goods received number", "Issued", "Due", "Currency", "Subtotal", "VAT", "Total", "Paid", "Balance"]);
    expect(f.rows[0]).toMatch(new RegExp(`^BILL-${stamp},,Part paid,Parts Ltd,,PO-${stamp},GRN-${stamp},\\d{4}-\\d{2}-\\d{2},,UGX,100000\\.00,18000\\.00,118000\\.00,18000\\.00,100000\\.00$`));
    expect(f.total).toBe("Total,,,,,,,,,,100000.00,18000.00,118000.00,18000.00,100000.00");
    expect(f.text).not.toContain("OTHER-BILL");
    expect(f.text).not.toContain("exportedAt");
  });

  test("purchase orders: currency on each row, and no total across two currencies", async () => {
    const f = await file(procurement, "/api/procurement/export?type=purchase-orders");
    expect(f.headings).toEqual(["Purchase order number", "Status", "Supplier", "Ordered", "Expected", "Received", "Number of lines", "Currency", "Ordered value", "Quantity still to receive", "Notes"]);
    expect(f.rows.some((r) => r.startsWith(`PO-${stamp},Ordered,Parts Ltd,,,,1,USD,250.00,6,`))).toBe(true);
    expect(f.about.Totals).toBe("Not added up: the rows are in more than one currency");
    expect(f.rows.some((r) => r.startsWith("Total,"))).toBe(false);
  });

  test("the file follows the status and search the list page is showing", async () => {
    const drafts = await file(procurement, "/api/procurement/export?type=purchase-orders&status=draft");
    expect(drafts.about["Status shown"]).toBe("Draft");
    expect(drafts.rows.filter((r) => !r.startsWith("Total,"))).toHaveLength(1);
    expect(drafts.rows[0]).toContain(`PO-${stamp}-DRAFT,Draft,`);
    expect(drafts.total).toBe("Total,,,,,,,,1000.00,1,");

    const searched = await file(procurement, "/api/procurement/export?type=supplier-bills&q=no-such-bill");
    expect(searched.about.Search).toBe("no-such-bill");
    expect(searched.rows).toHaveLength(0);
    expect(searched.headings[0]).toBe("Bill number");

    const paid = await file(procurement, "/api/procurement/export?type=supplier-bills&status=paid");
    expect(paid.rows).toHaveLength(0);
  });

  test("goods received carries its order's currency; a purchase request its estimated value", async () => {
    const grn = await file(procurement, "/api/procurement/export?type=goods-received");
    expect(grn.headings).toEqual(["Goods received number", "Status", "Supplier", "Purchase order number", "Received into", "Received", "Number of lines", "Currency", "Value", "Note"]);
    expect(grn.rows[0]).toMatch(new RegExp(`^GRN-${stamp},Posted,Parts Ltd,PO-${stamp},.*,1,USD,100\\.00,$`));

    const pr = await file(procurement, "/api/procurement/export?type=purchase-requests");
    expect(pr.headings).toEqual(["Request number", "Status", "Priority", "Supplier", "Needed by", "Requested by", "Number of lines", "Estimated value", "Created", "Reason"]);
    expect(pr.rows[0]).toMatch(new RegExp(`^PR-${stamp},Submitted,Normal,,,Ada Admin,2,60000\\.00,\\d{4}-\\d{2}-\\d{2},Low stock$`));
    expect(pr.about.Currency).toBe("UGX");
  });
});

describe("the collections and payables downloads", () => {
  test("invoices to collect: a currency column, plain headings and totals", async () => {
    const f = await file(followups, "/api/payout-followups/export?section=invoices");
    expect(f.headings).toEqual(["Invoice number", "Invoice type", "Client", "Client phone", "Subject", "Currency", "Total", "Paid", "Balance", "Due", "Issued"]);
    expect(f.rows[0]).toContain(`INV-${stamp},Repair,Kato John,`);
    expect(f.rows[0]).toContain(",Screen repair,UGX,118000.00,50000.00,68000.00,,2026-11-15");
    expect(f.total).toBe("Total,,,,,,118000.00,50000.00,68000.00,,");
    expect(f.about["Not everything"]).toBeUndefined();
    expect(f.text).not.toContain("OTHER-INV");
  });

  test("the order asked for is the order given", async () => {
    await db.invoice.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceNumber: `INV-${stamp}-BIG`, totalAmount: 900000, issuedAt: new Date("2026-11-01T09:00:00Z"), dueDate: new Date("2027-01-01T09:00:00Z") } as never });
    const numbers = async (sort: string) => (await file(followups, `/api/payout-followups/export?section=invoices&sort=${sort}`)).rows.filter((r) => !r.startsWith("Total,")).map((r) => r.split(",")[0]);
    expect(await numbers("highest")).toEqual([`INV-${stamp}-BIG`, `INV-${stamp}`]);
    expect(await numbers("newest")).toEqual([`INV-${stamp}`, `INV-${stamp}-BIG`]);
    // Soonest due first; no due date sorts last.
    expect(await numbers("due")).toEqual([`INV-${stamp}-BIG`, `INV-${stamp}`]);
  });

  test("payables: what is owed in words, each row's currency, and a total in one currency", async () => {
    const f = await file(followups, "/api/payout-followups/export?section=payables");
    expect(f.headings).toEqual(["What is owed", "Owed to", "Number", "Detail", "Currency", "Balance", "How long owed", "Due"]);
    expect(f.rows.some((r) => r.startsWith(`Supplier bill,Parts Ltd,BILL-${stamp},Part paid,UGX,100000.00,Not yet due,`))).toBe(true);
    expect(f.rows.some((r) => r.startsWith(`Expense,No supplier named,EXP-${stamp}-2,Power (part paid),UGX,30000.00,`))).toBe(true);
    expect(f.rows.some((r) => r.startsWith(`Outside technician pay,Tom Tech,CSV-${stamp}-A,,UGX,25000.00,Owed for `))).toBe(true);
    expect(f.total).toBe("Total,,,,,155000.00,,");
    const highest = await file(followups, "/api/payout-followups/export?section=payables&sort=highest");
    expect(highest.rows[0]).toContain(`BILL-${stamp}`);
  });
});

describe("a file cut short says so", () => {
  test("the cap is read one past, and the file carries a line when it was reached", async () => {
    const src = readFileSync("app/api/payout-followups/export/route.ts", "utf8");
    expect(src).not.toContain("take: MAX_ROWS,");
    expect(src.match(/take: MAX_ROWS \+ 1/g)?.length).toBe(7);
    expect(src).toContain("Only the first ${MAX_ROWS} rows are in this file.");
  });
});

describe("the audit download", () => {
  test("streams the same file shape, for the part of the record the page is showing", async () => {
    await db.systemAuditEvent.create({ data: { orgId, actorUserId: userId, entityType: "Branch", entityId: "b1", action: "BRANCH_CREATED", summary: "Branch Kampala Road created" } });
    const jobRow = await db.job.findFirstOrThrow({ where: { orgId, jobNumber: `CSV-${stamp}-A` }, select: { id: true, jobNumber: true } });
    await db.auditLog.create({ data: { orgId, userId, jobId: jobRow.id, jobNumber: jobRow.jobNumber, action: "NOTE_ADDED", detail: "Called the client" } });

    const system = await file(audit, "/api/audit/export?source=system");
    expect(system.res.status).toBe(200);
    expect(system.text.startsWith("\uFEFF")).toBe(true);
    expect(system.about["Part of the record"]).toBe('"Settings, billing and documents"');
    expect(system.headings).toEqual(["When", "Part of the record", "Who", "What was done", "Record", "Record number", "Summary", "Before", "After"]);
    expect(system.rows).toHaveLength(1);
    expect(system.rows[0]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2},"Settings, billing and documents",Ada Admin,Branch created,Branch,b1,Branch Kampala Road created,,$/);
    expect(system.res.headers.get("content-disposition")).toContain("audit-org-settings-");

    const job = await file(audit, "/api/audit/export?source=job");
    expect(job.rows).toHaveLength(1);
    expect(job.rows[0]).toContain(`,Job history,Ada Admin,Note added,Job,CSV-${stamp}-A,Called the client,,`);

    // With no tab named, both parts, as before.
    expect((await file(audit, "/api/audit/export")).rows).toHaveLength(2);
  });

  test("only an administrator of the business, and the platform view only for the platform", async () => {
    role = "MANAGER";
    expect((await audit(new NextRequest("http://localhost/api/audit/export") as never)).status).toBe(403);
    role = "ADMIN";
    expect((await audit(new NextRequest("http://localhost/api/audit/export?scope=platform") as never)).status).toBe(403);
  });
});
