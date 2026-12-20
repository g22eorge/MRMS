/**
 * lib/platform-admin.ts
 *
 * Single source of truth for the platform-admin identity check.
 *
 * TWO exports for the two calling conventions across this codebase:
 *
 *  requirePlatformAdmin()   — for Server Components, layouts, and server
 *                             actions. Redirects to /dashboard if the caller
 *                             is not the platform admin. Never returns null.
 *
 *  assertPlatformAdmin()    — for API route handlers that need to return a
 *                             proper 403 JSON response. Returns the user or
 *                             null so the caller can do the response itself.
 *
 * Both variants:
 *  • Compare emails case-insensitively (env vars may be typed inconsistently).
 *  • Require the user's role to be "ADMIN" — a matching email with a
 *    downgraded role must not gain platform access.
 *  • Fail closed: if PLATFORM_ADMIN_EMAIL is not configured, no one is admin.
 *  • Accepts a comma-separated list, so access can be delegated without
 *    sharing one mailbox. A single address still works unchanged.
 */

import { redirect } from "next/navigation";
import { getCurrentUserRole } from "@/lib/session";

type PlatformUser = Awaited<ReturnType<typeof getCurrentUserRole>>["user"];

/** Shared check — returns the user if they are the platform admin, null otherwise. */
/**
 * The addresses allowed to act as platform admin.
 *
 * PLATFORM_ADMIN_EMAIL accepts a comma-separated list. It was a single address,
 * which made one mailbox both the only way in and a single point of failure:
 * with that person unavailable nobody could extend a trial, correct a plan or
 * run a repair, and a compromise of that one account was a compromise of the
 * whole platform.
 *
 * Still fails closed — an unset or empty variable means nobody is admin, and a
 * list of blanks is an empty list rather than a wildcard.
 */
function platformAdminEmails(): string[] {
  return (process.env.PLATFORM_ADMIN_EMAIL ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

async function checkPlatformAdmin(): Promise<NonNullable<PlatformUser> | null> {
  const { user } = await getCurrentUserRole();
  const allowed = platformAdminEmails();

  if (allowed.length === 0) return null;
  if (!user?.email) return null;
  if (!allowed.includes(user.email.toLowerCase())) return null;
  if (user.role !== "ADMIN") return null;
  // A reset password is known to whoever set it; no console until it is changed.
  if (user.mustChangePassword) return null;
  // The console reaches every customer: a password alone is not enough, by
  // any way of signing in (owner, 2026-12-17, AO).
  if (!(await hasTwoStep(user.id))) return null;

  return user as NonNullable<PlatformUser>;
}

async function hasTwoStep(userId: string): Promise<boolean> {
  const { prisma } = await import("@/lib/prisma");
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { twoFactorEnabled: true } });
  return Boolean(row?.twoFactorEnabled);
}

/**
 * Use in Server Components, layouts, and server actions.
 * Redirects to /dashboard on failure — never returns null.
 */
export async function requirePlatformAdmin(): Promise<NonNullable<PlatformUser>> {
  const user = await checkPlatformAdmin();
  if (!user) {
    const { user: current } = await getCurrentUserRole();
    if (current?.mustChangePassword) redirect("/change-password");
    // The right account without two-step: where to turn it on.
    if (current?.email && current.role === "ADMIN" && checkIsPlatformAdmin(current.email)) redirect("/settings/profile");
    redirect("/dashboard");
  }
  return user;
}

/**
 * Use in API route handlers that return JSON.
 * Returns null (not undefined) when the check fails, so callers can:
 *
 *   const user = await assertPlatformAdmin();
 *   if (!user) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
 */
export async function assertPlatformAdmin(): Promise<NonNullable<PlatformUser> | null> {
  return checkPlatformAdmin();
}

/**
 * Synchronous boolean helper for places that have already fetched the user
 * (e.g. the app layout that needs to conditionally render an admin sidebar link).
 *
 *   const isPlatformAdmin = checkIsPlatformAdmin(user.email);
 *
 * Email-only check — used for deployment bypass and UI hints. Server routes that
 * mutate platform data must use requirePlatformAdmin()/assertPlatformAdmin().
 */
export function checkIsPlatformAdmin(email: string): boolean {
  const allowed = platformAdminEmails();
  return allowed.length > 0 && allowed.includes(email.toLowerCase());
}

/** Alias used by session/deployment guards when only the email is known. */
export function isPlatformAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return checkIsPlatformAdmin(email);
}

/**
 * Deployment-aware gate for cross-cutting maintenance screens (Data Heal).
 * Platform admins (allowlisted email + ADMIN role) pass everywhere. On
 * single-tenant (care) deployments an org ADMIN also passes — there is no
 * second tenant to leak into, so the owner can maintain their own database.
 * Commercial multi-tenant stays platform-only.
 */
export async function checkCanRunOpsTools(user: {
  email?: string | null;
  role?: string | null;
}): Promise<boolean> {
  if (user.role !== "ADMIN") return false;
  if (checkIsPlatformAdmin(user.email ?? "")) return true;
  const ctx = await import("./deployment-context").then((m) => m.getDeploymentContext()).catch(() => null);
  return ctx?.mode === "CARE_SINGLE_TENANT";
}

/**
 * Database backups hold every organisation's data, sign-in records and message
 * credentials, whichever deployment serves the page: care and the commercial
 * product share one database. So backups are for the platform admin alone,
 * never for an organisation's own ADMIN.
 */
export async function checkCanManageBackups(
  user: { id?: string | null; email?: string | null; role?: string | null; mustChangePassword?: boolean | null } | null | undefined,
): Promise<boolean> {
  return hasPlatformTwoStep(user);
}

/**
 * The full platform-admin test for a user already in hand: allow-listed
 * email, ADMIN, own password, and two-step on. Backups and the all-business
 * data heal reach every tenant, so they ask what the platform console asks
 * (owner, 2026-12-17). They used to check the email and role only, so the
 * password of that one account was enough to download every business's data
 * (owner, 2026-12-20).
 */
export async function hasPlatformTwoStep(
  user: { id?: string | null; email?: string | null; role?: string | null; mustChangePassword?: boolean | null } | null | undefined,
): Promise<boolean> {
  if (!user?.id || user.role !== "ADMIN" || !checkIsPlatformAdmin(user.email ?? "")) return false;
  if (user.mustChangePassword) return false;
  return hasTwoStep(user.id);
}
