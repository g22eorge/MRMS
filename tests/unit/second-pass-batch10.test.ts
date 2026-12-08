/**
 * Second review, batch 10 (2026-12-08): repair quotation figures (68),
 * recurring templates by branch and with VAT (69), the supplier bill cap (57)
 * and the two data corrections (58, 66).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

import { issueJobQuotation } from "@/lib/commercial/job-quotation";
import { raiseRecurringInvoice } from "@/lib/commercial/recurring-invoices";

import { createOrg, createTestJob, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
const src = (f: string) => readFileSync(f, "utf8");

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `b10-${Date.now().toString(36)}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

test("finding 68: a re-send keeps the quoted figures; a changed bill gets a new number", async () => {
  const job = (await createTestJob(db as never, orgId, userId))!;
  await db.job.update({ where: { id: job.id }, data: { status: "DIAGNOSING", clientBill: 100_000, vatApplicable: false } });

  const first = await issueJobQuotation({ orgId, jobId: job.id, actorUserId: userId });
  expect(first.ok).toBe(true);
  const again = await issueJobQuotation({ orgId, jobId: job.id, actorUserId: userId });
  expect(again.ok && first.ok && again.quotationNumber === first.quotationNumber).toBe(true);
  expect(again.ok && again.issuedNow).toBe(false);

  await db.job.update({ where: { id: job.id }, data: { clientBill: 150_000 } });
  const changed = await issueJobQuotation({ orgId, jobId: job.id, actorUserId: userId });
  expect(changed.ok && first.ok && changed.quotationNumber !== first.quotationNumber).toBe(true);
  const stored = await db.job.findUniqueOrThrow({ where: { id: job.id }, select: { quotedAmount: true } });
  expect(stored.quotedAmount).toBe(150_000);
  const history = await db.auditLog.findMany({ where: { jobId: job.id, action: "QUOTATION_REISSUED" } });
  expect(history).toHaveLength(1);
});

test("finding 68: the quotation PDF prints the stored figures", () => {
  expect(src("lib/pdf/generate-quotation.ts")).toContain("job.quotedAmount ?? getClientBill(job)");
});

test("finding 69: a recurring invoice is raised on its own branch, with VAT when switched on", async () => {
  const branchId = await mainBranch(db, orgId);
  const other = await db.branch.create({ data: { orgId, name: "Second", isDefault: false, isActive: true } as never });
  const client = await db.client.create({ data: { orgId, fullName: "Retainer client", phone: `${Date.now()}9` } as never });
  const rec = await db.recurringInvoice.create({
    data: {
      orgId, branchId: other.id, clientId: client.id, createdById: userId, subject: "Support", frequency: "MONTHLY",
      nextDueAt: new Date(), vatApplicable: true,
      items: { create: [{ description: "Support", quantity: 1, unitPrice: 100_000, discountAmount: 0, lineTotal: 100_000 }] },
    } as never,
  });
  const result = await raiseRecurringInvoice({ orgId, recurringId: rec.id, actorUserId: userId, actor: { role: "ADMIN", branchId } });
  expect(result.raised).toBe(true);
  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: result.raised ? result.invoiceId : "" }, include: { lines: true } });
  expect(invoice.branchId).toBe(other.id);
  expect(invoice.lines[0]?.taxAmount).toBeGreaterThan(0);
  expect(invoice.totalAmount).toBe(100_000 + (invoice.lines[0]?.taxAmount ?? 0));
});

test("finding 69: the recurring pages follow the branch limit", () => {
  expect(src("app/(app)/finance/recurring/page.tsx").match(/branchWhere\(user\)/g)?.length).toBeGreaterThanOrEqual(5);
  expect(src("app/(app)/finance/recurring-expenses/page.tsx").match(/branchWhere\(user\)/g)?.length).toBeGreaterThanOrEqual(4);
});

test("finding 57: a supplier bill is capped at what was received", () => {
  const s = src("app/(app)/inventory/supplier-bills/actions.ts");
  expect(s).toContain("i.qtyReceived * i.unitCost");
  expect(s).not.toContain("i.qtyOrdered * i.unitCost");
});

test("findings 58 and 66: the data corrections are migrations that check before they write", () => {
  const fix58 = "prisma/migrations/20261209100000_stock_record_correction/migration.sql";
  const fix66 = "prisma/migrations/20261209110000_converted_quotations_accepted/migration.sql";
  expect(existsSync(fix58) && existsSync(fix66)).toBe(true);
  expect(src(fix58)).toContain("RAISE EXCEPTION");
  expect(src(fix66)).toContain("i.status <> 'VOID'");
});

test("finding 52: stock leaving records the cost it left at", () => {
  expect(src("lib/inventory/stock.ts")).toContain(": part.unitCost != null && part.unitCost > 0 ? part.unitCost : null");
});
