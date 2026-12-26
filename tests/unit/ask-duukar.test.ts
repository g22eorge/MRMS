import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { businessFindings, findingsFor, type FindingFigures } from "@/lib/ai/findings";
import { firstRecords, starterQuestions } from "@/lib/ai/starter-questions";
import { morningSummaryContent } from "@/lib/email";
import { HEARD_FROM, heardFromLabel, heardFromOrNull } from "@/lib/heard-from";

const quiet: FindingFigures = {
  currency: "UGX",
  repairs: { overdueJobs: 0, staleJobs: 0, awaitingApproval: 0, waitingForParts: 0 },
  finance: { overdueInvoices: 0, overdueInvoicesTotal: 0, overdueSupplierBills: 0, payables: 0, cashReceived: 10, cashReceivedPrevToDate: 10, cashMarginSignal: 10 },
  inventory: { lowStockParts: 0 },
};
const busy: FindingFigures = {
  currency: "UGX",
  repairs: { overdueJobs: 3, staleJobs: 1, awaitingApproval: 2, waitingForParts: 1 },
  finance: { overdueInvoices: 4, overdueInvoicesTotal: 900_000, overdueSupplierBills: 1, payables: 300_000, cashReceived: 800_000, cashReceivedPrevToDate: 1_000_000, cashMarginSignal: -5 },
  inventory: { lowStockParts: 2 },
};
const ALL = new Set(["JOBS", "INVOICING", "INVENTORY", "PURCHASE_ORDERS", "POS", "REPORTS", "SALES"]);
const admin = { role: "ADMIN" as const, permissions: [] };

describe("what needs attention", () => {
  test("a quiet business has nothing", () => {
    expect(businessFindings(quiet)).toEqual([]);
  });

  test("stopped WhatsApp comes first, to an administrator, who can fix it", () => {
    const stopped = { ...busy, whatsAppTrouble: "The WhatsApp number is not connected, so nothing is being sent" };
    expect(findingsFor(stopped, ALL, admin)[0].key).toBe("whatsapp-stopped");
    expect(findingsFor(stopped, ALL, { role: "FINANCE", permissions: [] }).map((f) => f.key)).not.toContain("whatsapp-stopped");
  });

  test("worst first, money owed at the top, and it states what is overdue rather than everything owed", () => {
    const found = businessFindings(busy);
    expect(found[0].key).toBe("overdue-invoices");
    expect(found[0].text).toBe("4 invoices are overdue, UGX 900K in all.");
    const levels = found.map((f) => ["critical", "serious", "warning"].indexOf(f.severity));
    expect(levels).toEqual([...levels].sort());
  });

  test("leaves out what the business switched off and what the reader cannot open", () => {
    const shop = findingsFor(busy, new Set(["INVOICING", "REPORTS"]), admin).map((f) => f.key);
    expect(shop).toContain("overdue-invoices");
    expect(shop).not.toContain("overdue-jobs");
    expect(shop).not.toContain("low-stock");
    // Supplier bills open only for those who manage stock.
    expect(findingsFor(busy, ALL, { role: "FINANCE", permissions: [] }).map((f) => f.key)).not.toContain("overdue-bills");
    expect(findingsFor(busy, ALL, admin).map((f) => f.key)).toContain("overdue-bills");
  });

  test("income is compared with the same days of last month", () => {
    expect(businessFindings(busy).find((f) => f.key === "income-down")?.text).toContain("down 20% on the same days last month");
    const metrics = readFileSync("lib/ai/business-metrics.ts", "utf8");
    expect(metrics).toContain("revenueDown: cashReceived < cashPreviousToDate.total");
  });
});

describe("what the review of 2026-12-13 found", () => {
  const viewer = (role: "FINANCE" | "SALES_MANAGER") => ({ role, permissions: [] });

  test("no link to a page that sends the reader back", () => {
    expect(findingsFor(busy, ALL, viewer("FINANCE")).map((f) => f.key)).not.toContain("low-stock");
    const money = findingsFor(busy, ALL, viewer("SALES_MANAGER")).find((f) => f.key === "more-out-than-in");
    expect(money?.href).toBeNull();
  });

  test("a shop without invoicing still hears about its money, without a link", () => {
    const keys = findingsFor(busy, new Set(["POS", "REPORTS"]), admin);
    expect(keys.map((f) => f.key)).toEqual(["more-out-than-in", "income-down"]);
    expect(keys.every((f) => f.href === null)).toBe(true);
  });

  test("a tiny drop, or nothing to compare with, is not a finding", () => {
    const at = (now: number, before: number) =>
      businessFindings({ ...quiet, finance: { ...quiet.finance, cashReceived: now, cashReceivedPrevToDate: before } });
    expect(at(999, 1000)).toEqual([]);
    expect(at(-50, 0)).toEqual([]);
  });

  test("on the 1st it speaks of the month that ended", () => {
    const text = businessFindings(busy, "December").map((f) => f.text).join(" ");
    expect(text).toContain("during December");
    expect(text).not.toContain("this month");
  });
});

describe("questions offered", () => {
  test("only about modules the business has", () => {
    expect(starterQuestions(new Set(["REPORTS"])).join()).not.toMatch(/repair|stock|owed|leads/i);
    expect(starterQuestions(ALL).join()).toMatch(/repairs/);
    expect(firstRecords(new Set(["INVOICING"])).every((r) => r.module === "INVOICING")).toBe(true);
  });

  test("none asks who, because the answers never carry client names", () => {
    for (const q of starterQuestions(ALL)) expect(q).not.toMatch(/\bwho\b/i);
  });

  test("a business in another trade is asked about its jobs, not repairs", () => {
    const words = { work: "job", works: "jobs" };
    expect(starterQuestions(ALL, words).join()).not.toMatch(/repair/i);
    expect(starterQuestions(ALL, words)).toContain("Which jobs are blocked or overdue?");
    expect(firstRecords(ALL, words).map((r) => `${r.question} ${r.record}`).join()).not.toMatch(/repair/i);
  });
});

describe("the morning email", () => {
  const base = { to: "a@example.test", name: "Sam", orgName: "Kato & Sons", day: "11 Dec 2026", collected: "UGX 5", spent: "UGX 1", owed: "UGX 9", origin: "https://duukar.com" };

  test("says the money, what to chase and how to turn it off", () => {
    const { subject, html } = morningSummaryContent({ ...base, findings: businessFindings(busy).slice(0, 3) });
    expect(subject).toBe("Kato & Sons: UGX 5 collected 11 Dec 2026");
    expect(html).toContain("4 invoices are overdue");
    expect(html).toContain("https://duukar.com/settings/notifications");
  });

  test("escapes what a user typed", () => {
    const { html } = morningSummaryContent({ ...base, name: "<b>x</b>", findings: [] });
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain("Nothing urgent in your figures today.");
  });

  test("never goes out from a development copy of the real data", () => {
    const route = readFileSync("app/api/cron/morning-summary/route.ts", "utf8");
    expect(route.indexOf('process.env.NODE_ENV !== "production"')).toBeLessThan(route.indexOf("findMany"));
  });

  test("a save by someone without the switch does not turn it off", () => {
    expect(readFileSync("app/(app)/settings/notifications/actions.ts", "utf8")).toContain('user.role === "ADMIN" ? { notifyMorningSummary');
  });
});

test("how they heard is one of our answers or nothing", () => {
  expect(heardFromOrNull(HEARD_FROM[0].value)).toBe(HEARD_FROM[0].value);
  expect(heardFromOrNull("<script>")).toBeNull();
  expect(heardFromOrNull(null)).toBeNull();
  expect(heardFromLabel(null)).toBe("Not answered");
});
