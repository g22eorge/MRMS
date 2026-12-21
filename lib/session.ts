import { Role } from "@prisma/client";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { ASKED_PAGE_HEADER, pageAfterSignIn } from "@/lib/auth/safe-path";
import { isTwoStepSetupPage, TWO_STEP_SETUP_PAGE, twoStepStatus } from "@/lib/auth/two-step-policy";
import { getDeploymentContext } from "@/lib/deployment-context";
import { isPlatformAdminEmail } from "@/lib/platform-admin";
import { EIS_ORG_ID } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { readImpersonation } from "@/lib/platform/impersonation";

function normalizeRole(role: Role): Role {
  // Keep legacy role values working with new UI language.
  return role === "INTAKE" ? "FRONT_DESK" : role;
}

async function enforceDeploymentUser(user: { email: string; orgId: string | null }) {
  const deployment = await getDeploymentContext();
  if (deployment.mode !== "CARE_SINGLE_TENANT") return;
  if (isPlatformAdminEmail(user.email)) return;
  // Redirect to the force-logout route (not /login) so the session is
  // invalidated server-side before /login renders. Otherwise the user bounces
  // between /login (valid session -> /dashboard) and requireOrgSession
  // (orgId mismatch -> /login) in an infinite loop.
  if (user.orgId !== EIS_ORG_ID) redirect("/api/auth/force-logout");
}

async function isAllowedOptionalDeploymentUser(user: { email: string; orgId: string | null }) {
  const deployment = await getDeploymentContext();
  if (deployment.mode !== "CARE_SINGLE_TENANT") return true;
  if (isPlatformAdminEmail(user.email)) return true;
  return user.orgId === EIS_ORG_ID;
}

export async function getSession() {
  return auth.api.getSession({
    headers: await headers(),
  });
}

export async function requireSession() {
  const session = await getSession();
  if (!session?.user) {
    // Signed out since: sign-in brings them back to the page they asked for.
    redirect(`/login?callbackURL=${encodeURIComponent(pageAfterSignIn((await headers()).get(ASKED_PAGE_HEADER)))}`);
  }
  return session;
}

/**
 * The signed-in user as every door reads them: role, organisation, the
 * temporary-password flag, and their permissions.
 *
 * Permissions are the user's own grants plus those of the groups they belong
 * to in their organisation. There is no fallback read: if this fails the
 * request fails, because a partial answer would have to guess at the flag and
 * the permissions, and guessing either way is wrong.
 */
export async function loadSessionUser(userId: string) {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      isActive: true,
      accessMode: true,
      name: true,
      email: true,
      phone: true,
      orgId: true,
      branchId: true,
      mustChangePassword: true,
      twoFactorEnabled: true,
      permissionGrants: { select: { permission: true } },
      groupMemberships: {
        select: { group: { select: { orgId: true, permissions: { select: { permission: true } } } } },
      },
    },
  });
  if (!row) return null;

  const fromGroups = row.groupMemberships
    .filter((membership) => membership.group.orgId === row.orgId)
    .flatMap((membership) => membership.group.permissions.map((p) => p.permission));
  const permissions = [
    ...new Set(
      [...row.permissionGrants.map((p) => p.permission), ...fromGroups].filter(
        (permission): permission is string => typeof permission === "string" && permission.length > 0,
      ),
    ),
  ];

  return {
    id: row.id,
    role: normalizeRole(row.role),
    isActive: row.isActive,
    accessMode: ((row.accessMode as unknown as "FULL" | "READ_ONLY") ?? "FULL") as "FULL" | "READ_ONLY",
    name: row.name,
    email: row.email,
    phone: row.phone ?? null,
    orgId: row.orgId ?? null,
    // The branch this person works at, if one is set (ADR-012).
    branchId: row.branchId ?? null,
    permissions,
    mustChangePassword: row.mustChangePassword === true,
    twoFactorEnabled: row.twoFactorEnabled === true,
  };
}

export async function getCurrentUserRole() {
  const session = await requireSession();
  const user = await loadSessionUser(session.user.id);

  if (!user?.isActive) {
    redirect("/login");
  }

  await enforceDeploymentUser(user);

  // A password set by someone else is temporary: nothing opens until the user
  // has chosen their own. This is the door every page, server action and
  // requireOrgSession come through, so the rule is kept here; /change-password
  // reads the session with requireSession and does not come back this way.
  if (user.mustChangePassword) redirect("/change-password");

  // Owners, managers and finance must use two-step sign-in once its date has
  // passed (lib/auth/two-step-policy.ts). Only the page where it is turned on
  // stays open until they do.
  if (twoStepStatus(user) === "required") {
    const asked = (await headers()).get(ASKED_PAGE_HEADER);
    if (!isTwoStepSetupPage(asked)) redirect(`${TWO_STEP_SETUP_PAGE}?two-step=required`);
  }

  // Impersonation is applied here rather than in requireOrgSession, because
  // requireOrgSession is not the only door: 28 pages read this user directly and
  // pass user.orgId to orgDb(), which redirects to /onboarding when it is null.
  // A platform admin has no orgId of their own, so overriding one layer up left
  // those pages bouncing to onboarding mid-impersonation. Everything — pages,
  // actions, requireOrgSession — comes through this function, so this is the
  // only place the substitution is complete.
  //
  // READ_ONLY is forced alongside the org: assertOrgCanMutate already refuses
  // every write for a read-only user at 65 call sites, so no mutation site needs
  // to know impersonation exists. readImpersonation re-verifies platform-admin
  // itself, so this is inert for everyone else.
  const impersonating = await readImpersonation(user.email);
  if (impersonating) {
    return {
      session,
      user: { ...user, orgId: impersonating.orgId, branchId: null, accessMode: "READ_ONLY" as const },
    };
  }

  return { session, user };
}

// For API routes and background tasks: never redirect, return null user instead.
export async function getCurrentUserRoleOptional() {
  const session = await getSession();
  if (!session?.user) {
    return { session: null, user: null as null };
  }

  // API routes do not redirect: a user who is inactive, or still holds a
  // password someone else set, is treated as signed out.
  const loaded = await loadSessionUser(session.user.id);
  if (!loaded?.isActive || loaded.mustChangePassword) {
    return { session, user: null as null };
  }

  const { mustChangePassword: _flag, ...user } = loaded;
  void _flag;

  if (!(await isAllowedOptionalDeploymentUser(user))) {
    return { session, user: null as null };
  }

  return { session, user };
}
