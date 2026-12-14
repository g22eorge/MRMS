import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";

/**
 * Sign in with Google, against the real library and the scratch database, with
 * a stand-in for Google's token endpoint. Nothing here leaves the machine.
 */
const BASE = "http://localhost:3000";
process.env.E2E_DISABLE_RATE_LIMIT = "1";
process.env.GOOGLE_CLIENT_ID = "test-client";
process.env.GOOGLE_CLIENT_SECRET = "test-secret";
process.env.BETTER_AUTH_URL = BASE;
process.env.BETTER_AUTH_SECRET = "unit_test_secret_not_for_production_000";
process.env.PLATFORM_ADMIN_EMAIL = "google-platform@example.test";
mock.module("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000" }), cookies: async () => ({ get: () => undefined }) }));

const { auth } = await import("@/lib/auth");
const { prisma } = await import("@/lib/prisma");
const { POST } = await import("@/app/api/auth/[...all]/route");
const { hashPassword } = await import("better-auth/crypto");
const { NextRequest } = await import("next/server");
const { googleElsewhere, googleKeys, googleRefusal } = await import("@/lib/auth/google");

const PASSWORD = "correct-horse-1";
const tag = `g-${crypto.randomUUID().slice(0, 8)}`;
const ids: string[] = [];
let googleSays = { sub: "", email: "" };

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const realFetch = globalThis.fetch;

async function person(name: string, data: Record<string, unknown> = {}, sub?: string) {
  const id = `${tag}-${name}`;
  ids.push(id);
  await prisma.user.create({ data: { id, name, email: `${id}@example.test`, emailVerified: true, role: "OPS", ...data } });
  await prisma.account.create({ data: { userId: id, accountId: id, providerId: "credential", password: await hashPassword(PASSWORD) } });
  if (sub) await prisma.account.create({ data: { userId: id, accountId: sub, providerId: "google" } });
  return id;
}

/** A browser's cookies: what the server set last, minus what it cleared. */
class Jar {
  private held = new Map<string, string>();
  keep(response: Response) {
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const at = pair!.indexOf("=");
      const [name, value] = [pair!.slice(0, at), pair!.slice(at + 1)];
      if (!value || /max-age=0/i.test(line)) this.held.delete(name);
      else this.held.set(name, value);
    }
    return response;
  }
  header() { return [...this.held].map(([k, v]) => `${k}=${v}`).join("; "); }
  has(part: string) { return [...this.held.keys()].some((name) => name.includes(part)); }
}

const post = async (jar: Jar, path: string, body: unknown) =>
  jar.keep(await POST(new NextRequest(`${BASE}/api/auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE, cookie: jar.header() },
    body: JSON.stringify(body),
  })));

async function comeBack(jar: Jar, started: Response, as: { sub: string; email: string }) {
  const { url } = (await started.json()) as { url: string };
  googleSays = as;
  const state = new URL(url).searchParams.get("state");
  return jar.keep(await auth.handler(new Request(`${BASE}/api/auth/callback/google?code=ok&state=${state}`, { headers: { cookie: jar.header() } })));
}

async function viaGoogle(as: { sub: string; email: string }, callbackURL = "/jobs") {
  const jar = new Jar();
  const started = await post(jar, "/sign-in/social", { provider: "google", callbackURL, errorCallbackURL: "/login" });
  const back = await comeBack(jar, started, as);
  return { jar, to: back.headers.get("location") ?? "", status: back.status };
}

const sessions = (userId: string) => prisma.session.count({ where: { userId } });

beforeAll(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      const idToken = `${b64({ alg: "RS256" })}.${b64({ ...googleSays, name: "From Google", email_verified: true })}.x`;
      return Response.json({ access_token: "secret-access", refresh_token: "secret-refresh", id_token: idToken, token_type: "Bearer", expires_in: 3600 });
    }
    if (url.includes("google")) throw new Error(`unexpected call to ${url}`);
    return realFetch(input, init);
  }) as typeof fetch;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
});

describe("signing in with Google", () => {
  it("opens the connected account, on the page asked for", async () => {
    const id = await person("plain", {}, `${tag}-sub-plain`);
    const { to, jar } = await viaGoogle({ sub: `${tag}-sub-plain`, email: "other@gmail.test" });
    expect(to).toBe("/jobs");
    expect(jar.has("session_token")).toBe(true);
    expect(await sessions(id)).toBe(1);
  });

  it("turns away a Google account nobody connected, and makes no user", async () => {
    const { to, jar } = await viaGoogle({ sub: `${tag}-nobody`, email: `${tag}-nobody@example.test` });
    expect(to).toBe("/login?error=signup_disabled");
    expect(jar.has("session_token")).toBe(false);
    expect(await prisma.user.count({ where: { email: `${tag}-nobody@example.test` } })).toBe(0);
  });

  it("does not join accounts because the email address matches", async () => {
    const id = await person("match");
    const { to } = await viaGoogle({ sub: `${tag}-sub-match`, email: `${id}@example.test` });
    expect(to).toContain("/login?error=");
    expect(await sessions(id)).toBe(0);
    expect(await prisma.account.count({ where: { userId: id, providerId: "google" } })).toBe(0);
  });

  it("asks a two-step account for its code before there is a session", async () => {
    const id = await person("twostep", { twoFactorEnabled: true }, `${tag}-sub-two`);
    await prisma.twoFactor.create({ data: { userId: id, secret: "x", backupCodes: "x" } });
    const { to, jar, status } = await viaGoogle({ sub: `${tag}-sub-two`, email: "two@gmail.test" }, "/jobs?tab=open");
    expect(status).toBe(302);
    expect(to).toBe(`/login/verify?callbackURL=${encodeURIComponent("/jobs?tab=open")}`);
    expect(jar.has("session_token")).toBe(false);
    expect(jar.has("session_data")).toBe(false);
    expect(jar.has("two_factor")).toBe(true);
    expect(await sessions(id)).toBe(0);
  });

  it("keeps out a deactivated account", async () => {
    const id = await person("gone", { isActive: false }, `${tag}-sub-gone`);
    const { to } = await viaGoogle({ sub: `${tag}-sub-gone`, email: "gone@gmail.test" });
    expect(to).toStartWith("/login?error=account_disabled");
    expect(await sessions(id)).toBe(0);
  });

  it("keeps out a platform account without two-step sign-in", async () => {
    const id = await person("platform", { email: "google-platform@example.test", role: "ADMIN" }, `${tag}-sub-platform`);
    const { to } = await viaGoogle({ sub: `${tag}-sub-platform`, email: "p@gmail.test" });
    expect(to).toStartWith("/login?error=two_step_needed");
    expect(await sessions(id)).toBe(0);
  });

  it("asks a platform account with two-step sign-in for its code", async () => {
    await prisma.user.deleteMany({ where: { email: "google-platform@example.test" } });
    const id = await person("platform3", { email: "google-platform@example.test", role: "ADMIN", twoFactorEnabled: true }, `${tag}-sub-p3`);
    await prisma.twoFactor.create({ data: { userId: id, secret: "x", backupCodes: "x" } });
    const { to, jar } = await viaGoogle({ sub: `${tag}-sub-p3`, email: "p3@gmail.test" });
    expect(to).toStartWith("/login/verify?");
    expect(jar.has("session_token")).toBe(false);
    expect(await sessions(id)).toBe(0);
  });

  it("refuses a token handed straight to the API", async () => {
    await person("direct", {}, `${tag}-sub-direct`);
    const jar = new Jar();
    const token = `${b64({ alg: "RS256" })}.${b64({ sub: `${tag}-sub-direct`, email: "d@gmail.test" })}.x`;
    const response = await post(jar, "/sign-in/social", { provider: "google", idToken: { token } });
    expect(response.ok).toBe(false);
    expect(jar.has("session_token")).toBe(false);
  });

  it("lands a broken return on the sign-in page", async () => {
    const back = await auth.handler(new Request(`${BASE}/api/auth/callback/google?code=ok&state=made-up`));
    expect(back.headers.get("location")).toMatch(/^\/login\?error=/);
  });
});

describe("connecting Google", () => {
  async function signedIn(name: string, data = {}) {
    const id = await person(name, data);
    const jar = new Jar();
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect((await post(jar, "/sign-in/email", { email, password: PASSWORD })).status).toBe(200);
    return { id, jar };
  }
  const ask = { provider: "google", callbackURL: "/settings/profile", errorCallbackURL: "/settings/profile" };

  it("needs the password, not only an open browser", async () => {
    const { jar } = await signedIn("nopass");
    expect((await post(jar, "/link-social", ask)).status).toBe(403);
    expect((await post(jar, "/link-social", { ...ask, password: "wrong" })).status).toBe(403);
    expect((await post(new Jar(), "/link-social", { ...ask, password: PASSWORD })).status).toBe(401);
  });

  it("connects a different address, keeps none of Google's keys, then signs in", async () => {
    const { id, jar } = await signedIn("connect");
    const as = { sub: `${tag}-sub-connect`, email: "someone@gmail.test" };
    const back = await comeBack(jar, await post(jar, "/link-social", { ...ask, password: PASSWORD }), as);
    expect(back.headers.get("location")).toBe("/settings/profile");
    const row = await prisma.account.findFirstOrThrow({ where: { userId: id, providerId: "google" } });
    expect([row.accessToken, row.refreshToken, row.idToken]).toEqual([null, null, null]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).email).toBe(`${id}@example.test`);

    expect((await viaGoogle(as)).to).toBe("/jobs");
    const after = await prisma.account.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.accessToken).toBeNull();
  });

  it("still keeps none of them when the same account is connected twice", async () => {
    const { id, jar } = await signedIn("twice");
    const as = { sub: `${tag}-sub-twice`, email: "twice@gmail.test" };
    for (let i = 0; i < 2; i++) await comeBack(jar, await post(jar, "/link-social", { ...ask, password: PASSWORD }), as);
    const rows = await prisma.account.findMany({ where: { userId: id, providerId: "google" } });
    expect(rows).toHaveLength(1);
    expect([rows[0]!.accessToken, rows[0]!.refreshToken, rows[0]!.idToken, rows[0]!.scope, rows[0]!.accessTokenExpiresAt]).toEqual([null, null, null, null, null]);
  });

  it("waits until a temporary password has been replaced", async () => {
    const { jar } = await signedIn("temporary", { mustChangePassword: true });
    const refused = await post(jar, "/link-social", { ...ask, password: PASSWORD });
    expect(refused.status).toBe(403);
    expect((await refused.json()).code).toBe("PASSWORD_CHANGE_REQUIRED");
  });

  it("closes the library's own ways round these rules", async () => {
    const { id, jar } = await signedIn("closed");
    const own = await prisma.account.findFirstOrThrow({ where: { userId: id } });
    expect((await post(jar, "/unlink-account", { accountId: own.id })).status).toBe(404);
    expect((await post(jar, "/change-password", { currentPassword: PASSWORD, newPassword: "another-horse-2" })).status).toBe(404);
    expect((await post(jar, "/verify-password", { password: PASSWORD })).status).toBe(404);
  });

  it("is undone by a password reset", async () => {
    const id = await person("reset", {}, `${tag}-sub-reset`);
    await auth.options.emailAndPassword!.onPasswordReset!({ user: { id } } as never);
    expect((await viaGoogle({ sub: `${tag}-sub-reset`, email: "r@gmail.test" })).to).toContain("/login?error=");
  });

  it("refuses a Google account someone else connected", async () => {
    await person("owner", {}, `${tag}-sub-owned`);
    const { id, jar } = await signedIn("second");
    const back = await comeBack(jar, await post(jar, "/link-social", { ...ask, password: PASSWORD }), { sub: `${tag}-sub-owned`, email: "o@gmail.test" });
    expect(back.headers.get("location")).toBe("/settings/profile?error=account_already_linked_to_different_user");
    expect(await prisma.account.count({ where: { userId: id, providerId: "google" } })).toBe(0);
  });

  it("refuses a platform account without two-step sign-in", async () => {
    await prisma.user.deleteMany({ where: { email: "google-platform@example.test" } });
    const { id, jar } = await signedIn("platform2", { email: "google-platform@example.test", role: "ADMIN" });
    const back = await comeBack(jar, await post(jar, "/link-social", { ...ask, password: PASSWORD }), { sub: `${tag}-sub-p2`, email: "p2@gmail.test" });
    expect(back.headers.get("location")).toStartWith("/settings/profile?error=two_step_needed");
    expect(await prisma.account.count({ where: { userId: id, providerId: "google" } })).toBe(0);
  });
});

describe("the keys and the messages", () => {
  it("needs both keys", () => {
    expect(googleKeys({})).toBeNull();
    expect(googleKeys({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: " " })).toBeNull();
    expect(googleKeys({ GOOGLE_CLIENT_ID: "a ", GOOGLE_CLIENT_SECRET: "b" })).toEqual({ clientId: "a", clientSecret: "b" });
  });

  it("sends other addresses of the app to the one Google returns to", () => {
    const env = { BETTER_AUTH_URL: "https://shop.example" };
    expect(googleElsewhere("shop.example", env)).toBeNull();
    expect(googleElsewhere("www.shop.example", env)).toBe("https://shop.example");
  });

  it("never repeats what the address says", () => {
    expect(googleRefusal(undefined)).toBeNull();
    expect(googleRefusal("<b>call 0800</b>")).toBe("Google sign-in didn't work. Try again.");
  });
});

describe("every way of setting a password", () => {
  it("disconnects Google", async () => {
    for (const file of ["app/(app)/settings/profile/actions.ts", "app/(app)/settings/users/page.tsx", "app/(platform)/platform/actions.ts"]) {
      const source = await Bun.file(file).text();
      const sets = source.split("data: { password:").length - 1;
      expect({ file, sets, disconnects: source.split("await disconnectGoogle(tx,").length - 1 + source.split("return disconnectGoogle(tx,").length - 1 }).toEqual({ file, sets, disconnects: sets });
    }
    expect(await Bun.file("app/(auth)/change-password/actions.ts").text()).toContain('account.deleteMany({ where: { userId, providerId: "google" } })');
  });
});
