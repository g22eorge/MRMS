import { Role } from "@prisma/client";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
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
    redirect("/login");
  }
  return session;
}

export async function requireRole(allowed: Role[]) {
  const session = await requireSession();
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true, isActive: true },
  });

  const role = user ? normalizeRole(user.role) : null;

  if (!user?.isActive || !role || !allowed.includes(role)) {
    redirect("/dashboard");
  }

  return { session, role };
}

export async function getCurrentUserRole() {
  const session = await requireSession();
  let user:
    | {
        id: string;
        role: Role;
        isActive: boolean;
        accessMode: "FULL" | "READ_ONLY";
        name: string;
        email: string;
        phone: string | null;
        orgId: string | null;
        permissions: string[];
        mustChangePassword: boolean;
      }
    | null = null;

  try {
    const row = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        role: true,
        isActive: true,
        accessMode: true,
        name: true,
        email: true,
        phone: true,
        orgId: true,
        mustChangePassword: true,
        permissionGrants: { select: { permission: true } },
      },
    });

    user = row
      ? {
          id: row.id,
          role: normalizeRole(row.role),
          isActive: row.isActive,
          accessMode: (row.accessMode as unknown as "FULL" | "READ_ONLY") ?? "FULL",
          name: row.name,
          email: row.email,
          phone: row.phone ?? null,
          orgId: row.orgId ?? null,
          mustChangePassword: row.mustChangePassword === true,
          permissions: row.permissionGrants
            .map((p) => p.permission)
            .filter((permission): permission is string => typeof permission === "string" && permission.length > 0),
        }
      : null;
  } catch {
    // Fallback for partially migrated DBs (older deployments).
    //
    // The raw queries below were written for SQLite and left unquoted, so on
    // Postgres "orgId" folded to "orgid", failed, and was swallowed: this path
    // returned a user with no organisation and every page sent them to
    // /onboarding. It was unreachable until a column was added to the select
    // above while a server still held the previous client — which is exactly
    // the moment the fallback exists for.
    const baseUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, role: true, isActive: true, name: true, email: true },
    });

    let phone: string | null = null;
    let orgId: string | null = null;
    let permissions: string[] = [];
    let accessMode: "FULL" | "READ_ONLY" = "FULL";

    if (baseUser) {
      try {
        const rows = await prisma.$queryRaw<Array<{ phone: string | null; orgId: string | null; accessMode: string | null }>>`
          SELECT "phone", "orgId", "accessMode" FROM "User" WHERE "id" = ${session.user.id} LIMIT 1
        `;
        phone = rows[0]?.phone ?? null;
        orgId = rows[0]?.orgId ?? null;
        accessMode = rows[0]?.accessMode === "READ_ONLY" ? "READ_ONLY" : "FULL";
      } catch {
        phone = null;
        orgId = null;
        accessMode = "FULL";
      }

      try {
        const permissionRows = await prisma.$queryRaw<Array<{ permission: string }>>`
          SELECT "permission" FROM "UserPermission" WHERE "userId" = ${session.user.id}
        `;
        permissions = permissionRows
          .map((row) => row.permission)
          .filter((p): p is string => typeof p === "string" && p.length > 0);
      } catch {
        permissions = [];
      }
    }

    user = baseUser
      ? { ...baseUser, role: normalizeRole(baseUser.role), phone, orgId, permissions, accessMode, mustChangePassword: false }
      : null;
  }

  if (!user?.isActive) {
    redirect("/login");
  }

  await enforceDeploymentUser(user);

  // A password set by someone else is temporary: nothing opens until the user
  // has chosen their own. This is the door every page, server action and
  // requireOrgSession come through, so the rule is kept here; /change-password
  // reads the session with requireSession and does not come back this way.
  if (user.mustChangePassword) redirect("/change-password");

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
      user: { ...user, orgId: impersonating.orgId, accessMode: "READ_ONLY" as const },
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

  try {
    const row = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        role: true,
        isActive: true,
        accessMode: true,
        name: true,
        email: true,
        phone: true,
        orgId: true,
        mustChangePassword: true,
        permissionGrants: { select: { permission: true } },
      },
    });

    // API routes do not redirect: a user who is inactive, or still holds a
    // password someone else set, is treated as signed out.
    if (!row?.isActive || row.mustChangePassword) {
      return { session, user: null as null };
    }

    const user = {
      id: row.id,
      role: normalizeRole(row.role),
      isActive: row.isActive,
      accessMode: (row.accessMode as unknown as "FULL" | "READ_ONLY") ?? "FULL",
      name: row.name,
      email: row.email,
      phone: row.phone ?? null,
      orgId: row.orgId ?? null,
      permissions: row.permissionGrants
        .map((p) => p.permission)
        .filter((p): p is string => typeof p === "string" && p.length > 0),
    };

    if (!(await isAllowedOptionalDeploymentUser(user))) {
      return { session, user: null as null };
    }

    return {
      session,
      user,
    };
  } catch {
    const baseUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, role: true, isActive: true, name: true, email: true },
    });

    if (!baseUser?.isActive) {
      return { session, user: null as null };
    }

    const user = {
      ...baseUser,
      role: normalizeRole(baseUser.role),
      phone: null,
      orgId: null,
      accessMode: "FULL" as const,
      permissions: [],
    };

    if (!(await isAllowedOptionalDeploymentUser(user))) {
      return { session, user: null as null };
    }

    return {
      session,
      user,
    };
  }
}
