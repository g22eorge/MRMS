import { describe, expect, it } from "bun:test";

import { businessSettingsHome } from "@/lib/nav/settings-home";

describe("businessSettingsHome: where the top-bar gear leads", () => {
  it("takes an administrator to the people of the business", () => {
    expect(businessSettingsHome({ role: "ADMIN" })).toBe("/settings/users");
  });

  it("takes operations to the client message templates", () => {
    expect(businessSettingsHome({ role: "OPS" })).toBe("/settings/notifications/templates");
  });

  it("takes finance and managers to billing", () => {
    expect(businessSettingsHome({ role: "FINANCE" })).toBe("/settings/billing");
    expect(businessSettingsHome({ role: "MANAGER" })).toBe("/settings/billing");
  });

  it("gives no gear to someone with only their own profile to set", () => {
    expect(businessSettingsHome({ role: "FRONT_DESK" })).toBeNull();
    expect(businessSettingsHome({ role: "TECHNICIAN_INTERNAL" })).toBeNull();
    expect(businessSettingsHome({ role: "TECHNICIAN_EXTERNAL" })).toBeNull();
    expect(businessSettingsHome({ role: "SALES" })).toBeNull();
  });
});
