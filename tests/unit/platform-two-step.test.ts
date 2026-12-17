import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

// The console reaches every customer: it needs two-step sign-in by any way
// in, not only after Google (owner, 2026-12-17, design review AO).
describe("the platform console", () => {
  const src = readFileSync("lib/platform-admin.ts", "utf8");

  it("refuses an account without two-step sign-in", () => {
    expect(src).toContain("if (!(await hasTwoStep(user.id))) return null;");
  });

  it("sends the right account without two-step to turn it on", () => {
    expect(src).toContain('redirect("/settings/profile")');
  });

  it("resets only an active customer administrator", () => {
    const actions = readFileSync("app/(platform)/platform/actions.ts", "utf8");
    expect(actions).toContain('target.role !== "ADMIN" || !target.isActive');
  });
});
