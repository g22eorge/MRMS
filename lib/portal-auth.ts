import "server-only";

import { cookies } from "next/headers";
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { redirect } from "next/navigation";
import { hashPassword, verifyPassword, makeSignature } from "better-auth/crypto";

import { prisma } from "@/lib/prisma";

/**
 * Corporate Client Portal authentication — deliberately SEPARATE from the staff
 * BetterAuth surface. Portal users are customers; they get their own signed
 * session cookie, their own session table, and never touch the staff `User`,
 * `Session`, `Account`, or `can.*` permission machinery. Every lookup here is
 * scoped by the portal user's own org + client, so a portal login can only ever
 * reach its own corporate account's data.
 */

const COOKIE = "portal-session";
const ACTIVE_CLIENT_COOKIE = "portal-active-client";
const TTL_MS = 8 * 60 * 60 * 1000; // 8h

function secret() {
  const configured = process.env.BETTER_AUTH_SECRET;
  // Fail closed in production: a predictable fallback makes portal session
  // HMAC forgeable. Local dev keeps the fallback so the portal runs without
  // production secrets on a laptop.
  if (!configured && process.env.NODE_ENV === "production") {
    throw new Error("BETTER_AUTH_SECRET is required in production.");
  }
  return configured || "portal-dev-secret-change-me";
}

/**
 * What is stored for a session: the digest of its token, never the token. A
 * copy of the table (a backup, a database read) then holds nothing that can be
 * put in a cookie.
 */
export function portalTokenDigest(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Sessions past their expiry are of no use to anyone; called from a scheduled job. */
export async function purgeExpiredPortalSessions(now = new Date()) {
  const { count } = await prisma.portalSession.deleteMany({ where: { expiresAt: { lt: now } } });
  return count;
}

/** URL-safe HMAC so the cookie value never carries `/`, `+`, or `=`. */
async function sign(token: string) {
  const sig = await makeSignature(token, secret());
  return sig.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hashPortalPassword(password: string) {
  return hashPassword(password);
}

const CLIENT_ACCOUNT_SELECT = { id: true, fullName: true, organization: true, email: true, phone: true } as const;

const PORTAL_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  mustChangePassword: true,
  orgId: true,
  clientId: true,
  client: { select: CLIENT_ACCOUNT_SELECT },
  // Additional accounts this login may act for (e.g. a hospital and its clinic).
  linkedClients: { select: { client: { select: CLIENT_ACCOUNT_SELECT } } },
  org: { select: { id: true, name: true, slug: true, baseCurrency: true, isActive: true } },
} as const;

export type PortalClientAccount = { id: string; fullName: string; organization: string | null; email: string | null; phone: string };

export type PortalContext = {
  portalUser: { id: string; name: string; email: string; role: string; orgId: string; clientId: string; mustChangePassword: boolean };
  /** The account the login is currently acting for (from the account switcher). */
  client: PortalClientAccount;
  /** Every account this login can switch between (primary + linked), deduped. */
  accessibleClients: PortalClientAccount[];
  org: { id: string; name: string; slug: string; baseCurrency: string };
};

/** Verify credentials and, on success, establish a portal session. */
export async function loginPortalUser(email: string, password: string): Promise<{ ok: boolean; closed?: boolean }> {
  const candidates = await prisma.portalUser.findMany({
    where: { email: email.trim().toLowerCase(), isActive: true },
    select: { id: true, passwordHash: true, org: { select: { isActive: true } } },
  });
  let closed = false;
  for (const c of candidates) {
    if (!c.passwordHash) continue;
    const ok = await verifyPassword({ hash: c.passwordHash, password });
    if (!ok) continue;
    // A workspace that is switched off has a closed portal (finding 64).
    if (!c.org.isActive) {
      closed = true;
      continue;
    }
    await createPortalSession(c.id);
    return { ok: true };
  }
  return { ok: false, closed };
}

export async function createPortalSession(portalUserId: string) {
  const token = randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + TTL_MS);
  await prisma.portalSession.deleteMany({ where: { portalUserId, expiresAt: { lt: new Date() } } });
  await prisma.portalSession.create({ data: { token: portalTokenDigest(token), portalUserId, expiresAt } });
  await prisma.portalUser.update({ where: { id: portalUserId }, data: { lastLoginAt: new Date() } });

  const store = await cookies();
  store.set(COOKIE, `${token}.${await sign(token)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

/** Resolve the current portal session, or null. Validates the cookie signature + expiry. */
export async function getPortalSession(): Promise<PortalContext | null> {
  const state = await resolvePortalSession();
  return state && "ctx" in state ? state.ctx : null;
}

/**
 * The session, or `closed` when it belongs to a workspace that has been
 * switched off: its portal is closed and nothing in it opens (finding 64).
 */
async function resolvePortalSession(): Promise<{ ctx: PortalContext } | { closed: true } | null> {
  const store = await cookies();
  const raw = store.get(COOKIE)?.value;
  if (!raw) return null;

  const idx = raw.lastIndexOf(".");
  if (idx < 0) return null;
  const token = raw.slice(0, idx);
  const providedSig = raw.slice(idx + 1);
  if (!token) return null;
  // Constant-time signature check (avoid a timing side-channel on the session).
  const provided = Buffer.from(providedSig);
  const expected = Buffer.from(await sign(token));
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;

  const session = await prisma.portalSession.findUnique({
    where: { token: portalTokenDigest(token) },
    select: { expiresAt: true, portalUser: { select: PORTAL_USER_SELECT } },
  });
  if (!session || session.expiresAt < new Date()) return null;

  const pu = session.portalUser;
  if (!pu || !pu.isActive) return null;
  if (!pu.org.isActive) return { closed: true };

  // Accessible accounts = primary client + any linked clients, deduped by id.
  const accessibleClients: PortalClientAccount[] = [];
  const seen = new Set<string>();
  for (const c of [pu.client, ...pu.linkedClients.map((l) => l.client)]) {
    if (c && !seen.has(c.id)) { seen.add(c.id); accessibleClients.push(c); }
  }

  // Active account comes from the switcher cookie, constrained to the set;
  // otherwise the primary client.
  const requested = store.get(ACTIVE_CLIENT_COOKIE)?.value;
  const active = (requested && accessibleClients.find((c) => c.id === requested)) || pu.client;

  return {
    ctx: {
      portalUser: { id: pu.id, name: pu.name, email: pu.email, role: pu.role, orgId: pu.orgId, clientId: pu.clientId, mustChangePassword: pu.mustChangePassword },
      client: active,
      accessibleClients,
      org: { id: pu.org.id, name: pu.org.name, slug: pu.org.slug, baseCurrency: pu.org.baseCurrency },
    },
  };
}

/**
 * Switch which account the portal login is acting for. Validates the target is
 * one of the login's accessible accounts before persisting the choice.
 */
export async function setActivePortalClient(clientId: string): Promise<boolean> {
  const ctx = await getPortalSession();
  if (!ctx) return false;
  if (!ctx.accessibleClients.some((c) => c.id === clientId)) return false;
  const store = await cookies();
  store.set(ACTIVE_CLIENT_COOKIE, clientId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 8 * 60 * 60,
  });
  return true;
}

/**
 * The portal session for an API route: a download, a photo, a statement.
 *
 * Null for a login still carrying the password it was handed, exactly as the
 * pages refuse it: until the password is replaced the login sees nothing.
 * Routes use this, never getPortalSession, which does not apply that rule.
 */
export async function getPortalApiSession(): Promise<PortalContext | null> {
  const ctx = await getPortalSession();
  if (!ctx || ctx.portalUser.mustChangePassword) return null;
  return ctx;
}

/** Require a portal session or redirect to the portal login. */
export async function requirePortalSession(): Promise<PortalContext> {
  const state = await resolvePortalSession();
  if (state && "closed" in state) redirect("/portal/login?closed=1");
  const ctx = state?.ctx;
  if (!ctx) redirect("/portal/login");
  // A login still carrying the password an admin handed out sees nothing until
  // it is replaced. Every portal page comes through here, so this is the one
  // place the rule has to live — /portal/change-password calls
  // requirePortalSessionAllowingPasswordChange instead, or it would bounce
  // against itself.
  if (ctx.portalUser.mustChangePassword) redirect("/portal/change-password");
  return ctx;
}

/** For the change-password screen itself, which must load while the flag is set. */
export async function requirePortalSessionAllowingPasswordChange(): Promise<PortalContext> {
  const state = await resolvePortalSession();
  if (state && "closed" in state) redirect("/portal/login?closed=1");
  const ctx = state?.ctx;
  if (!ctx) redirect("/portal/login");
  return ctx;
}

export async function logoutPortal() {
  const store = await cookies();
  const raw = store.get(COOKIE)?.value;
  if (raw) {
    const idx = raw.lastIndexOf(".");
    const token = idx >= 0 ? raw.slice(0, idx) : raw;
    await prisma.portalSession.deleteMany({ where: { token: portalTokenDigest(token) } }).catch(() => {});
  }
  store.delete(COOKIE);
  store.delete(ACTIVE_CLIENT_COOKIE);
}

/**
 * Change a portal login's password after verifying the current one.
 *
 * Clears `mustChangePassword` and drops every other session for the login —
 * changing a password is how someone reacts to a suspected compromise, so it
 * has to end whoever else is holding a session. The caller's own session is
 * kept so they are not bounced back to the login screen mid-flow.
 */
export async function changePortalPassword(params: {
  portalUserId: string;
  currentPassword: string;
  newPassword: string;
}): Promise<boolean> {
  const pu = await prisma.portalUser.findUnique({
    where: { id: params.portalUserId },
    select: { id: true, passwordHash: true },
  });
  if (!pu?.passwordHash) return false;

  const ok = await verifyPassword({ hash: pu.passwordHash, password: params.currentPassword });
  if (!ok) return false;

  const store = await cookies();
  const raw = store.get(COOKIE)?.value;
  const idx = raw ? raw.lastIndexOf(".") : -1;
  const keepToken = raw && idx >= 0 ? raw.slice(0, idx) : null;

  await prisma.$transaction(async (tx) => {
    await tx.portalUser.update({
      where: { id: pu.id },
      data: { passwordHash: await hashPortalPassword(params.newPassword), mustChangePassword: false },
    });
    await tx.portalSession.deleteMany({
      where: { portalUserId: pu.id, ...(keepToken ? { token: { not: portalTokenDigest(keepToken) } } : {}) },
    });
  });
  return true;
}
