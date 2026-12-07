/**
 * Which quotations become invoices, and that one quotation becomes one
 * invoice however many requests ask at once (issue #31).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { ensureInvoiceFromQuotation, quotationCanConvert } from "@/lib/commercial/document-workflow";

import { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let actorId = "";
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "quote-convert")).id;
  actorId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

const quote = async (status: string) =>
  db.quotation.create({
    data: {
      orgId, branchId: await mainBranch(db, orgId),
      quoteNumber: `QC-${Date.now()}-${n++}`,
      status,
      subtotal: 100,
      totalAmount: 100,
      items: { create: [{ description: "Screen", quantity: 1, unitPrice: 100, lineTotal: 100 }] },
    } as never,
  });

const convert = (quotationId: string) =>
  db.$transaction((tx) => ensureInvoiceFromQuotation(tx, { orgId, quotationId, currency: "UGX", actorId }));

test("every status converts except rejected and void", async () => {
  for (const status of ["DRAFT", "SENT", "ACCEPTED", "EXPIRED"]) {
    expect(quotationCanConvert(status)).toBe(true);
    const q = await quote(status);
    const invoice = await convert(q.id);
    expect(invoice).not.toBeNull();
    expect((await db.quotation.findUniqueOrThrow({ where: { id: q.id } })).convertedToInvoiceId).toBe(invoice!.id);
  }
  for (const status of ["REJECTED", "VOID"]) {
    expect(quotationCanConvert(status)).toBe(false);
    const q = await quote(status);
    expect(await convert(q.id)).toBeNull();
    expect((await db.quotation.findUniqueOrThrow({ where: { id: q.id } })).convertedToInvoiceId).toBeNull();
  }
});

test("converting twice returns the same invoice", async () => {
  const q = await quote("ACCEPTED");
  const first = await convert(q.id);
  const second = await convert(q.id);
  expect(second!.id).toBe(first!.id);
});

test("conversions at the same moment make one invoice", async () => {
  const q = await quote("SENT");
  const before = await db.invoice.count({ where: { orgId } });
  const results = await Promise.all([convert(q.id), convert(q.id), convert(q.id), convert(q.id)]);
  expect(new Set(results.map((r) => r!.id)).size).toBe(1);
  expect(await db.invoice.count({ where: { orgId } })).toBe(before + 1);
});

test("another organisation's quotation is not converted", async () => {
  const other = (await createOrg(db, "quote-convert-other")).id;
  const q = await quote("ACCEPTED");
  const result = await db.$transaction((tx) => ensureInvoiceFromQuotation(tx, { orgId: other, quotationId: q.id, currency: "UGX", actorId }));
  expect(result).toBeNull();
});

test("no screen keeps its own status rule for converting", () => {
  for (const file of [
    "app/(app)/sales/quotations/[id]/page.tsx",
    "app/(app)/documents/quotations/page.tsx",
    "app/(app)/documents/quotations/[id]/page.tsx",
    "app/api/quotations/bulk-convert/route.ts",
  ]) {
    const source = readFileSync(file, "utf8");
    expect(source).not.toMatch(/status: "ACCEPTED",\s*convertedToInvoiceId/);
    expect(source).not.toMatch(/status !== "VOID" &&[^\n]*[cC]onvert/);
  }
});

test("the invoice keeps the quotation's salesperson, or its creator when it has none", async () => {
  const raiser = (await createUser(db, orgId)).id;
  const seller = (await createUser(db, orgId, { role: "SALES" })).id;
  const withSeller = await quote("ACCEPTED");
  await db.quotation.update({ where: { id: withSeller.id }, data: { createdById: raiser, salesPersonId: seller } });
  expect((await convert(withSeller.id))!.salesPersonId).toBe(seller);

  const withoutSeller = await quote("ACCEPTED");
  await db.quotation.update({ where: { id: withoutSeller.id }, data: { createdById: raiser } });
  expect((await convert(withoutSeller.id))!.salesPersonId).toBe(raiser);
});

test("converting accepts the quotation, wins its lead once and gives the invoice a customer", async () => {
  const branchId = await mainBranch(db, orgId);
  const phone = `+2567${String(Date.now()).slice(-8)}`;
  const lead = await db.lead.create({ data: { orgId, branchId, fullName: "Lead Buyer", phone, status: "PROPOSAL_SENT", createdById: actorId } as never });
  const q = await quote("SENT");
  await db.quotation.update({ where: { id: q.id }, data: { leadId: lead.id } });

  const invoice = await convert(q.id);
  const after = await db.quotation.findUniqueOrThrow({ where: { id: q.id } });
  const wonLead = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
  expect(after.status).toBe("ACCEPTED");
  expect(wonLead.status).toBe("WON");
  expect(wonLead.clientId).not.toBeNull();
  expect(after.clientId).toBe(wonLead.clientId);
  expect(invoice!.clientId).toBe(wonLead.clientId);

  // A second quotation for the same lead keeps the first win date and client.
  const again = await quote("DRAFT");
  await db.quotation.update({ where: { id: again.id }, data: { leadId: lead.id } });
  const second = await convert(again.id);
  expect(second!.clientId).toBe(wonLead.clientId);
  expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).convertedAt?.getTime()).toBe(wonLead.convertedAt?.getTime());
});
