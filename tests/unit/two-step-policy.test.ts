import { describe, expect, test } from "bun:test";

import { isTwoStepSetupPage, twoStepRequiredFrom, twoStepStatus } from "@/lib/auth/two-step-policy";

const from = new Date("2027-01-15T00:00:00+03:00");
const before = new Date("2027-01-14T20:00:00Z");
const after = new Date("2027-01-15T06:00:00Z");

describe("two-step sign-in for owners, managers and finance (owner, 2026-12-21)", () => {
  test("is asked for, not forced, before its date", () => {
    expect(twoStepStatus({ role: "ADMIN", twoFactorEnabled: false }, before, from)).toBe("due");
    expect(twoStepStatus({ role: "FINANCE", twoFactorEnabled: false }, before, from)).toBe("due");
  });

  test("is required from its date", () => {
    expect(twoStepStatus({ role: "MANAGER", twoFactorEnabled: false }, after, from)).toBe("required");
  });

  test("asks nothing of an account that has it, or of other roles", () => {
    expect(twoStepStatus({ role: "ADMIN", twoFactorEnabled: true }, after, from)).toBe("ok");
    expect(twoStepStatus({ role: "FRONT_DESK", twoFactorEnabled: false }, after, from)).toBe("ok");
    expect(twoStepStatus({ role: "TECHNICIAN_INTERNAL", twoFactorEnabled: false }, after, from)).toBe("ok");
  });

  test("asks nothing when switched off", () => {
    expect(twoStepRequiredFrom({ TWO_STEP_REQUIRED_FROM: "off" } as NodeJS.ProcessEnv)).toBeNull();
    expect(twoStepStatus({ role: "ADMIN", twoFactorEnabled: false }, after, null)).toBe("ok");
  });

  test("defaults to 15 January 2027 in Kampala, and ignores a date it cannot read", () => {
    expect(twoStepRequiredFrom({} as NodeJS.ProcessEnv)?.toISOString()).toBe("2027-01-14T21:00:00.000Z");
    expect(twoStepRequiredFrom({ TWO_STEP_REQUIRED_FROM: "soon" } as NodeJS.ProcessEnv)?.toISOString()).toBe("2027-01-14T21:00:00.000Z");
    expect(twoStepRequiredFrom({ TWO_STEP_REQUIRED_FROM: "2027-02-01T00:00:00+03:00" } as NodeJS.ProcessEnv)?.toISOString()).toBe("2027-01-31T21:00:00.000Z");
  });

  test("leaves the setup page open, so the redirect never loops", () => {
    expect(isTwoStepSetupPage("/settings/profile")).toBe(true);
    expect(isTwoStepSetupPage("/settings/profile?two-step=required")).toBe(true);
    expect(isTwoStepSetupPage("/settings/profiles")).toBe(false);
    expect(isTwoStepSetupPage("/dashboard")).toBe(false);
    expect(isTwoStepSetupPage(null)).toBe(false);
  });
});
