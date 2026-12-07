import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { changeHomeCurrency, homeCurrencyChangeImpact } from "@/lib/currency/home-currency-change";
import { listRecordsNeedingRate } from "@/lib/currency/settings";
import { prisma } from "@/lib/prisma";
import { mainBranch } from "./helpers";

const stamp = Date.now();
const orgId = `org_hcc_${stamp}`;
const otherOrgId = `org_hcc_other_${stamp}`;
const blockedOrgId = `org_hcc_blocked_${stamp}`;
const actorUserId = "user_platform_owner";
const name = `Home Currency Org ${stamp}`;

const invoiceId = `inv_hcc_${stamp}`;
const blankInvoiceId = `inv_hcc_blank_${stamp}`;
const otherInvoiceId = `inv_hcc_other_${stamp}`;

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name, slug: orgId, supportedCurrencies: "UGX,EUR" } });
  await prisma.organization.create({ data: { id: otherOrgId, name: "Other Org", slug: otherOrgId } });
  await prisma.organization.create({ data: { id: blockedOrgId, name: "Blocked Org", slug: blockedOrgId } });

  // Unpaid documents that name their currency, and one whose currency was left blank.
  await prisma.invoice.create({ data: { id: invoiceId, orgId, branchId: await mainBranch(prisma, orgId), invoiceNumber: `INV-HCC-${stamp}`, totalAmount: 370000, currency: "UGX" } });
  await prisma.invoice.create({ data: { id: blankInvoiceId, orgId, branchId: await mainBranch(prisma, orgId), invoiceNumber: `INV-HCCB-${stamp}`, totalAmount: 50000, currency: "" } });
  await prisma.invoice.create({ data: { id: otherInvoiceId, orgId: otherOrgId, branchId: await mainBranch(prisma, otherOrgId), invoiceNumber: `INV-HCCO-${stamp}`, totalAmount: 1000, currency: "" } });
});

afterAll(async () => {
  const ids = [orgId, otherOrgId, blockedOrgId];
  await prisma.systemAuditEvent.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.payment.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.invoice.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.organization.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

const baseOf = async (id: string) => (await prisma.organization.findUniqueOrThrow({ where: { id } })).baseCurrency;

describe("changing a business's home currency from the platform console", () => {
  test("a currency the system does not know is refused", async () => {
    const result = await changeHomeCurrency(prisma, { orgId, actorUserId, newCurrency: "XXX", confirmName: name });
    expect(result.status).toBe("INVALID");
    expect(await baseOf(orgId)).toBe("UGX");
  });

  test("the currency it already has is refused", async () => {
    const result = await changeHomeCurrency(prisma, { orgId, actorUserId, newCurrency: "ugx", confirmName: name });
    expect(result.status).toBe("UNCHANGED");
  });

  test("the wrong business name is refused", async () => {
    const result = await changeHomeCurrency(prisma, { orgId, actorUserId, newCurrency: "USD", confirmName: "Other Org" });
    expect(result.status).toBe("NOT_CONFIRMED");
    expect(await baseOf(orgId)).toBe("UGX");
  });

  test("a business that does not exist is refused", async () => {
    const result = await changeHomeCurrency(prisma, { orgId: `missing_${stamp}`, actorUserId, newCurrency: "USD", confirmName: name });
    expect(result.status).toBe("NOT_FOUND");
  });

  test("a business with money already recorded is refused, and nothing is written", async () => {
    const blockedInvoice = `inv_hcc_blk_${stamp}`;
    await prisma.invoice.create({
      data: { id: blockedInvoice, orgId: blockedOrgId, branchId: await mainBranch(prisma, blockedOrgId), invoiceNumber: `INV-HCCK-${stamp}`, totalAmount: 100, currency: "USD", exchangeRateToBase: 3700 },
    });
    await prisma.payment.create({ data: { id: `pay_hcc_${stamp}`, orgId: blockedOrgId, branchId: await mainBranch(prisma, blockedOrgId), invoiceId: blockedInvoice, amount: 100, currency: "USD", exchangeRateToBase: 3750 } });

    const result = await changeHomeCurrency(prisma, { orgId: blockedOrgId, actorUserId, newCurrency: "USD", confirmName: "blocked org" });
    expect(result.status).toBe("BLOCKED");
    if (result.status !== "BLOCKED") return;
    expect(result.blockers.map((b) => b.key).sort()).toEqual(["moneyMoved", "rated"]);
    expect(await baseOf(blockedOrgId)).toBe("UGX");
    expect(await prisma.systemAuditEvent.count({ where: { orgId: blockedOrgId } })).toBe(0);
  });

  test("the change is made, old documents keep their currency by name, and it is recorded", async () => {
    const before = await homeCurrencyChangeImpact(prisma, orgId, "UGX");
    expect(before.blockers).toEqual([]);
    expect(before.keptInOldCurrency).toBe(1);

    const result = await changeHomeCurrency(prisma, { orgId, actorUserId, newCurrency: "usd", confirmName: `  ${name.toUpperCase()} ` });
    expect(result).toMatchObject({ status: "CHANGED", from: "UGX", to: "USD", keptInOldCurrency: 2, stamped: 1 });

    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    expect(org.baseCurrency).toBe("USD");
    // The old currency stays in the list the business uses.
    expect(org.supportedCurrencies).toBe("USD,UGX,EUR");

    // Nothing converted: same figures, and the currency they were made in.
    const named = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(named).toMatchObject({ totalAmount: 370000, currency: "UGX", exchangeRateToBase: null });
    const blank = await prisma.invoice.findUniqueOrThrow({ where: { id: blankInvoiceId } });
    expect(blank).toMatchObject({ totalAmount: 50000, currency: "UGX", exchangeRateToBase: null });

    // They are now records in another currency with no rate, listed to be given one.
    const needing = await listRecordsNeedingRate(prisma, orgId, "USD");
    expect(needing.records.map((r) => r.id).sort()).toEqual([invoiceId, blankInvoiceId].sort());

    const events = await prisma.systemAuditEvent.findMany({ where: { orgId, action: "ORG_HOME_CURRENCY_CHANGED" } });
    expect(events).toHaveLength(1);
    expect(events[0].actorUserId).toBe(actorUserId);
    expect(events[0].entityId).toBe(orgId);
    expect(JSON.stringify(events[0])).toContain("UGX");
    expect(JSON.stringify(events[0])).toContain("USD");
  });

  test("another business is untouched", async () => {
    const other = await prisma.organization.findUniqueOrThrow({ where: { id: otherOrgId } });
    expect(other.baseCurrency).toBe("UGX");
    expect(other.supportedCurrencies).toBe("UGX");
    // Its blank-currency invoice was not stamped.
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: otherInvoiceId } })).currency).toBe("");
    expect(await prisma.systemAuditEvent.count({ where: { orgId: otherOrgId } })).toBe(0);
  });
});
