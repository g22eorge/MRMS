import { readFileSync } from "node:fs";
import { describe, expect, it } from "bun:test";

import { needFilterWhere, parseNeedFilter } from "@/lib/dashboard/needs-action-filters";
import { messagingCause } from "@/app/(app)/dashboard/sections/needs-action-data";

describe("needs action: one definition for the row and the list it opens", () => {
  it("accepts only the known filters", () => {
    expect(parseNeedFilter("stuck")).toBe("stuck");
    expect(parseNeedFilter("unpaid")).toBe("unpaid");
    expect(parseNeedFilter("everything")).toBeNull();
    expect(parseNeedFilter(undefined)).toBeNull();
  });

  it("\"stuck\" is the overdue rule, so it is not a filter of its own here", () => {
    // Overdue (lib/jobs/overdue.ts, tests/unit/job-overdue.test.ts) never
    // counts a job waiting for the customer to collect.
    const data = readFileSync("app/(app)/dashboard/sections/needs-action-data.ts", "utf8");
    expect(data).toContain("const stuck: Prisma.JobWhereInput = jobs ? await overdueJobWhere(prisma, { orgId, ...branch }, now) : {};");
    expect(data).toContain('href: "/jobs?overdue=1"');
    expect(readFileSync("lib/dashboard/needs-action-filters.ts", "utf8")).toContain('needFilterWhere(need: Exclude<NeedFilter, "stuck">');
  });

  it("counts unassigned work and unpaid completed jobs", () => {
    expect(needFilterWhere("unassigned")).toMatchObject({ assignedToId: null });
    expect(needFilterWhere("unpaid")).toEqual({ status: { in: ["COMPLETED", "DELIVERED"] }, clientBill: { gt: 0 }, clientPaid: false });
    expect(needFilterWhere("uncontacted")).toMatchObject({ lastClientContactAt: null });
  });

  it("is what the job list, its overdue chip and the dashboard use", () => {
    // The job list's filter is lib/jobs/list-where: the page and its spreadsheet download call it.
    expect(readFileSync("app/(app)/jobs/page.tsx", "utf8")).toContain("await jobListWhere(prisma, {");
    const jobs = readFileSync("lib/jobs/list-where.ts", "utf8");
    expect(jobs).toContain('...(need ? [need === "stuck" ? overdueWhere : needFilterWhere(need)] : []),');
    // The overdue chip has its own rule since 2026-12-06 (lib/jobs/overdue,
    // tests/unit/job-overdue.test.ts): past the promised time, else 7 days.
    expect(jobs).toContain('filters.overdue === "1" ? { AND: [filteredWhere, overdueWhere] } : filteredWhere');

  });

  it("opens overdue invoices with the same rule it counts them by", () => {
    const list = readFileSync("app/(app)/documents/invoices/page.tsx", "utf8");
    expect(list).toContain('agingFilter === "overdue"');
    // One rule for the count, the row label and the filter: issued, owed and
    // a full day past its due date, by lib/finance/invoice-due.ts (AK2a).
    expect(list).toContain('const isOverdue = inv.status === "ISSUED" && !isPaid && !isVoid && daysOverdue >= 1;');
    expect(list).toContain("invoiceDueDate(inv, paymentTermsDays)");
    expect(list).toContain('if (agingFilter === "overdue") return base.filter((i) => i.isOverdue);');
    const data = readFileSync("app/(app)/dashboard/sections/needs-action-data.ts", "utf8");
    expect(data).toContain("now.getTime() - invoiceDueDate(inv, termsDays).getTime() >= DAY_MS");
  });
});

describe("needs action: failed messages become one cause", () => {
  it("names the thing to fix", () => {
    expect(messagingCause("The app.eagleinfosolutions.com domain is not verified").title).toBe("Email domain isn't verified");
    expect(messagingCause(null).title).toBe("Messages are failing to send");
  });

  it("never warns about WhatsApp: an organisation may not use it at all", () => {
    // Owner's decision 2026-12-04. WhatsApp failures stay in the outbox.
    const data = readFileSync("app/(app)/dashboard/sections/needs-action-data.ts", "utf8");
    expect(data).toContain('channel: { not: "WHATSAPP" },');
    for (const error of ["WhatsApp not configured", "(#133010) Account not registered", "Invalid OAuth access token"]) {
      expect(messagingCause(error).title).not.toContain("WhatsApp");
    }
  });

  it("no work page carries a WhatsApp warning", () => {
    // The invoices page, the job Messages tab and Settings > Notifications each
    // had one. Whether WhatsApp is connected is shown on its own settings page.
    for (const file of ["app/(app)/documents/invoices/page.tsx", "app/(app)/jobs/[id]/page.tsx", "app/(app)/settings/notifications/page.tsx", "components/jobs/JobDetailTabs.tsx"]) {
      const src = readFileSync(file, "utf8");
      expect(src).not.toContain("WhatsAppReadiness");
      expect(src).not.toContain("whatsappReady");
      expect(src).not.toContain("will not reach the client");
    }
  });

  it("counts only the last seven days, not every failure ever", () => {
    const data = readFileSync("app/(app)/dashboard/sections/needs-action-data.ts", "utf8");
    expect(data).toContain("createdAt: { gte: new Date(now.getTime() - MESSAGE_WINDOW_DAYS * DAY_MS) }");
  });
});

describe("needs action: the messaging warning can be closed", () => {
  it("stays closed until something fails after it was closed", async () => {
    const { alertStaysClosed } = await import("@/app/(app)/dashboard/sections/messaging-alert");
    expect(alertStaysClosed(1000, 1000)).toBe(true);
    expect(alertStaysClosed(1000, 999)).toBe(true);
    expect(alertStaysClosed(1000, 1001)).toBe(false);
    expect(alertStaysClosed(null, 1000)).toBe(false);
    expect(alertStaysClosed(Number.NaN, 1000)).toBe(false);
  });

  it("is read on the server, so a closed warning never flashes on load", () => {
    const admin = readFileSync("app/(app)/dashboard/sections/AdminDashboard.tsx", "utf8");
    expect(admin).toContain("(await cookies()).get(ALERT_DISMISS_COOKIE)");
    const data = readFileSync("app/(app)/dashboard/sections/needs-action-data.ts", "utf8");
    expect(data).toContain("alertStaysClosed(params.alertDismissedAt, latestFailureAt)");
  });
});
