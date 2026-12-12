import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { Role } from "@prisma/client";

import { getOrgAccess } from "@/lib/billing-access";
import { previewTransition } from "@/lib/billing/subscription";
import { buildSidebarModel, PLATFORM_SECTION } from "@/lib/nav/sidebar-model";
import { planChangeWords, readOnlyFrom, statusChangeWords, trialExtensionWords } from "@/lib/platform/change-words";
import { paymentResult } from "@/lib/platform/payment-words";
import { PLATFORM_ROUTES, platformOrgTab } from "@/lib/platform/routes";

const read = (path: string) => readFileSync(path, "utf8");
const actions = read("app/(platform)/platform/actions.ts");
const orgPage = read("app/(platform)/platform/orgs/[id]/page.tsx");

describe("the platform console in the app's frame", () => {
  it("is never offered by the role-based menu, only added for a platform admin", () => {
    const offered = buildSidebarModel(Role.ADMIN, [], undefined).sections.flatMap((section) => section.items.map((item) => item.href));
    for (const item of PLATFORM_SECTION.items) expect(offered).not.toContain(item.href);
    expect(read("components/layout/AppSidebar.tsx")).toContain("isPlatformAdmin ? { ...own, sections: [...own.sections, PLATFORM_SECTION] } : own");
  });

  it("checks for a platform admin in the layout before anything is read", () => {
    const layout = read("app/(platform)/layout.tsx");
    expect(layout.indexOf("await requirePlatformAdmin()")).toBeGreaterThan(-1);
    expect(layout.indexOf("await requirePlatformAdmin()")).toBeLessThan(layout.indexOf("await consoleOrgSession()"));
  });

  it("has one place for modules: the old page is gone and its address still leads somewhere", () => {
    expect(existsSync("app/(app)/admin/orgs/page.tsx")).toBe(false);
    expect(read("next.config.ts")).toContain('source: "/admin/orgs", destination: "/platform"');
  });
});

describe("a business's page", () => {
  it("opens on the part the address names, and on Overview otherwise", () => {
    expect(PLATFORM_ROUTES.org("o1", "billing")).toBe("/platform/orgs/o1?tab=billing");
    expect(PLATFORM_ROUTES.org("o1", "overview")).toBe("/platform/orgs/o1");
    expect(platformOrgTab("modules")).toBe("modules");
    expect(platformOrgTab("nonsense")).toBe("overview");
    expect(platformOrgTab(undefined)).toBe("overview");
  });

  it("asks before deactivating, and every plan and status choice says what it does", () => {
    expect(orgPage).toContain("action={toggleOrgActive}");
    expect(orgPage.match(/<form action=\{(toggleOrgActive|setPlanAction|setBillingStatusAction|extendTrialAction)\}/g)).toBeNull();
  });

  it("saves modules as a platform admin, never to none, and records it", () => {
    const body = actions.slice(actions.indexOf("export async function setOrgModulesAction"), actions.indexOf("export async function setBillingStatusAction"));
    expect(body.indexOf("await requirePlatformAdmin()")).toBeLessThan(body.indexOf("prisma."));
    expect(body.indexOf("granted.length === 0")).toBeLessThan(body.indexOf("deleteMany"));
    expect(body).toContain("writeSystemAuditEvent");
    expect(body.indexOf("The modules changed since")).toBeLessThan(body.indexOf("deleteMany"));
  });
});

describe("what became of a payment, in words", () => {
  it("never shows a code", () => {
    for (const code of [
      "successful", "failed", "reversed", "missing-identifiers", "merchant-reference-unparseable",
      "merchant-reference-mismatch-possible-forgery", "organisation-not-found", "exception-during-verification",
      "amount-mismatch-paid-500-expected-99900", "currency-mismatch-KES-expected-UGX", "no-price-configured-for-GROWTH",
      "status-not-actioned-INVALID", "something-new",
    ]) {
      const { label } = paymentResult(code);
      expect(label).not.toContain("-");
      expect(label.length).toBeGreaterThan(3);
    }
    expect(paymentResult("successful")).toEqual({ label: "Paid", tone: "success" });
  });
});

describe("what a change by hand says it will do", () => {
  const DAY = 86_400_000;
  const dates = [null, new Date(Date.now() - 40 * DAY), new Date(Date.now() - 2 * DAY), new Date(Date.now() + 20 * DAY)];
  const plans = ["STARTER", "GROWTH"] as const;
  const statuses = ["TRIALING", "ACTIVE", "PAST_DUE", "CANCELLED"] as const;
  const states = plans.flatMap((plan) => statuses.flatMap((billingStatus) => dates.flatMap((trialEndsAt) => dates.map((planRenewsAt) => ({ plan, billingStatus, trialEndsAt, planRenewsAt, planCancelledAt: null })))));

  it("never names a date already gone, and says read-only now exactly when it is", () => {
    for (const state of states) {
      for (const status of statuses) {
        const said = statusChangeWords("Shop", state, status);
        const after = previewTransition(state, { type: "STATUS_SET", status });
        if ("refused" in after) {
          expect(said.refused).toBe(after.refused);
          continue;
        }
        expect(said.confirm?.includes("read-only straight away")).toBe(getOrgAccess(after).isSuspended);
        const from = readOnlyFrom(after);
        if (from instanceof Date) expect(from.getTime()).toBeGreaterThan(Date.now());
      }
    }
  });

  it("refuses a longer trial in a paid period, and otherwise gives the date it ends", () => {
    const paid = { plan: "GROWTH" as const, billingStatus: "ACTIVE" as const, trialEndsAt: null, planRenewsAt: new Date(Date.now() + 20 * DAY), planCancelledAt: null };
    expect(trialExtensionWords("Shop", paid, 7).refused).toContain("paid period");
    expect(trialExtensionWords("Shop", { ...paid, planRenewsAt: null }, 7).confirm).toMatch(/goes back to trial until .* It becomes read-only after/);
  });

  it("says when a plan set by hand takes no payment", () => {
    const trial = { plan: "STARTER" as const, billingStatus: "TRIALING" as const, trialEndsAt: null, planRenewsAt: null, planCancelledAt: null };
    expect(planChangeWords("Shop", trial, "GROWTH").confirm).toContain("Duukar Pro and is marked active, with no payment taken");
  });
});
