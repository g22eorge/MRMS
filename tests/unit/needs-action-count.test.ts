import { describe, it, expect } from "bun:test";
import { readFileSync } from "node:fs";

/**
 * The headline on the admin dashboard's "Needs action" card.
 *
 * It once read "119 open", then "352 open": the job rows overlap by
 * construction (a job awaiting approval, eight days old and never contacted
 * satisfies three of them), and the failed-message count added every failure
 * ever recorded. The headline now counts each job once, and failed messages
 * are a warning with their cause rather than part of a total.
 */

const DATA = readFileSync("app/(app)/dashboard/sections/needs-action-data.ts", "utf8");
const CARD = readFileSync("app/(app)/dashboard/sections/NeedsActionCard.tsx", "utf8");
const VIEW = readFileSync("app/(app)/dashboard/sections/AdminDashboard.tsx", "utf8");

describe("the headline counts each job once", () => {
  it("is one distinct query over every job row, not a sum of rows", () => {
    expect(DATA).toContain(
      'OR: [stuck, unassigned, uncontacted, unpaid, { status: "AWAITING_APPROVAL" }, { status: "READY_FOR_PICKUP" }]',
    );
    expect(VIEW).not.toContain("needs.reduce((s, n) => s + n.count, 0)");
    expect(VIEW).not.toContain("jobsNeedingActionCount + failedOutboxCount");
  });

  it("is shown as jobs, with messages kept out of it", () => {
    expect(CARD).toContain("data.jobsNeedingAction");
    expect(DATA).not.toContain("jobsNeedingAction + ");
  });
});

describe("every query is scoped to the organisation", () => {
  it("passes orgId to each model it reads", () => {
    // A dashboard number that quietly spans organisations is the worst kind of
    // wrong on a multi-tenant product.
    const reads = DATA.match(/prisma\.\w+\.(count|findMany|findFirst)\(\{[^]*?where: \{[^}]*/g) ?? [];
    expect(reads.length).toBeGreaterThan(10);
    for (const read of reads) expect(read).toContain("orgId");
    expect(DATA).toContain('WHERE "orgId" = ${orgId}');
  });

  it("queries nothing without an organisation", () => {
    expect(DATA).toContain("if (!orgId) return { alert: null, groups: [], jobsNeedingAction: 0 };");
  });
});

describe("the rows", () => {
  it("covers customers waiting, money in, money out and stock, and sales", () => {
    for (const label of [
      "Overdue", "No ${sw.worker}", "Client never updated", "Quote not answered", "Warranty claims",
      "Complaints", "Intake queue", "Completed, unpaid", "Overdue invoices", "Accepted, not invoiced",
      "Ready, not collected", "Supplier bills to pay", "Parts to reorder", "Lead follow-ups due",
    ]) {
      expect(DATA).toContain(label);
    }
  });

  it("leaves out rows with nothing to do instead of a wall of zeros", () => {
    expect(CARD).toContain("r.count > 0");
    expect(CARD).not.toContain("Also clear: ");
  });
});
