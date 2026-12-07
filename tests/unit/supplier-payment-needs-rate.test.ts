import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { listRecordsNeedingRate, setMissingRate } from "@/lib/currency/settings";
import { prisma } from "@/lib/prisma";
import { ensureMainBranch } from "@/lib/branches/scope";

/**
 * A payment to a supplier with no rate of its own was converted with its
 * bill's rate when it was recorded, so it does not need one. When the bill
 * has no rate either, nothing converted it: it is on the "needs a rate" list.
 */
const stamp = Date.now();
const orgId = `org_sprate_${stamp}`;
const otherOrgId = `org_sprate_other_${stamp}`;
const userId = `user_sprate_${stamp}`;
const supplierId = `sup_sprate_${stamp}`;
const billNoRate = `bill_sprate_none_${stamp}`;
const billRated = `bill_sprate_rated_${stamp}`;
const payOnNoRate = `sp_sprate_none_${stamp}`;
const payOnRated = `sp_sprate_rated_${stamp}`;
const payWithRate = `sp_sprate_own_${stamp}`;

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "SP Rate Org", slug: orgId } });
  await prisma.organization.create({ data: { id: otherOrgId, name: "SP Rate Other", slug: otherOrgId } });
  await prisma.user.create({ data: { id: userId, name: "SP Rate", email: `sprate-${stamp}@example.test`, orgId, role: "ADMIN" } });
  await prisma.supplier.create({ data: { id: supplierId, orgId, name: "Dubai Parts" } });
  const branchId = await ensureMainBranch(prisma, orgId);
  const bill = { orgId, branchId, supplierId, currency: "AED", subtotal: 1000, totalAmount: 1000, createdById: userId };
  await prisma.supplierBill.create({ data: { ...bill, id: billNoRate, billNumber: `SB-NONE-${stamp}` } });
  await prisma.supplierBill.create({ data: { ...bill, id: billRated, billNumber: `SB-RATED-${stamp}`, exchangeRateToBase: 1000 } });
  const payment = { orgId, branchId, currency: "AED", amount: 100, createdById: userId };
  await prisma.supplierPayment.create({ data: { ...payment, id: payOnNoRate, billId: billNoRate } });
  await prisma.supplierPayment.create({ data: { ...payment, id: payOnRated, billId: billRated } });
  await prisma.supplierPayment.create({ data: { ...payment, id: payWithRate, billId: billNoRate, exchangeRateToBase: 1010 } });
});

afterAll(async () => {
  const ids = [orgId, otherOrgId];
  await prisma.systemAuditEvent.deleteMany({ where: { orgId: { in: ids } } });
  // Setting the payment's rate posts its ledger entry, whose author is a
  // Restrict reference to the user: it goes first.
  await prisma.journalEntry.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.supplierPayment.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.supplierBill.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.supplier.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.branch.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.organization.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

describe("a payment to a supplier in another currency", () => {
  test("is listed only when neither it nor its bill has a rate", async () => {
    const { records, total } = await listRecordsNeedingRate(prisma, orgId, "UGX");
    const payments = records.filter((r) => r.kind === "supplierPayment");
    expect(payments.map((r) => r.id)).toEqual([payOnNoRate]);
    expect(payments[0]).toMatchObject({ name: `On SB-NONE-${stamp}`, amount: 100, currency: "AED", href: `/inventory/supplier-bills/${billNoRate}` });
    // The bill with no rate is listed as well; the count covers both.
    expect(records.filter((r) => r.kind === "supplierBill").map((r) => r.id)).toEqual([billNoRate]);
    expect(total).toBe(2);
  });

  test("is not listed for another business, which cannot set its rate", async () => {
    expect((await listRecordsNeedingRate(prisma, otherOrgId, "UGX")).total).toBe(0);
    const result = await setMissingRate(prisma, { orgId: otherOrgId, actorUserId: userId, baseCurrency: "UGX", kind: "supplierPayment", id: payOnNoRate, rate: "1005" });
    expect(result.status).toBe("NOT_FOUND");
    expect((await prisma.supplierPayment.findUniqueOrThrow({ where: { id: payOnNoRate } })).exchangeRateToBase).toBeNull();
  });

  test("one that used its bill's rate is not given a rate from here", async () => {
    const result = await setMissingRate(prisma, { orgId, actorUserId: userId, baseCurrency: "UGX", kind: "supplierPayment", id: payOnRated, rate: "1005" });
    expect(result.status).toBe("NOT_FOUND");
    expect((await prisma.supplierPayment.findUniqueOrThrow({ where: { id: payOnRated } })).exchangeRateToBase).toBeNull();
  });

  test("setting its rate fills it in, takes it off the list and is recorded", async () => {
    const result = await setMissingRate(prisma, { orgId, actorUserId: userId, baseCurrency: "UGX", kind: "supplierPayment", id: payOnNoRate, rate: "1,005" });
    expect(result).toMatchObject({ status: "SAVED", kind: "supplierPayment", name: "Payment to supplier" });
    expect((await prisma.supplierPayment.findUniqueOrThrow({ where: { id: payOnNoRate } })).exchangeRateToBase).toBe(1005);
    const { records } = await listRecordsNeedingRate(prisma, orgId, "UGX");
    expect(records.some((r) => r.kind === "supplierPayment")).toBe(false);
    const audit = await prisma.systemAuditEvent.findFirst({ where: { orgId, entityId: payOnNoRate, action: "EXCHANGE_RATE_SET" } });
    expect(audit).not.toBeNull();
  });
});
