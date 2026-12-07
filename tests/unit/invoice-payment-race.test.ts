/**
 * Two payments sent together on one invoice must not both be accepted when
 * together they exceed what is owed.
 */
import { afterAll, beforeAll, expect, mock, test } from "bun:test";

import { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } from "./helpers";

let orgId = "";
let userId = "";

mock.module("@/lib/org-context", () => ({
  requireOrgSession: async () => ({ user: { id: userId, orgId, role: "ADMIN", accessMode: "FULL", permissions: [] }, orgId, org: { access: {} } }),
}));
mock.module("@/lib/org-write", () => ({ assertOrgCanMutate: () => undefined }));
mock.module("@/lib/module-access", () => ({ apiModuleDenied: async () => null }));
mock.module("next/cache", () => ({ revalidatePath: () => undefined }));

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let POST: (request: Request) => Promise<Response>;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "pay-race")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  ({ POST } = await import("../../app/api/invoices/add-payment/route"));
});
afterAll(teardownTestDb);

const pay = (invoiceId: string, amount: number, method: string) =>
  POST(new Request("http://localhost/api/invoices/add-payment", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ invoiceId, amount, method }),
  }));

test("of two payments that together overpay, one is refused", async () => {
  const invoice = await db.invoice.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceNumber: `RACE-${Date.now()}`, totalAmount: 100, invoiceType: "SERVICE" } as never });

  // Different methods, so the double-submit guard does not merge them.
  const statuses = (await Promise.all([pay(invoice.id, 70, "CASH"), pay(invoice.id, 70, "MOBILE_MONEY")])).map((r) => r.status).sort();
  expect(statuses).toEqual([200, 400]);

  const payments = await db.payment.findMany({ where: { invoiceId: invoice.id }, select: { amount: true } });
  expect(payments.map((p) => p.amount)).toEqual([70]);

  // What is left can still be paid, and no more.
  expect((await pay(invoice.id, 31, "CASH")).status).toBe(400);
  expect((await pay(invoice.id, 30, "CARD")).status).toBe(200);
  expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id }, select: { status: true } })).status).toBe("PAID");
});
