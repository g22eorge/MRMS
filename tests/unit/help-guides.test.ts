import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { Role } from "@prisma/client";

import { GUIDES, INSTALL_GUIDES, guidesFor } from "@/lib/help/guides";
import { isKnownAddress } from "@/lib/nav/known-sections";
import { canOpenPage, PAGE_GUARDS } from "@/lib/nav/page-access";

/**
 * The how-to guides: installing the app on a phone or computer, daily work,
 * the person's own account, and setup for administrators.
 */
const sectionsFor = (role: Role) => [...new Set(guidesFor({ role, permissions: [] }).map((guide) => guide.section))];
const idsFor = (role: Role) => guidesFor({ role, permissions: [] }).map((guide) => guide.id);

describe("how-to guides", () => {
  it("explains installing on iPhone, Android and a computer", () => {
    expect(INSTALL_GUIDES.map((guide) => guide.id).sort()).toEqual(["install-android", "install-computer", "install-iphone"]);
    const steps = (id: string) => INSTALL_GUIDES.find((guide) => guide.id === id)!.steps.join(" ");
    // The browser matters: on an iPhone only Safari offers the option.
    expect(steps("install-iphone")).toContain("Safari");
    expect(steps("install-iphone")).toContain("Add to Home Screen");
    expect(steps("install-android")).toContain("Chrome");
  });

  it("every guide has a title, a summary and at least two steps", () => {
    const thin = GUIDES.filter((guide) => !guide.title || !guide.summary || guide.steps.length < 2).map((guide) => guide.id);
    expect(thin).toEqual([]);
    expect(new Set(GUIDES.map((guide) => guide.id)).size).toBe(GUIDES.length);
  });

  it("links only to addresses the app serves", () => {
    const broken = GUIDES.filter((guide) => guide.link && !isKnownAddress(guide.link.href)).map((guide) => guide.id);
    expect(broken).toEqual([]);
  });

  it("shows setup guides to administrators and managers only", () => {
    for (const role of Object.values(Role)) {
      expect(sectionsFor(role).includes("Admin setup")).toBe(role === "ADMIN" || role === "MANAGER");
    }
  });

  it("never sends a person to a page that would turn them away", () => {
    for (const role of Object.values(Role)) {
      const user = { role, permissions: [] };
      const bounced = guidesFor(user).filter((guide) => guide.link && guide.link.href in PAGE_GUARDS && !canOpenPage(guide.link.href, user));
      expect(bounced.map((guide) => guide.id)).toEqual([]);
    }
    // An internal technician works on jobs but does not sell or book in.
    expect(idsFor("TECHNICIAN_INTERNAL")).toContain("job-status");
    expect(idsFor("TECHNICIAN_INTERNAL")).not.toContain("pos-sale");
    expect(idsFor("TECHNICIAN_INTERNAL")).not.toContain("book-in-repair");
    expect(idsFor("FRONT_DESK")).toContain("book-in-repair");
    expect(idsFor("ADMIN")).toContain("billing");
    // Its steps use the journal, which only these roles open.
    for (const role of Object.values(Role)) {
      expect(idsFor(role).includes("balance-too-high")).toBe(["ADMIN", "MANAGER", "FINANCE"].includes(role));
    }
  });

  it("gives an external technician install and account guides, not office work", () => {
    expect(sectionsFor("TECHNICIAN_EXTERNAL")).toEqual(["Install the app", "Your account"]);
    expect(sectionsFor("FRONT_DESK")).toEqual(["Install the app", "Daily work", "Your account"]);
    expect(sectionsFor("ADMIN")).toEqual(["Install the app", "Daily work", "Your account", "Admin setup"]);
  });
});

describe("where the guides are reached", () => {
  it("the install guide opens without signing in, and the sign-in page links to it", () => {
    expect(readFileSync("proxy.ts", "utf8")).toContain('"/help/install",');
    const form = readFileSync("app/(auth)/login/login-form.tsx", "utf8");
    expect(form).toContain('href="/help/install"');
    // Hidden inside the installed app, which reports display-mode standalone.
    expect(form).toMatch(/installed:hidden">\s*<Link href="\/help\/install"/);
    expect(readFileSync("app/globals.css", "utf8")).toContain("@custom-variant installed (@media (display-mode: standalone));");
    const page = readFileSync("app/(public)/help/install/page.tsx", "utf8");
    expect(page).toContain("INSTALL_GUIDES");
    expect(page).not.toContain("requireOrgSession");
  });

  it("the full Help page is for signed-in staff and is on the More page and the command palette", () => {
    const page = readFileSync("app/(app)/help/page.tsx", "utf8");
    expect(page).toContain("requireOrgSession()");
    expect(page).toContain("guidesFor(");
    expect(readFileSync("app/(app)/more/page.tsx", "utf8")).toContain('{ href: "/help", section: "You"');
    expect(readFileSync("lib/command-palette/quick-actions.ts", "utf8")).toContain('href: "/help",');
  });
});
