import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { Role } from "@prisma/client";

import { documentsNavForRole, canAccessDocumentsHub } from "@/lib/documents/routes";
import { canOpenPage, ownDocumentsOnly, ownSalesWorkOnly, PAGE_GUARDS } from "@/lib/nav/page-access";
import { orderedNavForRole } from "@/lib/nav/sidebar-model";
import { can } from "@/lib/permissions";

/**
 * A link a person is shown must open. Found on the running app: for ten of the
 * fifteen roles the menu listed pages whose own check sent the person back to
 * the dashboard, because the menu and each page kept separate role lists.
 */
const ROLES = Object.values(Role);
const menuFor = (role: Role) => [
  ...orderedNavForRole(role, []).map((item) => item.href),
  ...documentsNavForRole(role).map((item) => item.href),
];

describe("a menu link opens for the role it is shown to", () => {
  for (const role of ROLES) {
    it(`${role}: every listed page with a role check admits them`, () => {
      const refused = menuFor(role).filter((href) => href in PAGE_GUARDS && !canOpenPage(href, { role, permissions: [] }));
      expect(refused).toEqual([]);
    });
  }

  it("whoever is shown Documents has at least one document tab", () => {
    const stranded = ROLES.filter((role) => menuFor(role).includes("/documents") && !canAccessDocumentsHub(role));
    expect(stranded).toEqual([]);
  });

  for (const role of ROLES) {
    it(`${role}: every page whose own rule admits them is in their menu`, () => {
      const unlisted = Object.keys(PAGE_GUARDS).filter((href) => PAGE_GUARDS[href]({ role, permissions: [] }) && !menuFor(role).includes(href));
      expect(unlisted).toEqual([]);
    });
  }

  it("front desk has the invoice and quotation tabs its pages already allow", () => {
    const tabs = documentsNavForRole("FRONT_DESK").map((item) => item.href);
    expect(tabs).toContain("/documents/invoices");
    expect(tabs).toContain("/documents/quotations");
  });

  it("covers the pages that bounced", () => {
    expect(Object.keys(PAGE_GUARDS).sort()).toEqual([
      "/documents/delivery-notes",
      "/documents/quotations",
      "/documents/receipts",
      "/finance/expenses",
      "/intake",
      "/payables",
      "/payout-followups",
      "/pos",
      "/sales",
      "/sales/campaigns",
    ]);
  });
});

describe("opening a page does not widen what is on it", () => {
  it("still refuses a role the menu does not list", () => {
    const external = { role: "TECHNICIAN_EXTERNAL" as Role, permissions: [] };
    for (const href of Object.keys(PAGE_GUARDS)) expect(canOpenPage(href, external)).toBe(false);
    expect(canOpenPage("/sales/campaigns", { role: "FINANCE", permissions: [] })).toBe(false);
    // Bulk messages are for managers: plain sales staff neither see nor open campaigns.
    for (const role of ["SALES", "SALES_CORPORATE", "SALES_RETAIL", "FRONT_DESK"] as Role[]) {
      expect(canOpenPage("/sales/campaigns", { role, permissions: [] })).toBe(false);
      expect(menuFor(role)).not.toContain("/sales/campaigns");
    }
    for (const role of ["ADMIN", "OPS", "MANAGER", "SALES_MANAGER"] as Role[]) {
      expect(canOpenPage("/sales/campaigns", { role, permissions: [] })).toBe(true);
    }
    expect(canOpenPage("/pos", { role: "TECH_FIELD", permissions: [] })).toBe(false);
    expect(canOpenPage("/documents/receipts", { role: "TECHNICIAN_INTERNAL", permissions: [] })).toBe(false);
  });

  it("refuses a page it has no rule for", () => {
    expect(canOpenPage("/settings/users", { role: "ADMIN", permissions: [] })).toBe(false);
  });

  it("shows the plan and usage to admin, manager and finance only", () => {
    const allowed = ROLES.filter((role) => can.viewBilling({ role, permissions: [] }));
    expect(allowed.sort()).toEqual(["ADMIN", "FINANCE", "MANAGER"]);
    const page = readFileSync("app/(app)/settings/billing/page.tsx", "utf8");
    expect(page).toContain('if (!pageAdmits("/settings/billing", user)) redirect("/dashboard");');
    expect(readFileSync("app/(app)/settings/layout.tsx", "utf8")).toContain("can.viewBilling(permUser) ? items.billing : null");
  });

  it("limits sales staff and technicians to the quotations and receipts they made", () => {
    for (const role of ["SALES", "SALES_CORPORATE", "SALES_RETAIL", "TECH_MANAGER", "TECHNICIAN_INTERNAL"] as Role[]) {
      expect(ownDocumentsOnly({ role, permissions: [] })).toBe(true);
    }
    for (const role of ["ADMIN", "MANAGER", "OPS", "FINANCE", "FRONT_DESK", "SALES_MANAGER"] as Role[]) {
      expect(ownDocumentsOnly({ role, permissions: [] })).toBe(false);
    }
  });

  it("limits everyone without the whole-team view to their own leads", () => {
    expect(ownSalesWorkOnly({ role: "TECH_MANAGER", permissions: [] })).toBe(true);
    expect(ownSalesWorkOnly({ role: "SALES", permissions: [] })).toBe(true);
    expect(ownSalesWorkOnly({ role: "SALES_MANAGER", permissions: [] })).toBe(false);
  });
});

describe("an invoice belongs to whoever raised it", () => {
  it("records the author wherever a person raises an invoice", () => {
    expect(readFileSync("app/(app)/documents/invoices/page.tsx", "utf8")).toContain("createdById: user.id,");
    expect(readFileSync("lib/commercial/document-workflow.ts", "utf8")).toContain("createdById: quotation.createdById,");
    expect(readFileSync("lib/commercial/job-invoice.ts", "utf8")).toContain("createdById: actorUserId ?? null,");
    expect(readFileSync("lib/commercial/recurring-invoices.ts", "utf8")).toContain("createdById: rec.createdById,");
  });

  it("limits sales staff to their own on the list, the invoice page and its PDF", () => {
    expect(readFileSync("app/(app)/documents/invoices/page.tsx", "utf8")).toContain("ownDocumentsOnly(user) ? { createdById: user.id } : {}");
    expect(readFileSync("app/(app)/documents/invoices/[id]/page.tsx", "utf8")).toContain("...(ownDocumentsOnly(user) ? { createdById: user.id } : {})");
    const pdf = readFileSync("app/api/invoices/[id]/pdf/route.ts", "utf8");
    expect(pdf).toContain("if (ownDocumentsOnly(user)) {");
    expect(pdf).toContain("where: { id, orgId, createdById: user.id }");
  });
});

describe("the pages ask the shared rule", () => {
  const uses: Record<string, string[]> = {
    "/intake": ["app/(app)/intake/page.tsx", "app/(app)/intake/actions.ts"],
    "/sales": ["app/(app)/sales/page.tsx"],
    "/sales/campaigns": ["app/(app)/sales/campaigns/page.tsx"],
    "/pos": ["app/(app)/pos/page.tsx", "app/(app)/pos/[id]/page.tsx", "app/api/sales/[id]/receipt/route.ts"],
    "/documents/quotations": ["app/(app)/documents/quotations/page.tsx", "app/(app)/documents/quotations/[id]/page.tsx"],
    "/documents/receipts": ["app/(app)/documents/receipts/page.tsx", "app/(app)/documents/receipts/[id]/page.tsx", "app/api/payments/[id]/receipt/route.ts"],
    "/payables": ["app/(app)/payables/page.tsx"],
    "/payout-followups": ["app/(app)/payout-followups/page.tsx"],
    "/documents/delivery-notes": ["app/(app)/documents/delivery-notes/page.tsx", "app/(app)/documents/delivery-notes/[id]/page.tsx", "app/api/delivery-notes/[id]/route.ts"],
  };

  for (const [href, files] of Object.entries(uses)) {
    it(`${href}`, () => {
      for (const file of files) expect(readFileSync(file, "utf8")).toContain(`canOpenPage("${href}",`);
    });
  }

  it("the quotation pages apply the own-only limit", () => {
    for (const file of uses["/documents/quotations"]) expect(readFileSync(file, "utf8")).toContain("ownDocumentsOnly(user)");
    expect(readFileSync("app/(app)/sales/page.tsx", "utf8")).toContain("ownSalesWorkOnly(user)");
    for (const file of uses["/documents/receipts"]) expect(readFileSync(file, "utf8")).toContain("ownDocumentsOnly(user)");
  });
});
