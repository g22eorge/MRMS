import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { Role } from "@prisma/client";

import { documentsNavForRole, canAccessDocumentsHub } from "@/lib/documents/routes";
import { canOpenPage, ownQuotationsOnly, ownSalesWorkOnly, PAGE_GUARDS } from "@/lib/nav/page-access";
import { orderedNavForRole } from "@/lib/nav/sidebar-model";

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

  it("covers the pages that bounced", () => {
    expect(Object.keys(PAGE_GUARDS).sort()).toEqual([
      "/documents/delivery-notes",
      "/documents/quotations",
      "/documents/receipts",
      "/intake",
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
    expect(canOpenPage("/pos", { role: "TECH_FIELD", permissions: [] })).toBe(false);
    expect(canOpenPage("/documents/receipts", { role: "TECHNICIAN_INTERNAL", permissions: [] })).toBe(false);
  });

  it("refuses a page it has no rule for", () => {
    expect(canOpenPage("/settings/users", { role: "ADMIN", permissions: [] })).toBe(false);
  });

  it("limits sales staff and technicians to the quotations they raised", () => {
    for (const role of ["SALES", "SALES_CORPORATE", "SALES_RETAIL", "TECH_MANAGER", "TECHNICIAN_INTERNAL"] as Role[]) {
      expect(ownQuotationsOnly({ role, permissions: [] })).toBe(true);
    }
    for (const role of ["ADMIN", "MANAGER", "OPS", "FINANCE", "FRONT_DESK", "SALES_MANAGER"] as Role[]) {
      expect(ownQuotationsOnly({ role, permissions: [] })).toBe(false);
    }
  });

  it("limits everyone without the whole-team view to their own leads", () => {
    expect(ownSalesWorkOnly({ role: "TECH_MANAGER", permissions: [] })).toBe(true);
    expect(ownSalesWorkOnly({ role: "SALES", permissions: [] })).toBe(true);
    expect(ownSalesWorkOnly({ role: "SALES_MANAGER", permissions: [] })).toBe(false);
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
    "/documents/delivery-notes": ["app/(app)/documents/delivery-notes/page.tsx", "app/(app)/documents/delivery-notes/[id]/page.tsx", "app/api/delivery-notes/[id]/route.ts"],
  };

  for (const [href, files] of Object.entries(uses)) {
    it(`${href}`, () => {
      for (const file of files) expect(readFileSync(file, "utf8")).toContain(`canOpenPage("${href}",`);
    });
  }

  it("the quotation pages apply the own-only limit", () => {
    for (const file of uses["/documents/quotations"]) expect(readFileSync(file, "utf8")).toContain("ownQuotationsOnly(user)");
    expect(readFileSync("app/(app)/sales/page.tsx", "utf8")).toContain("ownSalesWorkOnly(user)");
  });
});
