import { describe, it, expect, mock, beforeEach } from "bun:test";

/**
 * The payment path, driven end to end.
 *
 * Everything else about this defect has been tested in pieces: the price table
 * in isolation, the rejection reasons by reading the source. None of that
 * demonstrates the thing that matters — that a customer paying today gets what
 * they paid for. On a deployment where no payment has ever completed, "the code
 * is fixed" is a claim about code, not about billing.
 *
 * So this runs the actual webhook handler with Pesapal stubbed at the boundary
 * and asserts what the organisation looks like afterwards. The case that would
 * have failed before is ENTERPRISE: 200,000 charged against a verifier that
 * held 120,000, rejected every time. It has to pass now, and the amount that
 * used to be expected has to fail.
 */

// ── The database, remembered rather than mocked away ─────────────────────────
type OrgRow = {
  id: string; name: string; plan: string; billingStatus: string;
  planRenewsAt: Date | null; flwSubscriptionId: string | null; planCancelledAt: Date | null;
};

let org: OrgRow;
let updates: Array<Record<string, unknown>>;
let billingRows: string[];
let billingIds: Set<string>;
let appliedPayments: Map<string, { id: string; orgId: string; orderTrackingId: string; periodStart: Date; periodEnd: Date; reversedAt: Date | null }>;

mock.module("@/lib/prisma", () => ({
  prisma: {
    organization: {
      findUnique: async () => org,
      update: async ({ data }: { data: Record<string, unknown> }) => {
        updates.push(data);
        org = { ...org, ...(data as Partial<OrgRow>) };
        return org;
      },
      // Activation goes through a conditional update so a transaction cannot be
      // applied twice; the guard is in the WHERE clause, so the mock has to
      // honour it or the idempotency tests would pass for the wrong reason.
      updateMany: async ({ where, data }: {
        where: { id: string; OR?: Array<{ flwSubscriptionId: null | { not: string } }> };
        data: Record<string, unknown>;
      }) => {
        const guard = where.OR?.[1]?.flwSubscriptionId;
        const alreadyThis = org.flwSubscriptionId === (guard && "not" in guard ? guard.not : null);
        if (where.id !== org.id || alreadyThis) return { count: 0 };
        updates.push(data);
        org = { ...org, ...(data as Partial<OrgRow>) };
        return { count: 1 };
      },
    },
    user: { findFirst: async () => ({ email: "admin@customer.test", name: "Customer Admin" }) },
    // recordBillingEvent upserts a real BillingEvent row, keyed by a hash of the
    // idempotency key, so a redelivered webhook writes nothing new. It used to
    // write raw SQL to a lazily created table; the Postgres migration made the
    // model real, and this mock follows it.
    billingEvent: {
      upsert: async ({ where, create }: {
        where: { id: string };
        create: { event: string; status: string };
      }) => {
        if (billingIds.has(where.id)) return { id: where.id };
        billingIds.add(where.id);
        billingRows.push(`${create.event}|${create.status}`);
        return { id: where.id };
      },
    },
    // One row per tracking id, unique: the claim that makes applying once-only.
    subscriptionPayment: {
      createMany: async ({ data }: { data: Array<{ orderTrackingId: string; periodStart: Date; periodEnd: Date; orgId: string }> }) => {
        const row = data[0];
        if (appliedPayments.has(row.orderTrackingId)) return { count: 0 };
        appliedPayments.set(row.orderTrackingId, { ...row, id: row.orderTrackingId, reversedAt: null });
        return { count: 1 };
      },
      findUnique: async ({ where }: { where: { orderTrackingId: string } }) => appliedPayments.get(where.orderTrackingId) ?? null,
      updateMany: async ({ where }: { where: { id: string } }) => {
        const row = appliedPayments.get(where.id);
        if (!row || row.reversedAt) return { count: 0 };
        row.reversedAt = new Date();
        return { count: 1 };
      },
    },
    systemAuditEvent: { create: async () => ({}) },
    $executeRaw: async () => 1,
    $executeRawUnsafe: async () => 1,
    $queryRaw: async () => [],
    $transaction: async (fn: (tx: unknown) => unknown) => {
      const { prisma } = await import("@/lib/prisma");
      return fn(prisma);
    },
  },
}));

mock.module("@/lib/notifications/shop-notices", () => ({ sendShopNotice: async () => 0 }));
mock.module("@/lib/platform-settings", () => ({
  getPlatformSetting: async () => null, // no override; fall back to PLAN_PRICES
}));

mock.module("@/lib/email", () => ({
  sendPaymentConfirmation: async () => undefined,
  sendPaymentFailedAlert: async () => undefined,
}));

// Pesapal itself is the boundary. Everything inside it is the real code.
let tx: Record<string, unknown>;
mock.module("@/lib/pesapal", () => ({
  getTransactionStatus: async () => tx,
  CURRENCY: "UGX",
  parseMerchantRef: (ref: string) => {
    const parts = ref.split("-");
    if (parts.length < 3) return null;
    const codes: Record<string, string> = { STD: "STANDARD", GRW: "GROWTH", PRM: "PREMIUM", ENT: "ENTERPRISE" };
    const last = parts[parts.length - 1];
    const yearly = last.endsWith("Y");
    const plan = codes[yearly ? last.slice(0, -1) : last];
    return plan ? { orgId: parts.slice(0, -2).join("-"), plan, cycle: yearly ? "YEARLY" : "MONTHLY" } : null;
  },
}));

const { GET } = await import("../../../app/api/webhooks/pesapal/route");

/**
 * The handler reads req.nextUrl, which is NextRequest's parsed URL rather than
 * anything a plain Request carries — so the stub supplies exactly that.
 */
function notification(orderTrackingId = "track-1", merchantReference = "org_1-12345-ENT") {
  const nextUrl = new URL("https://app.example.com/api/webhooks/pesapal");
  nextUrl.searchParams.set("OrderTrackingId", orderTrackingId);
  nextUrl.searchParams.set("OrderMerchantReference", merchantReference);
  nextUrl.searchParams.set("OrderNotificationType", "IPNCHANGE");
  return { nextUrl, url: nextUrl.toString() } as never;
}

beforeEach(() => {
  org = {
    id: "org_1", name: "Paying Customer", plan: "STARTER", billingStatus: "TRIALING",
    planRenewsAt: null, flwSubscriptionId: null, planCancelledAt: null,
  };
  updates = [];
  billingRows = [];
  billingIds = new Set();
  appliedPayments = new Map();
  tx = {
    payment_method: "MPESA", amount: 250_000, created_date: "2026-08-30T00:00:00Z",
    confirmation_code: "CONF-1", payment_status_description: "Completed",
    merchant_reference: "org_1-12345-ENT", payment_status_code: "1", currency: "UGX",
    error: { error_type: null, code: null, message: null },
  };
});

describe("a customer pays for ENTERPRISE — the case that always failed", () => {
  it("activates them", async () => {
    // 250,000 is what checkout charges today. ENTERPRISE is the tier the old
    // verifier held at the wrong figure and rejected every time, whatever the
    // ladder happened to be — which is why it stays the worked example here.
    const res = await GET(notification());
    expect(res.status).toBe(200);
    expect(org.billingStatus).toBe("ACTIVE");
    expect(org.plan).toBe("ENTERPRISE");
  });

  it("stamps the tracking id, which is how anyone can later tell they paid", async () => {
    await GET(notification("track-99"));
    expect(org.flwSubscriptionId).toBe("track-99");
  });

  it("sets a renewal date a month out", async () => {
    await GET(notification());
    expect(org.planRenewsAt).toBeInstanceOf(Date);
    expect((org.planRenewsAt as Date).getTime()).toBeGreaterThan(Date.now());
  });

  it("records the payment rather than only acting on it", async () => {
    await GET(notification());
    expect(billingRows.some((r) => r.startsWith("charge.completed"))).toBe(true);
  });
});

describe("the amount is still checked — the fix is not 'accept everything'", () => {
  it("refuses an ENTERPRISE notification paying a superseded price", async () => {
    // 200,000 was the ENTERPRISE price until the ladder was reset to attract
    // sign-ups. A payment at yesterday's figure is a mismatch today, and the
    // point of the assertion is that the verifier follows the table rather than
    // remembering a number.
    tx.amount = 200_000;
    await GET(notification());
    expect(org.billingStatus).toBe("TRIALING");
    expect(updates).toHaveLength(0);
  });

  it("says why, instead of vanishing", async () => {
    tx.amount = 200_000;
    await GET(notification());
    expect(billingRows.some((r) => r.includes("amount-mismatch-paid-200000-expected-250000"))).toBe(true);
  });

  it("refuses a foreign currency at the right number", async () => {
    tx.currency = "KES";
    await GET(notification());
    expect(org.billingStatus).toBe("TRIALING");
    expect(billingRows.some((r) => r.includes("currency-mismatch"))).toBe(true);
  });
});

describe("every plan the billing page sells now completes", () => {
  const cases = [
    ["STD", "STANDARD", 35_000],
    ["GRW", "GROWTH", 75_000],
    ["PRM", "PREMIUM", 150_000],
    ["ENT", "ENTERPRISE", 250_000],
  ] as const;

  for (const [code, plan, price] of cases) {
    it(`${plan} at ${price.toLocaleString()} activates`, async () => {
      // Three of these four were absent from the old verifier entirely, so the
      // lookup returned null and the payment was dropped.
      tx.amount = price;
      tx.merchant_reference = `org_1-12345-${code}`;
      await GET(notification("track-x", `org_1-12345-${code}`));
      expect(org.billingStatus).toBe("ACTIVE");
      expect(org.plan).toBe(plan);
    });
  }
});

describe("a forged reference is refused and written down", () => {
  it("does not activate an organisation somebody did not pay for", async () => {
    // The notification claims one reference; Pesapal reports another.
    tx.merchant_reference = "someone_else-99999-ENT";
    await GET(notification("track-1", "org_1-12345-ENT"));
    expect(org.billingStatus).toBe("TRIALING");
    expect(billingRows.some((r) => r.includes("possible-forgery"))).toBe(true);
  });
});

describe("a payment that did not complete changes nothing", () => {
  for (const status of ["Failed", "Pending", "Invalid"]) {
    it(`${status} leaves the organisation alone`, async () => {
      tx.payment_status_description = status;
      await GET(notification());
      expect(org.billingStatus).toBe("TRIALING");
      expect(org.flwSubscriptionId).toBeNull();
    });
  }
});

describe("one payment grants one month, however many times it is delivered", () => {
  /**
   * The defect this closes was not an edge case. Pesapal redirects the
   * customer's browser to /api/billing/callback AND sends a server-to-server
   * notification to this webhook, for the same transaction, on every single
   * successful payment. Both paths extended planRenewsAt from its current
   * value and neither checked whether the transaction had already been
   * applied, so every payment bought two months. Retries added more.
   */
  it("does not extend twice for the same transaction", async () => {
    await GET(notification("track-same"));
    const afterFirst = (org.planRenewsAt as Date).getTime();

    await GET(notification("track-same"));
    expect((org.planRenewsAt as Date).getTime()).toBe(afterFirst);
  });

  it("still activates on the redelivery rather than reverting anything", async () => {
    await GET(notification("track-same"));
    await GET(notification("track-same"));
    expect(org.billingStatus).toBe("ACTIVE");
    expect(org.flwSubscriptionId).toBe("track-same");
  });

  it("writes nothing at all the second time", async () => {
    await GET(notification("track-same"));
    const writes = updates.length;
    await GET(notification("track-same"));
    expect(updates.length).toBe(writes);
  });

  it("survives a burst of redeliveries", async () => {
    // Pesapal retries when it does not get a clean acknowledgment.
    await GET(notification("track-same"));
    const afterFirst = (org.planRenewsAt as Date).getTime();
    for (let i = 0; i < 5; i++) await GET(notification("track-same"));
    expect((org.planRenewsAt as Date).getTime()).toBe(afterFirst);
  });

  it("but a genuinely new transaction does extend — this is not just a freeze", () => {
    // The guard keys on the tracking id, so next month's payment still counts.
    // Without this the fix would quietly break renewals instead of double-billing.
    return (async () => {
      await GET(notification("track-month-1"));
      const afterFirst = (org.planRenewsAt as Date).getTime();
      await GET(notification("track-month-2"));
      expect((org.planRenewsAt as Date).getTime()).toBeGreaterThan(afterFirst);
    })();
  });
});

describe("an earlier payment cannot be replayed after a later one", () => {
  it("does not extend when last month's notification is delivered again", async () => {
    await GET(notification("track-month-1"));
    await GET(notification("track-month-2"));
    const afterBoth = (org.planRenewsAt as Date).getTime();

    // "Already applied" used to be one slot holding the last tracking id, so
    // alternating two paid transactions extended the plan every time.
    await GET(notification("track-month-1"));
    await GET(notification("track-month-2"));
    await GET(notification("track-month-1"));
    expect((org.planRenewsAt as Date).getTime()).toBe(afterBoth);
  });
});

describe("a reversed payment gives back the period it bought", () => {
  it("moves the renewal date back once, however often the reversal arrives", async () => {
    await GET(notification("track-month-1"));
    const afterFirst = (org.planRenewsAt as Date).getTime();
    await GET(notification("track-month-2"));

    tx.payment_status_description = "Reversed";
    await GET(notification("track-month-2"));
    expect((org.planRenewsAt as Date).getTime()).toBe(afterFirst);

    await GET(notification("track-month-2"));
    expect((org.planRenewsAt as Date).getTime()).toBe(afterFirst);
  });

  it("changes nothing for a payment that was never applied", async () => {
    await GET(notification("track-month-1"));
    const before = (org.planRenewsAt as Date).getTime();
    tx.payment_status_description = "Reversed";
    await GET(notification("track-unknown"));
    expect((org.planRenewsAt as Date).getTime()).toBe(before);
  });
});

describe("a customer pays for a year", () => {
  it("is charged ten months and given twelve", async () => {
    tx.amount = 2_500_000;
    tx.merchant_reference = "org_1-12345-ENTY";
    await GET(notification("track-year", "org_1-12345-ENTY"));
    expect(org.billingStatus).toBe("ACTIVE");
    const months = ((org.planRenewsAt as Date).getTime() - Date.now()) / (30.4 * 24 * 3600 * 1000);
    expect(months).toBeGreaterThan(11.5);
    expect(months).toBeLessThan(12.5);
  });

  it("refuses a yearly reference paid at the monthly price", async () => {
    tx.amount = 250_000;
    tx.merchant_reference = "org_1-12345-ENTY";
    await GET(notification("track-year-short", "org_1-12345-ENTY"));
    expect(org.billingStatus).toBe("TRIALING");
    expect(billingRows.some((r) => r.includes("amount-mismatch-paid-250000-expected-2500000"))).toBe(true);
  });
});
