import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
  exchangeDifference,
  listRecordsNeedingRate,
  saveCurrencySettings,
  setMissingRate,
} from "@/lib/currency/settings";
import { settlementBase, syncInvoicePaymentState } from "@/lib/commercial/payment-sync";
import { prisma } from "@/lib/prisma";
import { mainBranch } from "./helpers";

const stamp = Date.now();
const orgId = `org_cur_${stamp}`;
const otherOrgId = `org_cur_other_${stamp}`;
const actorUserId = "user_cur";

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "Cur Org", slug: orgId } });
  await prisma.organization.create({ data: { id: otherOrgId, name: "Cur Other", slug: otherOrgId } });
});

afterAll(async () => {
  const ids = [orgId, otherOrgId];
  await prisma.systemAuditEvent.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.payment.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.invoice.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.organization.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

describe("currency settings", () => {
  test("a new business picks its home currency and the others it uses, and the change is recorded", async () => {
    const result = await saveCurrencySettings(prisma, {
      orgId,
      actorUserId,
      baseCurrency: "kes",
      supportedCurrencies: ["USD", "KES", "usd"],
    });
    expect(result).toMatchObject({ status: "SAVED", baseCurrency: "KES", supportedCurrencies: ["KES", "USD"], changed: true });

    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    expect(org.baseCurrency).toBe("KES");
    expect(org.supportedCurrencies).toBe("KES,USD");

    const events = await prisma.systemAuditEvent.findMany({ where: { orgId, action: "CURRENCY_SETTINGS_CHANGED" } });
    expect(events).toHaveLength(1);
    expect(events[0].actorUserId).toBe(actorUserId);
  });

  test("saving the same settings again writes nothing", async () => {
    const result = await saveCurrencySettings(prisma, { orgId, actorUserId, baseCurrency: "KES", supportedCurrencies: ["USD"] });
    expect(result).toMatchObject({ status: "SAVED", changed: false });
    expect(await prisma.systemAuditEvent.count({ where: { orgId, action: "CURRENCY_SETTINGS_CHANGED" } })).toBe(1);
  });

  test("a currency the system does not know is refused", async () => {
    expect((await saveCurrencySettings(prisma, { orgId, actorUserId, baseCurrency: "XXX", supportedCurrencies: [] })).status).toBe("INVALID");
    expect((await saveCurrencySettings(prisma, { orgId, actorUserId, baseCurrency: "KES", supportedCurrencies: ["XXX"] })).status).toBe("INVALID");
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: orgId } })).supportedCurrencies).toBe("KES,USD");
  });

  test("once a money record exists the home currency stays, and the other currencies can still change", async () => {
    await prisma.invoice.create({
      data: { id: `inv_cur_${stamp}`, orgId, branchId: await mainBranch(prisma, orgId), invoiceNumber: `INV-CUR-${stamp}`, totalAmount: 100, currency: "USD" },
    });

    const locked = await saveCurrencySettings(prisma, { orgId, actorUserId, baseCurrency: "UGX", supportedCurrencies: ["USD"] });
    expect(locked.status).toBe("HOME_LOCKED");
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: orgId } })).baseCurrency).toBe("KES");

    const others = await saveCurrencySettings(prisma, { orgId, actorUserId, baseCurrency: "KES", supportedCurrencies: ["USD", "EUR"] });
    expect(others).toMatchObject({ status: "SAVED", supportedCurrencies: ["KES", "USD", "EUR"] });
  });
});

describe("records in another currency with no rate", () => {
  const invoiceId = `inv_cur_${stamp}`;
  const paymentId = `pay_cur_${stamp}`;

  test("are listed for the business they belong to only", async () => {
    await prisma.payment.create({ data: { id: paymentId, orgId, branchId: await mainBranch(prisma, orgId), invoiceId, amount: 40, currency: "USD" } });
    // Home-currency and already-rated records are not listed.
    await prisma.invoice.create({ data: { id: `inv_cur_home_${stamp}`, orgId, branchId: await mainBranch(prisma, orgId), invoiceNumber: `INV-CURH-${stamp}`, totalAmount: 5000, currency: "KES" } });
    await prisma.invoice.create({
      data: { id: `inv_cur_rated_${stamp}`, orgId, branchId: await mainBranch(prisma, orgId), invoiceNumber: `INV-CURR-${stamp}`, totalAmount: 10, currency: "USD", exchangeRateToBase: 129 },
    });

    const mine = await listRecordsNeedingRate(prisma, orgId, "KES");
    expect(mine.total).toBe(2);
    expect(mine.records.map((r) => r.kind).sort()).toEqual(["invoice", "payment"]);
    expect(mine.records.find((r) => r.kind === "payment")?.name).toBe(`On INV-CUR-${stamp}`);

    const theirs = await listRecordsNeedingRate(prisma, otherOrgId, "UGX");
    expect(theirs.total).toBe(0);
  });

  test("another business cannot set the rate", async () => {
    const result = await setMissingRate(prisma, { orgId: otherOrgId, actorUserId, baseCurrency: "UGX", kind: "invoice", id: invoiceId, rate: "130" });
    expect(result.status).toBe("NOT_FOUND");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).exchangeRateToBase).toBeNull();
  });

  test("a rate that is not a number above zero is refused", async () => {
    for (const rate of ["", "0", "-3", "abc", "1000000"]) {
      const result = await setMissingRate(prisma, { orgId, actorUserId, baseCurrency: "KES", kind: "invoice", id: invoiceId, rate });
      expect(result.status).toBe("INVALID");
    }
    const unknownKind = await setMissingRate(prisma, { orgId, actorUserId, baseCurrency: "KES", kind: "organization", id: orgId, rate: "130" });
    expect(unknownKind.status).toBe("NOT_FOUND");
  });

  test("setting the rate fills it in, updates what is paid on the invoice, and is recorded", async () => {
    expect((await setMissingRate(prisma, { orgId, actorUserId, baseCurrency: "KES", kind: "invoice", id: invoiceId, rate: "1,30" })).status).toBe("SAVED");
    expect((await setMissingRate(prisma, { orgId, actorUserId, baseCurrency: "KES", kind: "payment", id: paymentId, rate: 130 })).status).toBe("SAVED");

    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(invoice.exchangeRateToBase).toBe(130);
    // 40 dollars at 130 shillings, kept in the home currency.
    expect(invoice.paidAmount).toBe(5200);

    expect((await listRecordsNeedingRate(prisma, orgId, "KES")).total).toBe(0);
    expect(await prisma.systemAuditEvent.count({ where: { orgId, action: "EXCHANGE_RATE_SET" } })).toBe(2);
  });

  test("a rate already on a record is never overwritten from here", async () => {
    const result = await setMissingRate(prisma, { orgId, actorUserId, baseCurrency: "KES", kind: "invoice", id: invoiceId, rate: "999" });
    expect(result.status).toBe("NOT_FOUND");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).exchangeRateToBase).toBe(130);
  });
});

describe("exchange gain or loss on a paid document", () => {
  const invoice = { currency: "USD", exchangeRateToBase: 3700 };

  test("a payment at a better rate than the invoice is a gain, at a worse one a loss", () => {
    expect(exchangeDifference(invoice, [{ amount: 100, currency: "USD", exchangeRateToBase: 3750 }], "UGX")).toBe(5000);
    expect(exchangeDifference(invoice, [{ amount: 100, currency: "USD", exchangeRateToBase: 3650 }], "UGX")).toBe(-5000);
  });

  test("part payments add up, each at its own rate", () => {
    const payments = [
      { amount: 60, currency: "USD", exchangeRateToBase: 3750 },
      { amount: 40, currency: "USD", exchangeRateToBase: 3690 },
    ];
    expect(exchangeDifference(invoice, payments, "UGX")).toBe(2600);
  });

  test("no figure is given where there is no honest one", () => {
    // Home-currency document, a payment in a different currency, or a missing rate.
    expect(exchangeDifference({ currency: "UGX", exchangeRateToBase: null }, [{ amount: 100, currency: "UGX", exchangeRateToBase: null }], "UGX")).toBe(0);
    expect(exchangeDifference(invoice, [{ amount: 375000, currency: "UGX", exchangeRateToBase: null }], "UGX")).toBe(0);
    expect(exchangeDifference(invoice, [{ amount: 100, currency: "USD", exchangeRateToBase: null }], "UGX")).toBe(0);
    expect(exchangeDifference({ currency: "USD", exchangeRateToBase: null }, [{ amount: 100, currency: "USD", exchangeRateToBase: 3750 }], "UGX")).toBe(0);
  });
});

describe("money in an invoice's own currency settles it unit for unit", () => {
  const invoice = { currency: "USD", exchangeRateToBase: 3700 };

  test("dollars on a dollar invoice count at the invoice's rate, whatever rate they arrived at", () => {
    expect(settlementBase({ amount: 100, currency: "USD", exchangeRateToBase: 3750 }, invoice, "UGX")).toBe(370000);
    expect(settlementBase({ amount: 100, currency: "USD", exchangeRateToBase: 3650 }, invoice, "UGX")).toBe(370000);
  });

  test("money in any other currency, or on a document with no rate, counts at its own rate", () => {
    expect(settlementBase({ amount: 370000, currency: "UGX", exchangeRateToBase: null }, invoice, "UGX")).toBe(370000);
    expect(settlementBase({ amount: 50, currency: "EUR", exchangeRateToBase: 4000 }, invoice, "UGX")).toBe(200000);
    expect(settlementBase({ amount: 100, currency: "USD", exchangeRateToBase: 3750 }, { currency: "USD", exchangeRateToBase: null }, "UGX")).toBe(375000);
    expect(settlementBase({ amount: 5000, currency: "UGX", exchangeRateToBase: null }, { currency: "UGX", exchangeRateToBase: null }, "UGX")).toBe(5000);
  });

  test("a dollar invoice paid in full is paid, whether the rate rose or fell", async () => {
    for (const [suffix, payRate] of [["up", 3750], ["down", 3650]] as const) {
      const id = `inv_cur_${suffix}_${stamp}`;
      await prisma.invoice.create({
        data: { id, orgId: otherOrgId, branchId: await mainBranch(prisma, otherOrgId), invoiceNumber: `INV-CUR-${suffix}-${stamp}`, totalAmount: 100, currency: "USD", exchangeRateToBase: 3700, status: "ISSUED" },
      });
      await prisma.payment.create({ data: { orgId: otherOrgId, branchId: await mainBranch(prisma, otherOrgId), invoiceId: id, amount: 40, currency: "USD", exchangeRateToBase: payRate } });
      await prisma.$transaction((tx) => syncInvoicePaymentState(tx, { orgId: otherOrgId, invoiceId: id, baseCurrency: "UGX" }));
      let row = await prisma.invoice.findUniqueOrThrow({ where: { id } });
      // 40 of 100 dollars paid: 60 dollars' worth is still owed.
      expect(row.status).toBe("ISSUED");
      expect(row.paidAmount).toBe(148000);

      await prisma.payment.create({ data: { orgId: otherOrgId, branchId: await mainBranch(prisma, otherOrgId), invoiceId: id, amount: 60, currency: "USD", exchangeRateToBase: payRate } });
      await prisma.$transaction((tx) => syncInvoicePaymentState(tx, { orgId: otherOrgId, invoiceId: id, baseCurrency: "UGX" }));
      row = await prisma.invoice.findUniqueOrThrow({ where: { id } });
      expect(row.status).toBe("PAID");
      expect(row.paidAmount).toBe(370000);
    }
  });
});
