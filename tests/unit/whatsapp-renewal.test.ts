import { describe, it, expect, mock } from "bun:test";
import { readFileSync } from "node:fs";

import { ASKED_TO_STOP } from "@/lib/notifications/whatsapp-opt-out-rules";

/**
 * The app cannot monitor a Meta subscription because Meta exposes nothing to
 * read — it only fails sends. This is the module that turns that failure trail
 * into the plain "renew your WhatsApp" verdict an admin can read in the system.
 */

type FakeRow = {
  status: string;
  lastErrorCode: string | null;
  lastError: string | null;
  lastAttemptAt: Date | null;
  sentAt?: Date;
  metaTemplateName?: string;
  providerDeliveryStatus?: string;
  providerDeliveryErrorCode?: string;
  providerDeliveryError?: string;
  to?: string;
  job?: { client: { fullName: string; phone: string } };
  invoice?: { client: { fullName: string; phone: string } };
};

let configured = true;
let healthOk = true;
let outboxRows: FakeRow[] = [];

mock.module("@/lib/notifications/whatsapp", () => ({
  whatsappConfigSummaryForOrg: async () =>
    configured
      ? { configured: true, provider: "meta", businessNumber: "+256700000000" }
      : { configured: false, provider: null, businessNumber: null },
  whatsappHealthCheckForOrg: async () =>
    healthOk ? { ok: true } : { ok: false, error: "WhatsApp health failed: 401 Unauthorized" },
}));

mock.module("@/lib/prisma", () => ({
  prisma: {
    outboundMessage: {
      findMany: async () => outboxRows,
    },
  },
}));

const { assessWhatsAppRenewal, whatsAppTrouble } = await import("@/lib/notifications/whatsapp-renewal");

describe("it is silent when WhatsApp is healthy", () => {
  it("reports ok with no headline when configured and nothing has failed", async () => {
    configured = true;
    healthOk = true;
    outboxRows = [];
    const r = await assessWhatsAppRenewal("org_1");
    expect(r.status).toBe("ok");
    expect(r.headline).toBeNull();
    expect(r.failures).toBe(0);
  });
});

describe("it says when nothing will send because WhatsApp is not set up", () => {
  it("reports attention and points at the credentials", async () => {
    configured = false;
    const r = await assessWhatsAppRenewal("org_1");
    expect(r.status).toBe("attention");
    expect(r.headline).toContain("not set up");
  });
});

describe("it names the reason when Meta is rejecting sends", () => {
  function failedRow(code: string, error: string): FakeRow {
    return { status: "FAILED", lastErrorCode: `API_ERROR_${code}`, lastError: error, lastAttemptAt: new Date() };
  }

  it("calls out a refused card", async () => {
    configured = true;
    healthOk = true;
    outboxRows = [failedRow("131042", "WhatsApp API error: 400 {\"error\":{\"code\":131042,...}}")];
    const r = await assessWhatsAppRenewal("org_1");
    expect(r.status).toBe("broken");
    expect(r.headline).toContain("could not charge your card");
  });

  it("calls out a dead token", async () => {
    outboxRows = [failedRow("190", "WhatsApp API error: 400 {\"error\":{\"code\":190,\"error_subcode\":463}}")];
    const r = await assessWhatsAppRenewal("org_1");
    expect(r.status).toBe("broken");
    expect(r.headline).toContain("token");
  });

  it("calls out a refused card that Meta reports only later, on a message it had accepted", async () => {
    outboxRows = [{
      status: "SENT", lastErrorCode: null, lastError: null, lastAttemptAt: new Date(), sentAt: new Date(), metaTemplateName: "job_created_v2",
      providerDeliveryStatus: "failed", providerDeliveryErrorCode: "131042", providerDeliveryError: '{"code":131042,"title":"Business eligibility payment issue"}',
    }];
    const r = await assessWhatsAppRenewal("org_1");
    expect(r.status).toBe("broken");
    expect(r.notReached).toEqual([]);
    expect(r.headline).toContain("could not charge your card");
    expect(await whatsAppTrouble("org_1")).toBe(r.headline);
  });

  it("reads the code from the text of an approved message's refusal", async () => {
    // These rows were saved as SEND_ERROR, so their cause was never named.
    outboxRows = [{ status: "FAILED", lastErrorCode: "SEND_ERROR", lastError: 'WhatsApp template API error: 400 {"error":{"message":"(#131042) Business eligibility payment issue"', lastAttemptAt: new Date() }];
    expect((await assessWhatsAppRenewal("org_1")).headline).toContain("could not charge your card");
  });

  it("names an unknown Meta code instead of guessing at the cause", async () => {
    outboxRows = [failedRow("131099", "WhatsApp API error: 400 {\"error\":{\"code\":131099}}")];
    const r = await assessWhatsAppRenewal("org_1");
    expect(r.status).toBe("broken");
    expect(r.headline).toContain("131099");
    expect(r.sampleError).toContain("131099");
  });
});

describe("a recipient-level failure is not dressed up as a renewal", () => {
  it("reports attention with a count when the only error is a per-message one", async () => {
    configured = true;
    healthOk = true;
    // 132000 = a template parameter problem on one message; nothing to do with
    // the account.
    outboxRows = [
      { status: "DEAD", lastErrorCode: "API_ERROR_132000", lastError: "Number of parameters does not match", lastAttemptAt: new Date() },
    ];
    const r = await assessWhatsAppRenewal("org_1");
    expect(r.status).toBe("attention");
    expect(r.headline).toContain("1 WhatsApp message did not arrive");
    expect(r.headline).not.toContain("Meta");
  });

  it("does the same for a client who has not written in 24 hours (131047)", async () => {
    outboxRows = [{ status: "FAILED", lastErrorCode: "API_ERROR_131047", lastError: "(#131047) Re-engagement message", lastAttemptAt: new Date() }];
    const r = await assessWhatsAppRenewal("org_1");
    expect(r.status).toBe("attention");
    expect(await whatsAppTrouble("org_1")).toBeNull();
  });

  it("does not count a message held back because the client replied STOP", async () => {
    outboxRows = [{ status: "DEAD", lastErrorCode: null, lastError: ASKED_TO_STOP, lastAttemptAt: new Date() }];
    expect((await assessWhatsAppRenewal("org_1")).status).toBe("ok");
  });
});

describe("a number that is not connected (133010) is said, not hidden", () => {
  // Every message failed this way from September to November 2026 and nothing said so.
  const when = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000);
  const refused = (hoursAgo: number, code: string | null = "API_ERROR_133010"): FakeRow => ({
    status: "FAILED", lastErrorCode: code, lastAttemptAt: when(hoursAgo),
    lastError: 'Media upload failed: 400 {"error":{"message":"(#133010) Account not registered","code":133010}}',
  });
  const went = (hoursAgo: number, metaTemplateName?: string): FakeRow => ({ status: "SENT", lastErrorCode: null, lastError: null, lastAttemptAt: when(hoursAgo), sentAt: when(hoursAgo), metaTemplateName });

  it("says it with the code, and from the text alone", async () => {
    for (const row of [refused(1), refused(1, null)]) {
      outboxRows = [row];
      const r = await assessWhatsAppRenewal("org_1");
      expect(r.status).toBe("broken");
      expect(r.headline).toContain("number is not connected");
    }
  });

  it("goes away once a message has gone out", async () => {
    outboxRows = [went(1), refused(5)];
    expect(await whatsAppTrouble("org_1")).toBeNull();
    outboxRows = [went(9), refused(5)];
    expect(await whatsAppTrouble("org_1")).toContain("not connected");
  });

  it("leaves no warning about the messages it stopped, only about ones that failed alone", async () => {
    outboxRows = [went(1), refused(5), refused(30)];
    expect((await assessWhatsAppRenewal("org_1")).status).toBe("ok");
    const alone = { ...refused(6, "API_ERROR_131047"), lastError: "(#131047) Re-engagement message" };
    outboxRows = [went(1), refused(5), alone];
    const r = await assessWhatsAppRenewal("org_1");
    expect(r.headline).toContain("1 WhatsApp message did not arrive");
    expect(r.failures).toBe(1);
  });

  it("names the client and says why in plain words, not Meta's code", async () => {
    const undelivered = (to: string, hoursAgo: number, extra: Partial<FakeRow> = {}): FakeRow => ({
      status: "SENT", lastErrorCode: null, lastError: null, lastAttemptAt: when(hoursAgo), sentAt: when(hoursAgo), metaTemplateName: "payment_reminder_upcoming_v1",
      providerDeliveryStatus: "failed", providerDeliveryErrorCode: "131026", providerDeliveryError: '{"code":131026,"title":"Message undeliverable"}', to, ...extra,
    });
    const client = { fullName: "Kenneth N", phone: "+256 700 000 111" };
    outboxRows = [undelivered("0700000111", 1, { invoice: { client } })];
    const r = await assessWhatsAppRenewal("org_1");
    expect(r.headline).toBe("1 WhatsApp message did not arrive");
    expect(r.notReached).toEqual([{ who: "Kenneth N, 0700000111", why: expect.stringContaining("may not be on WhatsApp") }]);
    expect(r.sampleError).toBeNull();
    // A message about a job that went to staff is not put down to the client.
    outboxRows = [undelivered("0700000222", 1, { job: { client } })];
    expect((await assessWhatsAppRenewal("org_1")).notReached[0].who).toBe("0700000222");
    // The same client twice is one line, three are named, and it leaves after three days.
    outboxRows = [1, 1, 2, 3, 4].map((n) => undelivered(`070000033${n}`, n));
    const many = await assessWhatsAppRenewal("org_1");
    expect([many.failures, many.notReached.length]).toEqual([5, 3]);
    outboxRows = [undelivered("0700000111", 73)];
    expect((await assessWhatsAppRenewal("org_1")).status).toBe("ok");
  });

  it("keeps a refused card up while only free replies go", async () => {
    const card = { ...refused(5, "API_ERROR_131042"), lastError: "(#131042)" };
    outboxRows = [went(1), card];
    expect(await whatsAppTrouble("org_1")).toContain("could not charge");
    outboxRows = [went(1, "job_created_v2"), card];
    expect(await whatsAppTrouble("org_1")).toBeNull();
  });

  it("says nothing to a business that never connected WhatsApp", async () => {
    configured = false;
    outboxRows = [refused(1)];
    expect(await whatsAppTrouble("org_1")).toBeNull();
    configured = true;
  });
});

describe("a failed health check is reported even when nothing has failed yet", () => {
  it("reports broken with the health error", async () => {
    configured = true;
    healthOk = false;
    outboxRows = [];
    const r = await assessWhatsAppRenewal("org_1");
    expect(r.status).toBe("broken");
    expect(r.headline).toContain("connection check failed");
    expect(r.detail).toContain("401");
  });
});

describe("it is shown where someone would otherwise assume it works", () => {
  it("banner sits on the WhatsApp settings page and surfaces the sample error", () => {
    const src = readFileSync("app/(app)/settings/notifications/whatsapp/page.tsx", "utf8");
    expect(src).toContain("assessWhatsAppRenewal");
    expect(src).toContain("renewal.headline");
    expect(src).toContain("Last error:");
  });

  it("job Messages tab shows outbox status and the failure reason on a bubble", () => {
    const src = readFileSync("components/jobs/JobDetailTabs.tsx", "utf8");
    expect(src).toContain("OutboxStatusBadge");
    expect(src).toContain("m.status !== \"SENT\" && m.lastError");
  });
});

describe("it offers to connect the number only while that is what is missing", () => {
  const row = (status: string, code: string | null): FakeRow => ({ status, lastErrorCode: code, lastError: code, lastAttemptAt: new Date(), sentAt: status === "SENT" ? new Date() : undefined });
  const offered = async (...rows: FakeRow[]) => {
    configured = healthOk = true;
    outboxRows = rows;
    return (await assessWhatsAppRenewal("org_1")).offerConnect;
  };

  it("for a new number, and when Meta says it is not registered", async () => {
    expect(await offered()).toBe(true);
    expect(await offered(row("FAILED", "API_ERROR_133010"))).toBe(true);
    configured = false;
    expect((await assessWhatsAppRenewal("org_1")).offerConnect).toBe(false);
  });

  it("not once messages go out", async () => {
    expect(await offered(row("SENT", null))).toBe(false);
  });
});
