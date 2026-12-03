import { beforeEach, describe, expect, it, mock } from "bun:test";
import { NextRequest } from "next/server";

/**
 * A password set by someone else opens nothing until the user has chosen
 * their own: pages and server actions are sent to /change-password, API
 * routes see no user. And a platform-admin address cannot be registered.
 */
let row: Record<string, unknown> | null = null;
const baseRow = {
  id: "u1",
  role: "ADMIN",
  isActive: true,
  accessMode: "FULL",
  name: "Test",
  email: "staff@example.test",
  phone: null,
  orgId: "org1",
  mustChangePassword: false,
  permissionGrants: [],
  groupMemberships: [],
};
const authHandler = mock(async () => new Response("{}", { status: 200 }));

mock.module("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
mock.module("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
mock.module("@/lib/auth", () => ({
  auth: { handler: authHandler, api: { getSession: async () => ({ user: { id: "u1" }, session: { id: "s1" } }) } },
}));
mock.module("@/lib/prisma", () => ({ prisma: { user: { findUnique: async () => row } } }));
mock.module("@/lib/deployment-context", () => ({ getDeploymentContext: async () => ({ mode: "COMMERCIAL_MULTI_TENANT" }) }));
mock.module("@/lib/platform/impersonation", () => ({ readImpersonation: async () => null }));
mock.module("@/lib/rate-limit", () => ({
  authRateLimitBypassed: () => true,
  checkRateLimit: async () => ({ allowed: true, retryAfterMs: 0 }),
  rateLimitHeaders: () => ({}),
  getClientIp: () => "127.0.0.1",
  accountSignInPaused: async () => ({ allowed: true, retryAfterMs: 0 }),
  recordFailedSignIn: async () => undefined,
}));
mock.module("better-auth/next-js", () => ({ toNextJsHandler: () => ({ GET: authHandler, POST: authHandler }) }));

process.env.PLATFORM_ADMIN_EMAIL = "owner@example.test, second@example.test";

const { getCurrentUserRole, getCurrentUserRoleOptional } = await import("@/lib/session");
const { POST } = await import("../../app/api/auth/[...all]/route");

describe("a user holding a password someone else set", () => {
  beforeEach(() => {
    row = { ...baseRow, mustChangePassword: true };
  });

  it("is sent to /change-password from pages and server actions", async () => {
    await expect(getCurrentUserRole()).rejects.toThrow("REDIRECT /change-password");
  });

  it("is no user at all to an API route", async () => {
    expect((await getCurrentUserRoleOptional()).user).toBeNull();
  });
});

describe("a user who has chosen their own password", () => {
  beforeEach(() => {
    row = { ...baseRow };
  });

  it("comes through both doors", async () => {
    expect((await getCurrentUserRole()).user.id).toBe("u1");
    expect((await getCurrentUserRoleOptional()).user?.id).toBe("u1");
  });
});

describe("sign-up with a platform-admin address", () => {
  const signUp = (email: string) =>
    POST(new NextRequest("http://localhost/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: "a-password", name: "Someone" }),
    }));

  beforeEach(() => authHandler.mockClear());

  it("is refused before it reaches the sign-up handler", async () => {
    const res = await signUp(" Second@Example.test ");
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("EMAIL_RESERVED");
    expect(authHandler).not.toHaveBeenCalled();
  });

  it("is not in the way of anyone else", async () => {
    const res = await signUp("newshop@example.test");
    expect(res.status).toBe(200);
    expect(authHandler).toHaveBeenCalledTimes(1);
  });
});
