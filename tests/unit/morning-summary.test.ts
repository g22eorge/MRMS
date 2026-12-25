import { beforeEach, describe, expect, mock, test } from "bun:test";

type Admin = { id: string; name: string; email: string; on: boolean; sentOn: string | null };
let admins: Admin[]; let org: Record<string, unknown>; let used: boolean; let collected: number; let mailWorks: boolean;
let mails: Array<{ to: string; day: string; clients?: unknown }>; let asOf: Date | null;

mock.module("@/lib/prisma", () => ({
  prisma: {
    organization: { findUnique: async () => org },
    auditLog: { findFirst: async () => (used ? { id: "a" } : null) },
    user: { findMany: async () => admins.filter((a) => a.on) },
    notificationPreferences: {
      upsert: async () => ({}),
      updateMany: async ({ where, data }: { where: { userId: string; morningSummarySentOn?: string }; data: { morningSummarySentOn: string | null } }) => {
        const admin = admins.find((a) => a.id === where.userId)!;
        const matches = where.morningSummarySentOn !== undefined ? admin.sentOn === where.morningSummarySentOn : admin.sentOn !== data.morningSummarySentOn;
        if (matches) admin.sentOn = data.morningSummarySentOn;
        return { count: matches ? 1 : 0 };
      },
    },
  },
}));
mock.module("@/lib/module-access", () => ({ getOrgModules: async () => new Set(["REPORTS", "INVOICING"]) }));
mock.module("@/lib/ai-governance", () => ({ getAiSettings: async () => ({ aiEnabled: true, insightsEnabled: true }) }));
mock.module("@/lib/email", () => ({ sendMorningSummary: async (m: { to: string; day: string }) => { if (mailWorks) mails.push(m); return mailWorks; } }));
mock.module("@/lib/ai/business-metrics", () => ({
  pctChange: () => 0,
  buildBusinessDataPack: async (_org: string, at: Date) => {
    asOf = at;
    return {
      currency: "UGX", today: { collected, spent: 0 },
      repairs: { overdueJobs: 0, staleJobs: 0, awaitingApproval: 0, waitingForParts: 0 },
      finance: { receivables: 0, overdueInvoices: 0, overdueInvoicesTotal: 0, overdueSupplierBills: 0, payables: 0, cashReceived: 0, cashReceivedPrevToDate: 0, cashMarginSignal: 0 },
      inventory: { lowStockParts: 0 },
    };
  },
}));

let week = { newThisWeek: 0, quietThisWeek: 0 };
mock.module("@/lib/clients/stages", () => ({ stagedClients: async () => [], clientWeek: () => week }));

const { runMorningSummaryForOrg } = await import("@/lib/morning-summary");
const NOW = new Date("2026-12-12T04:30:00Z");

beforeEach(() => {
  admins = [{ id: "u1", name: "A", email: "a@example.test", on: true, sentOn: null }, { id: "u2", name: "B", email: "b@example.test", on: false, sentOn: null }];
  org = { name: "Shop", plan: "STARTER", billingStatus: "TRIALING", trialEndsAt: new Date("2099-01-01"), planRenewsAt: null, planCancelledAt: null, isActive: true };
  used = true; collected = 5000; mailWorks = true; mails = []; asOf = null;
});

describe("the morning summary run", () => {
  test("goes once a day, only to those who have it on, about yesterday", async () => {
    expect(await runMorningSummaryForOrg("o1", NOW)).toEqual({ sent: 1, failed: 0 });
    expect(await runMorningSummaryForOrg("o1", NOW)).toEqual({ sent: 0, failed: 0 });
    expect(mails.map((m) => m.to)).toEqual(["a@example.test"]);
    // The last moment of 11 December in Kampala.
    expect(asOf?.toISOString()).toBe("2026-12-11T20:59:59.999Z");
  });

  test("a refused email can be tried again the same day", async () => {
    mailWorks = false;
    expect(await runMorningSummaryForOrg("o1", NOW)).toEqual({ sent: 0, failed: 1 });
    mailWorks = true;
    expect(await runMorningSummaryForOrg("o1", NOW)).toEqual({ sent: 1, failed: 0 });
  });

  test("says nothing to a read-only, unused or silent business", async () => {
    org = { ...org, plan: "GROWTH", trialEndsAt: new Date("2020-01-01") };
    expect((await runMorningSummaryForOrg("o1", NOW)).sent).toBe(0);
    org = { ...org, trialEndsAt: new Date("2099-01-01") }; used = false;
    expect((await runMorningSummaryForOrg("o1", NOW)).sent).toBe(0);
    used = true; collected = 0;
    expect((await runMorningSummaryForOrg("o1", NOW)).sent).toBe(0);
    expect(mails).toEqual([]);
  });

  test("carries last week's clients on a Monday only", async () => {
    week = { newThisWeek: 2, quietThisWeek: 3 };
    await runMorningSummaryForOrg("o1", new Date("2026-12-14T04:30:00Z"));
    await runMorningSummaryForOrg("o1", new Date("2026-12-15T04:30:00Z"));
    expect(mails.map((m) => m.clients)).toEqual([week, undefined]);
    week = { newThisWeek: 0, quietThisWeek: 0 };
  });
});
