import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { failureReason, judge, messageTrouble } from "@/lib/platform/message-health";
import { withoutAddresses } from "@/lib/error-events";
import { EIS_ORG_ID } from "@/lib/org";

const day = (n: number) => new Date(Date.UTC(2026, 11, n));
const row = (over: Partial<Parameters<typeof judge>[0]> = {}) => judge({
  orgId: "o1", orgName: "Shop", channel: "EMAIL", sent: 0, failed: 3, failedSince: 3,
  lastSentAt: null, failingSince: day(8), lastError: "API key is invalid", ...over,
});

describe("whether a business's messages go out", () => {
  it("takes one failure for a fault of the account, and several in a row for anything else", () => {
    expect(row({ failed: 1, failedSince: 1 }).state).toBe("NOT_SENDING");
    const wrongAddress = { lastError: "Invalid recipient", sent: 50, lastSentAt: day(9) };
    expect(row({ ...wrongAddress, failed: 1, failedSince: 1 })).toMatchObject({ state: "SOME_FAILED", needsOperator: false });
    expect(row({ ...wrongAddress, failed: 3, failedSince: 3 }).state).toBe("NOT_SENDING");
    expect(row({ lastSentAt: day(11), sent: 1, failedSince: 0 }).state).toBe("SOME_FAILED");
    expect(row({ failed: 0, failedSince: 0, sent: 4 }).reason).toBeNull();
  });

  it("does not raise what a customer has to settle, but does Eagle Info or email", () => {
    const off = { lastError: "WhatsApp not configured", channel: "WHATSAPP" as const };
    expect(row(off)).toMatchObject({ state: "NOT_SET_UP", needsOperator: false });
    expect(row({ channel: "SMS", lastError: "SMS quota exceeded (50/50 used this month)" }).needsOperator).toBe(false);
    expect(row({ ...off, orgId: EIS_ORG_ID }).needsOperator).toBe(true);
    expect(row({ lastError: "Email not configured" }).needsOperator).toBe(true);
    expect(messageTrouble([row(), row({ ...off, orgId: EIS_ORG_ID }), row()]).channels).toBe("Email, WhatsApp");
  });

  it("is a new matter for another business, or after something was sent again", () => {
    const first = messageTrouble([row()]).which;
    expect(messageTrouble([row({ orgId: "o2" })]).which).not.toBe(first);
    expect(messageTrouble([row({ lastSentAt: day(9) })]).which).not.toBe(first);
    expect(messageTrouble([row({ failed: 9, failedSince: 9 })]).which).toBe(first);
  });

  it("gives the reason in plain words and never an address or a number", () => {
    expect(failureReason("(#133010) Account not registered")).toContain("not registered with Meta");
    expect(failureReason('{"code":131042,"title":"Business eligibility payment issue"}')).toBe("Meta could not charge the WhatsApp card.");
    expect(failureReason("The duukar.com domain is not verified")).toContain("not verified");
    expect(failureReason("Cannot send to jane@example.com or +256700123456")).toBe("Cannot send to (address) or (number)");
    expect(withoutAddresses("<jane@example.com>")).toBe("<(address)>");
    expect(failureReason(null)).toBe("No reason was recorded.");
  });

  it("is for the platform administrator only", () => {
    const page = readFileSync("app/(platform)/platform/messages/page.tsx", "utf8");
    expect(page.indexOf("await requirePlatformAdmin()")).toBeLessThan(page.indexOf("await loadMessageHealth()"));
  });
});

describe("a read-only business", () => {
  it("can open Currencies, and still cannot save there", () => {
    const source = readFileSync("app/(app)/settings/currencies/page.tsx", "utf8");
    const [saves, page] = source.split("export default async function CurrenciesPage");
    expect(page).not.toContain("assertOrgCanMutate");
    expect(saves.match(/assertOrgCanMutate\(\{/g)).toHaveLength(2);
  });
});
