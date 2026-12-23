/**
 * What an administrator limits for one person on top of their role (ADR-016):
 * the rules, and that the places which must ask them do.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Role } from "@prisma/client";

import { can, EXTRA_PERMISSIONS, PERSON_LIMITS } from "@/lib/permissions";
import { historyWithoutCosts } from "@/lib/jobs/history-costs";
import { costsFor } from "@/lib/inventory/cost-privacy";
import { canAccessAccountantFinance, canAccessFinanceHub, financeNavFor } from "@/lib/finance/routes";
import { canOpenPage } from "@/lib/nav/page-access";
import { canFollow } from "@/lib/nav/page-guards";

const person = (role: Role, ...permissions: string[]) => ({ role, permissions });
const files = (dir: string, name: RegExp): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? files(path, name) : name.test(entry) ? [path] : [];
  });

describe("the rules", () => {
  test("an administrator is never limited, and always sees salaries", () => {
    const admin = person("ADMIN", ...PERSON_LIMITS.filter((l) => l !== "can_view_salaries"));
    for (const rule of ["viewBusinessMoney", "viewTotals", "viewCosts", "viewSalaries", "viewAllExpenses", "recordExpenses", "exportData", "exportMoney", "manageBuying", "changePrices", "undoSales", "overrideDiscount", "processRefunds", "voidInvoices"] as const) {
      expect(`${rule}: ${can[rule](admin)}`).toBe(`${rule}: true`);
    }
  });

  test("hidden financials take totals, costs and reports, and leave prices on single records", () => {
    for (const role of ["MANAGER", "FINANCE", "OPS"] as const) {
      const user = person(role, "hide_financials");
      expect(can.viewFinancials(user)).toBe(true);
      for (const rule of ["viewBusinessMoney", "viewTotals", "viewCosts", "viewAllExpenses", "viewAccountsSummary", "runFinancialReports", "manageBuying", "exportMoney"] as const) {
        expect(`${role} ${rule}: ${can[rule](user)}`).toBe(`${role} ${rule}: false`);
      }
      expect(canOpenPage("/payables", user) || canOpenPage("/payout-followups", user)).toBe(false);
      for (const page of ["/inventory/suppliers", "/inventory/purchase-orders", "/inventory/supplier-bills", "/inventory/prices"] as const) {
        expect(`${role} ${page}: ${canFollow(page, user)}`).toBe(`${role} ${page}: false`);
      }
    }
  });

  test("a hidden-financials person given a finance right still sees none of it", () => {
    const user = person("SALES", "hide_financials", "can_view_accounts_summary", "can_run_financial_reports", "can_review_external_bills");
    expect(can.viewAccountsSummary(user) || can.runFinancialReports(user) || can.reviewExternalBills(user)).toBe(false);
  });

  test("own expenses only: any role on staff may enter, none sees the rest", () => {
    for (const role of ["FRONT_DESK", "SALES", "MANAGER", "FINANCE"] as const) {
      const user = person(role, "own_expenses_only");
      expect(can.recordExpenses(user)).toBe(true);
      expect(can.viewAllExpenses(user)).toBe(false);
      // Finance, reports and payables would show everyone's.
      expect(can.viewBusinessMoney(user) || can.viewAccountsSummary(user)).toBe(false);
      expect(financeNavFor(user).map((item) => item.key)).toEqual(["expenses"]);
      expect(canAccessFinanceHub(user) || canAccessAccountantFinance(user)).toBe(false);
    }
    expect(can.recordExpenses(person("FRONT_DESK"))).toBe(false);
    expect(can.recordExpenses(person("TECHNICIAN_EXTERNAL", "own_expenses_only"))).toBe(false);
  });

  test("salaries are hidden from every role but the administrator until given", () => {
    for (const role of ["MANAGER", "FINANCE", "OPS", "OPERATIONS_MANAGER"] as const) {
      expect(can.viewSalaries(person(role))).toBe(false);
    }
    expect(can.viewSalaries(person("FINANCE", "can_view_salaries"))).toBe(true);
  });

  test("the Salaries page needs Finance and salaries; only an administrator pays", () => {
    const opens = (user: Parameters<typeof can.viewSalaries>[0]) =>
      [canFollow("/finance/salaries", user), financeNavFor(user).some((item) => item.key === "salaries")];
    expect(opens(person("ADMIN"))).toEqual([true, true]);
    expect(opens(person("FINANCE", "can_view_salaries"))).toEqual([true, true]);
    for (const user of [person("FINANCE"), person("MANAGER"), person("FRONT_DESK", "can_view_salaries"), person("FINANCE", "can_view_salaries", "hide_financials"), person("FINANCE", "can_view_salaries", "own_expenses_only")]) {
      expect(opens(user)).toEqual([false, false]);
    }
    expect(can.managePay(person("ADMIN"))).toBe(true);
    expect(can.managePay(person("FINANCE", "can_view_salaries"))).toBe(false);
  });

  test("no discounts, no refunds and no downloads beat the role and an extra right", () => {
    const user = person("MANAGER", "no_discounts", "no_refunds", "no_exports", "can_override_discount", "can_apply_pos_discount", "can_void_invoices", "can_process_refunds");
    for (const rule of ["overrideDiscount", "applyPosDiscount", "changePrices", "voidInvoices", "processRefunds", "issueCreditNotes", "giveRefunds", "exportData"] as const) {
      expect(`${rule}: ${can[rule](user)}`).toBe(`${rule}: false`);
    }
    expect(can.issueCreditNotes(person("MANAGER")) && can.giveRefunds(person("FINANCE"))).toBe(true);
  });

  test("a limit is not offered as an extra right, so a group cannot carry one", () => {
    expect((EXTRA_PERMISSIONS as readonly string[]).filter((p) => (PERSON_LIMITS as readonly string[]).includes(p))).toEqual([]);
  });
});

describe("costs taken out before they are sent", () => {
  test("a job's history keeps the bill and loses the technician's", () => {
    const out = historyWithoutCosts([
      { action: "TECHNICIAN_PAYOUT_RECORDED", detail: '{"amount":50000}' },
      { action: "JOB_UPDATED", detail: '{"clientBill":90000,"externalTechBill":50000,"changes":{"externalTechFee":4,"status":"X"},"fields":["externalTechBill","clientBill"]}' },
      { action: "JOB_EDITED", detail: "Technician cost set to 50,000" },
    ]);
    expect(out.map((e) => e.action)).toEqual(["JOB_UPDATED", "JOB_EDITED"]);
    expect(JSON.parse(out[0].detail as string)).toEqual({ clientBill: 90000, changes: { status: "X" }, fields: ["clientBill"] });
    expect(out[1].detail).toBeNull();
  });

  test("items lose their cost", () => {
    const parts = [{ id: "a", unitCost: 10 }];
    expect(costsFor(person("MANAGER", "hide_financials"))(parts)).toEqual([{ id: "a", unitCost: null }] as never);
    expect(costsFor(person("MANAGER"))(parts)).toBe(parts);
  });
});

describe("the places that must ask", () => {
  test("every download route asks whether this person may download", () => {
    const routes = files("app/api", /^route\.ts$/).filter((path) => /\/export\//.test(path) && !/\/(workspace|audit)[^/]*\//.test(path));
    expect(routes.length).toBeGreaterThanOrEqual(5);
    const silent = routes.filter((path) => !/can\.export(Data|Money)\(/.test(readFileSync(path, "utf8")) && !/role !== "ADMIN"/.test(readFileSync(path, "utf8")));
    expect(silent).toEqual([]);
  });

  test("every page with a link to a download asks the same", () => {
    const pages = files("app/(app)", /\.tsx$/).filter((path) => /\/api\/(reports|lists|finance\/statements|payout-followups|procurement)\/export/.test(readFileSync(path, "utf8")));
    expect(pages.length).toBeGreaterThan(15);
    expect(pages.filter((path) => !/can\.export(Data|Money)\(/.test(readFileSync(path, "utf8")))).toEqual([]);
  });

  test("saving a role leaves the person's limits alone", () => {
    const source = readFileSync("app/(app)/settings/users/page.tsx", "utf8");
    expect(source).toContain("permission: { notIn: [...PERSON_LIMITS] }");
    expect(source.match(/userPermission\.deleteMany/g)).toHaveLength(2);
  });
});
