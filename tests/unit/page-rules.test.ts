import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { Role } from "@prisma/client";

import { FINANCE_NAV } from "@/lib/finance/routes";
import { guidesFor } from "@/lib/help/guides";
import { canFollow, PAGE_RULES } from "@/lib/nav/page-guards";

/**
 * One rule per page (lib/nav/page-guards PAGE_RULES): the page enforces it and
 * every link to the page asks it first. On 2026-12-08 about thirty links were
 * shown to people the page then sent back to the dashboard, because each
 * checklist, hub and help page kept its own copy of who could go where.
 */
const pageFile = (href: string) => `app/(app)${href}/page.tsx`;
const ROLES = Object.values(Role);

describe("page rules", () => {
  it("names only pages that exist", () => {
    for (const href of Object.keys(PAGE_RULES)) expect(existsSync(pageFile(href)), href).toBe(true);
  });

  it("is what each of those pages checks", () => {
    for (const href of Object.keys(PAGE_RULES)) {
      expect(readFileSync(pageFile(href), "utf8"), href).toContain(`pageAdmits("${href}"`);
    }
  });

  it("matches the finance tabs: no tab for a page that turns the role away", () => {
    for (const role of ROLES) {
      for (const item of FINANCE_NAV.filter((i) => i.roles.includes(role))) {
        expect(canFollow(item.href, { role, permissions: [] }), `${role} ${item.href}`).toBe(true);
      }
    }
  });

  it("keeps help guides off pages the reader cannot open", () => {
    for (const role of ROLES) {
      for (const guide of guidesFor({ role, permissions: [] })) {
        if (guide.link) expect(canFollow(guide.link.href, { role, permissions: [] }), `${role} ${guide.id}`).toBe(true);
      }
    }
  });

  it("ignores the query string and leaves unruled addresses to their page", () => {
    expect(canFollow("/finance/expenses?status=unpaid", { role: "FRONT_DESK", permissions: [] })).toBe(false);
    expect(canFollow("/jobs", { role: "FRONT_DESK", permissions: [] })).toBe(true);
  });

  it("opens Backups and Data repair only with the facts the server supplies", () => {
    const admin = { role: "ADMIN" as Role, permissions: [] };
    expect(canFollow("/settings/backups", admin)).toBe(false);
    expect(canFollow("/settings/backups", { ...admin, platformAdmin: true })).toBe(true);
    expect(canFollow("/settings/data-heal", admin)).toBe(false);
    expect(canFollow("/settings/data-heal", { ...admin, opsTools: true })).toBe(true);
  });
});
