/** ADR-015: what a client may owe, checked before a new invoice or a sale on credit. */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { creditLimitMessage, creditStanding, overCreditLimit } from "@/lib/commercial/credit-limit";
import { quotationOverCredit } from "@/lib/commercial/quotation-credit";
import { createOrg, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let otherOrg: string;
let userId: string;
let branchId: string;
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "credit")).id;
  otherOrg = (await createOrg(db, "credit-other")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  branchId = (await db.branch.findFirst({ where: { orgId } }) ?? await db.branch.create({ data: { orgId, name: "Main" } })).id;
});
afterAll(teardownTestDb);

const client = async (creditLimit: number | null) =>
  (await db.client.create({ data: { orgId, fullName: "Mary", organization: "Mary Shop", phone: `+25670${Date.now()}${n++}`, creditLimit } })).id;
const invoice = async (clientId: string, totalAmount: number, extra: Record<string, unknown> = {}) =>
  (await db.invoice.create({
    data: { orgId, branchId, clientId, invoiceNumber: `CL-${Date.now()}-${n++}`, status: "ISSUED", currency: "UGX", totalAmount, issuedAt: new Date(), createdById: userId, ...extra },
  })).id;
const over = (clientId: string | null, adding: number, extra: Record<string, unknown> = {}) =>
  overCreditLimit({ orgId, baseCurrency: "UGX", clientId, adding, ...extra });

test("a client with no limit, or no client, is never refused", async () => {
  const id = await client(null);
  await invoice(id, 9_000_000);
  expect(await over(id, 9_000_000)).toBeNull();
  expect(await over(null, 9_000_000)).toBeNull();
});

test("what is owed counts; up to the limit is allowed and past it is not", async () => {
  const id = await client(100_000);
  await invoice(id, 60_000);
  await invoice(id, 500_000, { status: "VOID" });
  expect(await over(id, 40_000)).toBeNull();
  const position = await over(id, 40_001);
  expect(position).toMatchObject({ clientName: "Mary Shop", limit: 100_000, owed: 60_000, over: 1 });
  expect(creditLimitMessage(position!, "UGX")).toContain("An administrator can allow it.");
});

test("a limit of zero means nothing on credit", async () => {
  const id = await client(0);
  expect(await over(id, 1)).not.toBeNull();
  expect(await over(id, 0)).toBeNull();
});

test("an invoice being changed is not counted against itself", async () => {
  const id = await client(100_000);
  const invoiceId = await invoice(id, 90_000);
  expect(await over(id, 95_000)).not.toBeNull();
  expect(await over(id, 95_000, { except: { invoiceId } })).toBeNull();
});

test("another business cannot read the limit", async () => {
  const id = await client(1);
  expect(await creditStanding({ orgId: otherOrg, baseCurrency: "UGX", clientId: id })).toBeNull();
});

test("a quotation is checked in home currency, by its client or its lead's phone", async () => {
  const phone = `+25671${Date.now()}`;
  const id = (await db.client.create({ data: { orgId, fullName: "Sam", phone, creditLimit: 370_000 } })).id;
  const quote = async (extra: Record<string, unknown>) =>
    (await db.quotation.create({ data: { orgId, branchId, quoteNumber: `CQ-${Date.now()}-${n++}`, status: "SENT", currency: "USD", exchangeRateToBase: 3_700, subtotal: 101, totalAmount: 101, createdById: userId, ...extra } })).id;
  const check = async (quotationId: string) => quotationOverCredit({ orgId, quotationId, baseCurrency: "UGX" });
  expect(await check(await quote({ clientId: id }))).toMatchObject({ over: 3_700 });
  expect(await check(await quote({ clientId: id, totalAmount: 100 }))).toBeNull();
  const lead = await db.lead.create({ data: { orgId, branchId, fullName: "Sam", phone, createdById: userId } });
  expect(await check(await quote({ leadId: lead.id }))).toMatchObject({ clientName: "Sam", over: 3_700 });
});
