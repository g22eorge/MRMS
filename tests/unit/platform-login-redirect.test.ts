import { describe, expect, it, mock, afterEach } from "bun:test";

const mockQueryRaw = mock(async (): Promise<Array<{ permission: string }>> => []);

const mockFindUser = mock(async (): Promise<{ orgId: string | null } | null> => null);
let deploymentMode: "CARE_SINGLE_TENANT" | "COMMERCIAL_MULTI_TENANT" = "COMMERCIAL_MULTI_TENANT";

mock.module("@/lib/prisma", () => ({
  prisma: { $queryRaw: mockQueryRaw, user: { findFirst: mockFindUser } },
}));
mock.module("@/lib/deployment-context", () => ({
  getDeploymentContext: async () => ({ mode: deploymentMode }),
}));

const { resolveLoginRedirect, userHasPlatformConsoleAccess } = await import("../../lib/platform/login-redirect");

// The console's own rule: a platform address with the ADMIN role. A
// permission row alone no longer counts; the console turned such people away.
describe("userHasPlatformConsoleAccess()", () => {
  afterEach(() => {
    delete process.env.PLATFORM_ADMIN_EMAIL;
    mockFindUser.mockReset();
  });

  it("returns true for a configured platform address on an administrator", async () => {
    process.env.PLATFORM_ADMIN_EMAIL = "admin@example.com";
    mockFindUser.mockImplementation(async () => ({ orgId: null, role: "ADMIN" }) as never);
    expect(await userHasPlatformConsoleAccess("admin@example.com")).toBe(true);
  });

  it("returns false for the address on another role", async () => {
    process.env.PLATFORM_ADMIN_EMAIL = "admin@example.com";
    mockFindUser.mockImplementation(async () => ({ orgId: null, role: "MANAGER" }) as never);
    expect(await userHasPlatformConsoleAccess("admin@example.com")).toBe(false);
  });

  it("returns false for any other address, whatever its permissions", async () => {
    mockQueryRaw.mockImplementation(async () => [{ permission: "platform_admin" }]);
    expect(await userHasPlatformConsoleAccess("ops@example.com")).toBe(false);
  });
});

describe("resolveLoginRedirect()", () => {
  afterEach(() => {
    delete process.env.PLATFORM_ADMIN_EMAIL;
    mockQueryRaw.mockReset();
  });

  it("sends platform admins to /platform", async () => {
    process.env.PLATFORM_ADMIN_EMAIL = "admin@example.com";
    mockFindUser.mockImplementation(async () => ({ orgId: null, role: "ADMIN" }) as never);
    expect(await resolveLoginRedirect("admin@example.com", "/dashboard")).toBe("/platform");
  });

  it("opens the shop for care's own admin on the care deployment", async () => {
    process.env.PLATFORM_ADMIN_EMAIL = "admin@example.com";
    deploymentMode = "CARE_SINGLE_TENANT";
    mockFindUser.mockImplementation(async () => ({ orgId: "org_eis_01", role: "ADMIN" }) as never);
    try {
      expect(await resolveLoginRedirect("admin@example.com", "/dashboard")).toBe("/dashboard");
    } finally {
      deploymentMode = "COMMERCIAL_MULTI_TENANT";
      mockFindUser.mockReset();
    }
  });

  it("still sends an outside platform admin to the console on care", async () => {
    process.env.PLATFORM_ADMIN_EMAIL = "admin@example.com";
    deploymentMode = "CARE_SINGLE_TENANT";
    mockFindUser.mockImplementation(async () => ({ orgId: null, role: "ADMIN" }) as never);
    try {
      expect(await resolveLoginRedirect("admin@example.com", "/dashboard")).toBe("/platform");
    } finally {
      deploymentMode = "COMMERCIAL_MULTI_TENANT";
      mockFindUser.mockReset();
    }
  });

  it("keeps regular users on callback URL", async () => {
    mockQueryRaw.mockImplementation(async () => []);
    expect(await resolveLoginRedirect("user@example.com", "/jobs")).toBe("/jobs");
  });
});
