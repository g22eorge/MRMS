import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import Anthropic from "@anthropic-ai/sdk";

import { copilotTrouble } from "@/lib/ai/copilot-model";
import { redactPii } from "@/lib/ai-governance";
import { assistantDownNote, fallbackAnswer, type FallbackData } from "@/lib/ai/copilot-fallback";

const busy: FallbackData = {
  currency: "UGX",
  repairs: { overdueJobs: 3, staleJobs: 1, awaitingApproval: 2, waitingForParts: 1 },
  inventory: { lowStockParts: 2, topLowStockParts: [{ name: "iPhone 12 screen", qtyOnHand: 1, reorderLevel: 3 }] },
  finance: {
    overdueInvoices: 4,
    overdueInvoicesTotal: 900_000,
    receivables: 1_250_000,
    overdueSupplierBills: 1,
    payables: 300_000,
    cashReceived: 800_000,
    cashReceivedPrevToDate: 1_000_000,
    cashMarginSignal: -150_000,
    externalRepairCost: 200_000,
  },
  today: { collected: 120_000, collectedYesterday: 90_000, spent: 15_000 },
  sales: { openLeads: 5, pipelineValue: 2_000_000, targetProgressPct: 42.5 },
};

const quiet: FallbackData = {
  currency: "UGX",
  repairs: { overdueJobs: 0, staleJobs: 0, awaitingApproval: 0, waitingForParts: 0 },
  inventory: { lowStockParts: 0, topLowStockParts: [] },
  finance: {
    overdueInvoices: 0, overdueInvoicesTotal: 0, receivables: 0, overdueSupplierBills: 0, payables: 0,
    cashReceived: 10, cashReceivedPrevToDate: 10, cashMarginSignal: 10, externalRepairCost: 0,
  },
  today: { collected: 0, collectedYesterday: 0, spent: 0 },
  sales: { openLeads: 0, pipelineValue: 0, targetProgressPct: null },
};

const QUESTIONS = ["How is stock?", "Which jobs are stuck?", "How is cash this month?", "Are sales on target?", "What should I do today?"];

// Words a shop owner does not use, or that describe how the assistant works.
const TECHNICAL = /\b(API|LLM|model|fallback|service unavailable|error code|rules?-based|built-in rules|copilot|pipeline|receivables?|payables?|threshold|signal|stockouts?|bottlenecks?|KPI|margin)\b/i;

describe("the answer given from the figures when the assistant cannot answer", () => {
  test("uses no technical words, whatever is asked", () => {
    for (const data of [busy, quiet]) {
      for (const question of QUESTIONS) {
        const answer = fallbackAnswer(question, data);
        expect(answer).not.toMatch(TECHNICAL);
        expect(answer).not.toMatch(/\(s\)/); // "3 item(s)" is not how anyone speaks
      }
    }
  });

  test("tells what is owed to you from what you owe, and money from stock", () => {
    expect(fallbackAnswer("How much do I owe suppliers?", busy)).toStartWith("Money you owe");
    expect(fallbackAnswer("Which supplier invoices are unpaid?", busy)).toStartWith("Money you owe");
    expect(fallbackAnswer("How much am I owed?", busy)).toStartWith("Money owed to you");
    expect(fallbackAnswer("How much did I spend today?", busy)).toStartWith("Today so far");
    expect(fallbackAnswer("Today, how much have I collected?", busy)).toStartWith("Today so far");
    expect(fallbackAnswer("What stock was received today?", busy)).toStartWith("Stock running low");
  });

  test("keeps the real figures", () => {
    const answer = fallbackAnswer("How is cash this month?", busy);
    expect(answer).toContain("UGX 200,000"); // outside technicians
    expect(answer).toContain("4 invoices are past the due date");
    expect(answer).toContain("worth UGX 900,000");
    expect(answer).toContain("down 20% on the same days last month");
    expect(answer).toContain("by UGX 150,000");
    expect(fallbackAnswer("stock", busy)).toContain("iPhone 12 screen (1 left, reorder at 3)");
    expect(fallbackAnswer("sales target", busy)).toContain("42.5%");
  });

  test("one of something is not written as many", () => {
    const answer = fallbackAnswer("jobs", busy);
    expect(answer).toContain("1 open job has had no update");
    expect(answer).toContain("1 job is waiting for parts");
  });

  test("a quiet business is told nothing stands out", () => {
    const answer = fallbackAnswer("anything", quiet);
    expect(answer).not.toContain("What to watch");
    expect(answer).toContain("Nothing stands out today.");
  });
});

describe("the line above the figures when the assistant is down", () => {
  test("says what happened and what to do, in plain words", () => {
    for (const trouble of ["busy", "settings", "down", "limit"] as const) {
      const note = assistantDownNote(trouble);
      expect(note).toContain("Here is what your figures say.");
      expect(note).not.toMatch(TECHNICAL);
      expect(note).not.toMatch(/key|rejected|rate limit/i);
    }
  });

  test("no credit, a refused key or a missing model is not called a passing fault", () => {
    const refused = (status: number, type: string, message: string) =>
      copilotTrouble(Anthropic.APIError.generate(status, { type: "error", error: { type, message } }, undefined, new Headers()));
    expect(refused(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API.")).toBe("settings");
    expect(refused(401, "authentication_error", "invalid x-api-key")).toBe("settings");
    expect(refused(404, "not_found_error", "model: claude-nothing")).toBe("settings");
    expect(refused(429, "rate_limit_error", "slow down")).toBe("busy");
    expect(refused(529, "overloaded_error", "Overloaded")).toBe("down");
  });

  test("every failure is recorded where the platform can see it", () => {
    const route = readFileSync("app/api/ai-business-copilot/route.ts", "utf8");
    expect(route.match(/await recordNoAnswer\(/g)).toHaveLength(2);
  });

  test("the route puts it above the figures whenever the assistant failed", () => {
    const route = readFileSync("app/api/ai-business-copilot/route.ts", "utf8");
    expect(route).toContain('`${assistantDownNote("down")}\\n\\n${fallbackAnswer(question, dataPack, details)}`');
    expect(route).toContain("`${assistantDownNote(copilotTrouble(error))}\\n\\n${fallbackAnswer(question, dataPack, details)}`");
  });
});

describe("was this helpful", () => {
  const src = readFileSync("components/ai-insights/BusinessCopilot.tsx", "utf8");

  test("thanks only once the answer was saved", () => {
    expect(src).toContain('mark(res.ok ? "saved" : "failed")');
    expect(src).toContain('{msg.feedbackState === "saved" && (');
    expect(src).not.toContain("{msg.feedback && (");
    // A failed request no longer disappears.
    expect(src).not.toContain(".catch(() => {})");
  });

  test("a failure says it was not saved and can be tried again", () => {
    expect(src).toContain("Your answer was not saved. Try again.");
    expect(src).toContain('disabled={msg.feedbackState === "saving"}');
  });
});

describe("naming the records behind the figures", () => {
  const details = {
    heldUpJobsTotal: 1,
    heldUpJobs: [{ job: "JOB-2026-0007", device: "HP ProBook 450", stage: "Waiting for parts", daysSinceReceived: 12, hasTechnician: false, why: ["overdue", "waiting for parts"] }],
    overdueInvoices: [{ invoice: "INV-2026-0031", owed: 450_000, daysOverdue: 21 }],
    spendingByCategory: [{ category: "Rent", thisMonth: 800_000, sameDaysLastMonth: 600_000 }],
  };

  test("says which job and which invoice, not only how many", () => {
    const jobs = fallbackAnswer("Which repairs are blocked or overdue?", busy, details);
    expect(jobs).toContain("JOB-2026-0007, HP ProBook 450: overdue, waiting for parts. Received 12 days ago, no technician yet.");
    expect(jobs).not.toContain("INV-2026-0031");
    expect(fallbackAnswer("How much am I owed?", busy, details)).toContain("INV-2026-0031: UGX 450,000, 21 days late.");
    expect(fallbackAnswer("Why might income be down?", busy, details)).toContain("Rent: UGX 800,000, against UGX 600,000");
    const broad = fallbackAnswer("What should I focus on today?", busy, details);
    expect(broad).toContain("JOB-2026-0007");
    expect(broad).toContain("INV-2026-0031");
  });

  test("does not list clients' invoices under what the business owes", () => {
    const answer = fallbackAnswer("How much do I owe suppliers?", busy, details);
    expect(answer).toStartWith("Money you owe");
    expect(answer).not.toContain("INV-2026-0031");
  });

  test("does not say repairs are moving while one waits for parts", () => {
    const waiting = { ...quiet, repairs: { ...quiet.repairs, waitingForParts: 1 } };
    expect(fallbackAnswer("How are repairs?", waiting, details)).not.toContain("Repairs are moving");
  });

  test("a document number is kept and a phone number is not", () => {
    expect(redactPii("INV-2026-0031 and JOB-EIS-2025-0007, call +256 772 123456 or 0772123456")).toBe("INV-2026-0031 and JOB-EIS-2025-0007, call [phone] or [phone]");
  });

  test("the records read for an answer hold no name, phone number or note", () => {
    const source = readFileSync("lib/ai/business-detail.ts", "utf8");
    expect(source).not.toMatch(/\b(client|supplier|assignedTo|fullName|phone|email|issueDescription|notes|statusNote|description)\s*:\s*(true|\{)/);
  });
});
