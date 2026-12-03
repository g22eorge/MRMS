import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { assertOrgCanMutate } from "@/lib/org-write";

const open = { isSuspended: false, reason: null } as const;
const suspended = { isSuspended: true, reason: "PAST_DUE" } as const;

describe("a read-only account writes nothing", () => {
  it("refuses payments as well as everything else, whatever the role", () => {
    for (const kind of ["GENERAL", "PAYMENT"] as const) {
      expect(() =>
        assertOrgCanMutate({ access: open, userRole: "ADMIN", userAccessMode: "READ_ONLY", kind }),
      ).toThrow("read-only");
    }
  });

  it("still lets an administrator with full access record a payment in a suspended workspace", () => {
    expect(() =>
      assertOrgCanMutate({ access: suspended, userRole: "ADMIN", userAccessMode: "FULL", kind: "PAYMENT" }),
    ).not.toThrow();
    expect(() =>
      assertOrgCanMutate({ access: suspended, userRole: "ADMIN", userAccessMode: "FULL", kind: "GENERAL" }),
    ).toThrow();
    expect(() =>
      assertOrgCanMutate({ access: suspended, userRole: "OPS", userAccessMode: "FULL", kind: "PAYMENT" }),
    ).toThrow();
  });
});

describe("doors that read the signed-in user the shared way", () => {
  it("the report export does not keep a session read of its own", () => {
    const src = readFileSync("app/api/reports/export/route.ts", "utf8");
    expect(src).toContain("getCurrentUserRoleOptional()");
    expect(src).not.toContain("auth.api.getSession");
    expect(src).not.toContain('"UserPermission"');
  });

  it("creating a business comes through the same door as its page, and checks again under a lock", () => {
    const src = readFileSync("app/(onboarding)/onboarding/actions.ts", "utf8");
    expect(src).toContain("await getCurrentUserRole()");
    expect(src).not.toContain("requireSession");
    expect(src).toContain("FOR UPDATE");
  });

  it("the workspace language honours read-only access", () => {
    const src = readFileSync("app/(app)/settings/profile/actions.ts", "utf8");
    const action = src.slice(src.indexOf("export async function setOrgLocaleAction"));
    expect(action).toContain("assertOrgCanMutate({");
  });
});
