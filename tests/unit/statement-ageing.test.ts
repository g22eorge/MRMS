/**
 * The ageing summary on a client statement (lib/commercial/statements): what is
 * still owed, split into the aged receivables bands, by the same rule
 * (lib/finance/aged-receivables `ageBucket`).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { getClientStatement } from "@/lib/commercial/statements";
import { AGE_BUCKETS, AGE_BUCKET_LABEL, loadAgedReceivables } from "@/lib/finance/aged-receivables";
import { loadReceivablesTotal } from "@/lib/finance/reconciliation";
import { prisma } from "@/lib/prisma";
import { ensureMainBranch } from "@/lib/branches/scope";

const ZONE = "Africa/Kampala";
// Midday on 7 December 2026 in Kampala.
const TODAY = new Date("2026-12-07T09:00:00Z");
const daysAgo = (n: number) => new Date(TODAY.getTime() - n * 86_400_000);
const AS_AT = { asAt: TODAY, zone: ZONE };

const stamp = Date.now();
const orgId = `org_sta_${stamp}`;
const otherOrgId = `org_sta_o_${stamp}`;
const northId = `br_sta_n_${stamp}`;
const southId = `br_sta_s_${stamp}`;
const clientId = `cl_sta_${stamp}`;
const creditClientId = `cl_sta_c_${stamp}`;
const n = (s: string) => `T-STA-${s}-${stamp}`;

beforeAll(async () => {
  await prisma.organization.createMany({
    data: [
      { id: orgId, name: "Statement ageing", slug: orgId, timezone: ZONE },
      { id: otherOrgId, name: "Another business", slug: otherOrgId, timezone: ZONE },
    ],
  });
  await prisma.branch.createMany({
    data: [
      { id: northId, orgId, name: "North", isDefault: true },
      { id: southId, orgId, name: "South" },
    ],
  });
  await prisma.client.createMany({
    data: [
      { id: clientId, orgId, fullName: "Ageing client", phone: `+2567${String(stamp).slice(-8)}` },
      { id: creditClientId, orgId, fullName: "Credit client", phone: `+2568${String(stamp).slice(-8)}` },
    ],
  });
  const otherBranchId = await ensureMainBranch(prisma, otherOrgId);
  await prisma.invoice.createMany({
    data: [
      // North branch
      { orgId, branchId: northId, clientId, invoiceNumber: n("FUT"), totalAmount: 1000, issuedAt: daysAgo(5), dueDate: daysAgo(-10) },
      { orgId, branchId: northId, clientId, invoiceNumber: n("D10"), totalAmount: 2000, paidAmount: 500, issuedAt: daysAgo(40), dueDate: daysAgo(10) },
      { orgId, branchId: northId, clientId, invoiceNumber: n("D45"), totalAmount: 3000, issuedAt: daysAgo(75), dueDate: daysAgo(45) },
      { orgId, branchId: northId, clientId, invoiceNumber: n("D100"), totalAmount: 4000, issuedAt: daysAgo(130), dueDate: daysAgo(100) },
      { orgId, branchId: northId, clientId, invoiceNumber: n("PAID"), status: "PAID", totalAmount: 700, paidAmount: 700, issuedAt: daysAgo(130), dueDate: daysAgo(100) },
      // South branch
      { orgId, branchId: southId, clientId, invoiceNumber: n("S70"), totalAmount: 800, issuedAt: daysAgo(100), dueDate: daysAgo(70) },
      // Another business, wrongly pointing at this client: never counted.
      { orgId: otherOrgId, branchId: otherBranchId, clientId, invoiceNumber: n("OTHER"), totalAmount: 99_999, issuedAt: daysAgo(200), dueDate: daysAgo(200) },
      // Credit client: one overpaid invoice (credit in their favour), one owing.
      { orgId, branchId: northId, clientId: creditClientId, invoiceNumber: n("OVER"), totalAmount: 100, paidAmount: 150, issuedAt: daysAgo(20), dueDate: daysAgo(5) },
      { orgId, branchId: northId, clientId: creditClientId, invoiceNumber: n("OWE"), totalAmount: 500, issuedAt: daysAgo(60), dueDate: daysAgo(45) },
    ],
  });
  // A sale owes only once money has been taken on it (owner 2026-12-08): 100
  // of 700 paid leaves 600. A cart nobody has paid on is not debt.
  const sale = await prisma.sale.create({
    data: { orgId, branchId: northId, clientId, saleNumber: n("SALE20"), totalAmount: 700, paidAmount: 100, createdAt: daysAgo(20) },
  });
  await prisma.payment.create({ data: { orgId, branchId: northId, saleId: sale.id, amount: 100, receivedAt: daysAgo(20) } as never });
  await prisma.sale.create({
    data: { orgId, branchId: northId, clientId, saleNumber: n("CART"), totalAmount: 999, createdAt: daysAgo(3) },
  });
});

afterAll(async () => {
  for (const id of [orgId, otherOrgId]) {
    await prisma.payment.deleteMany({ where: { orgId: id } });
    await prisma.sale.deleteMany({ where: { orgId: id } });
    await prisma.invoice.deleteMany({ where: { orgId: id } });
    await prisma.client.deleteMany({ where: { orgId: id } });
    await prisma.branch.deleteMany({ where: { orgId: id } });
  }
  await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
  await prisma.$disconnect();
});

const bandsOf = (statement: Awaited<ReturnType<typeof getClientStatement>>) =>
  Object.fromEntries(statement.ageing.bands.map((b) => [b.key, b.amount]));

describe("statement ageing", () => {
  test("uses the aged receivables bands and labels, in order", async () => {
    const statement = await getClientStatement(orgId, clientId, "UGX", null, AS_AT);
    expect(statement.ageing.bands.map((b) => b.key)).toEqual([...AGE_BUCKETS]);
    expect(statement.ageing.bands.map((b) => b.label)).toEqual(AGE_BUCKETS.map((b) => AGE_BUCKET_LABEL[b]));
  });

  test("each document lands in its band; a paid invoice is not counted", async () => {
    const statement = await getClientStatement(orgId, clientId, "UGX", null, AS_AT);
    expect(bandsOf(statement)).toEqual({
      notDue: 1000, // due in 10 days
      d1to30: 1500 + 600, // due 10 days ago, part paid; the sale made 20 days ago
      d31to60: 3000, // due 45 days ago
      d61to90: 800, // South, due 70 days ago
      over90: 4000, // due 100 days ago; the paid one beside it adds nothing
    });
  });

  test("the bands add up to the statement's outstanding total", async () => {
    const statement = await getClientStatement(orgId, clientId, "UGX", null, AS_AT);
    expect(statement.totals.outstanding).toBe(10_900);
    expect(statement.ageing.total).toBe(statement.totals.outstanding);
    expect(statement.ageing.bands.reduce((s, b) => s + b.amount, 0)).toBe(statement.totals.outstanding);
  });

  test("owed to you is one figure: the receivables total, the aged report and the statements agree", async () => {
    const [total, aged, one, two] = await Promise.all([
      loadReceivablesTotal(orgId, "UGX"),
      loadAgedReceivables({ orgId, baseCurrency: "UGX", zone: ZONE, asAt: TODAY }),
      getClientStatement(orgId, clientId, "UGX", null, AS_AT),
      getClientStatement(orgId, creditClientId, "UGX", null, AS_AT),
    ]);
    expect(total.total).toBe(11_400);
    expect(aged.totals.total).toBe(total.total);
    expect(one.ageing.total + two.ageing.total).toBe(total.total);
  });

  test("a cart nobody has paid on is not on the statement", async () => {
    const statement = await getClientStatement(orgId, clientId, "UGX", null, AS_AT);
    expect(statement.lines.some((l) => l.number === n("CART"))).toBe(false);
  });

  test("the lines carry the invoice due date, and none for a sale", async () => {
    const statement = await getClientStatement(orgId, clientId, "UGX", null, AS_AT);
    expect(statement.lines.find((l) => l.number === n("D45"))?.dueDate?.getTime()).toBe(daysAgo(45).getTime());
    expect(statement.lines.find((l) => l.number === n("SALE20"))?.dueDate).toBeNull();
  });

  test("a credit balance is in no band", async () => {
    const statement = await getClientStatement(orgId, creditClientId, "UGX", null, AS_AT);
    expect(statement.totals.outstanding).toBe(450);
    expect(bandsOf(statement)).toEqual({ notDue: 0, d1to30: 0, d31to60: 500, d61to90: 0, over90: 0 });
    expect(statement.ageing.bands.every((b) => b.amount >= 0)).toBe(true);
  });

  test("the credit held is reported, and the bands less it equal the outstanding", async () => {
    const statement = await getClientStatement(orgId, creditClientId, "UGX", null, AS_AT);
    expect(statement.ageing.total).toBe(500);
    expect(statement.ageing.credit).toBe(50);
    expect(statement.ageing.total - statement.ageing.credit).toBe(statement.totals.outstanding);
    // No credit on the account: nothing to take off.
    const plain = await getClientStatement(orgId, clientId, "UGX", null, AS_AT);
    expect(plain.ageing.credit).toBe(0);
  });

  test("a branch-limited statement ages that branch's documents only", async () => {
    const north = await getClientStatement(orgId, clientId, "UGX", northId, AS_AT);
    expect(bandsOf(north)).toEqual({ notDue: 1000, d1to30: 2100, d31to60: 3000, d61to90: 0, over90: 4000 });
    expect(north.ageing.total).toBe(north.totals.outstanding);
    const south = await getClientStatement(orgId, clientId, "UGX", southId, AS_AT);
    expect(bandsOf(south)).toEqual({ notDue: 0, d1to30: 0, d31to60: 0, d61to90: 800, over90: 0 });
  });

  test("another business's documents are never included", async () => {
    const statement = await getClientStatement(orgId, clientId, "UGX", null, AS_AT);
    expect(statement.lines.some((l) => l.number === n("OTHER"))).toBe(false);
    const other = await getClientStatement(otherOrgId, clientId, "UGX", null, AS_AT);
    expect(other.lines.map((l) => l.number)).toEqual([n("OTHER")]);
    expect(other.ageing.total).toBe(99_999);
  });

  test("without a zone it uses the business's own time zone", async () => {
    const statement = await getClientStatement(orgId, clientId, "UGX", null, { asAt: TODAY });
    expect(statement.ageing.total).toBe(10_900);
    expect(bandsOf(statement).over90).toBe(4000);
  });
});
