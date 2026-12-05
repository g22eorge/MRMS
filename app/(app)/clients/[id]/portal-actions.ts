"use server";

import { shortId } from "@/lib/routing/short-ref";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { hashPortalPassword } from "@/lib/portal-auth";
import { flash } from "@/lib/flash";
import type { PortalRole } from "@prisma/client";

const ROLES: PortalRole[] = ["ORG_ADMIN", "IT_OFFICER", "MEMBER"];

function canManagePortal(role: string) {
  return ["ADMIN", "OPS"].includes(role);
}

/** Staff provisions a corporate-client portal login. */
export async function createPortalUserAction(formData: FormData): Promise<void> {
  const { user, orgId, org } = await requireOrgSession();
  if (!canManagePortal(user.role)) return;
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const clientId = String(formData.get("clientId") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const phone = String(formData.get("phone") ?? "").trim() || null;
  const position = String(formData.get("position") ?? "").trim() || null;
  const roleRaw = String(formData.get("role") ?? "IT_OFFICER").trim().toUpperCase();
  const role = (ROLES.includes(roleRaw as PortalRole) ? roleRaw : "IT_OFFICER") as PortalRole;
  const password = String(formData.get("password") ?? "");

  if (!clientId) return;
  if (!name || !email) {
    redirect(`/clients/${shortId(clientId)}?error=${encodeURIComponent("A portal login needs a name and an email address.")}`);
  }
  if (password.length < 8) {
    redirect(`/clients/${shortId(clientId)}?error=${encodeURIComponent("The portal password must be at least 8 characters.")}`);
  }

  // Client must belong to this org.
  const client = await prisma.client.findFirst({ where: { id: clientId, orgId }, select: { id: true } });
  if (!client) return;

  // Email must be unique within the org's portal.
  const existing = await prisma.portalUser.findFirst({ where: { orgId, email }, select: { id: true } });
  if (existing) {
    // Was a bare return, so the form just closed and the login never appeared —
    // with no hint that the address was already taken.
    redirect(`/clients/${shortId(clientId)}?error=${encodeURIComponent(`${email} already has a portal login in this workspace.`)}`);
  }

  const created = await prisma.portalUser.create({
    data: {
      orgId,
      clientId,
      name,
      email,
      phone,
      position,
      role,
      passwordHash: await hashPortalPassword(password),
      // You know the password you just typed for them; they replace it the
      // first time they sign in.
      mustChangePassword: true,
      createdById: user.id,
    },
    select: { id: true },
  });

  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "PortalUser",
    entityId: created.id,
    action: "PORTAL_USER_CREATED",
    summary: `Portal access created for ${email} (${role})`,
  });

  revalidatePath(`/clients/${clientId}`);
}

/** Grant a portal login access to an additional client account (multi-account). */
export async function linkPortalUserToClientAction(formData: FormData): Promise<void> {
  const { user, orgId, org } = await requireOrgSession();
  if (!canManagePortal(user.role)) return;
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const portalUserId = String(formData.get("portalUserId") ?? "").trim();
  const clientId = String(formData.get("clientId") ?? "").trim(); // account to grant
  const fromClientId = String(formData.get("fromClientId") ?? "").trim(); // page to revalidate
  if (!portalUserId || !clientId) return;

  // Portal user + target client must both belong to this org.
  const [pu, client] = await Promise.all([
    prisma.portalUser.findFirst({ where: { id: portalUserId, orgId }, select: { id: true, clientId: true } }),
    prisma.client.findFirst({ where: { id: clientId, orgId }, select: { id: true } }),
  ]);
  if (!pu || !client) return;
  if (pu.clientId === clientId) return; // already the primary account

  await prisma.portalUserClient.upsert({
    where: { portalUserId_clientId: { portalUserId, clientId } },
    create: { portalUserId, clientId, orgId },
    update: {},
  });

  await writeSystemAuditEvent({
    orgId, actorUserId: user.id,
    entityType: "PortalUser", entityId: portalUserId,
    action: "PORTAL_USER_ACCOUNT_LINKED",
    summary: `Granted portal login access to an additional client account`,
  }).catch(() => {});

  if (fromClientId) revalidatePath(`/clients/${fromClientId}`);
}

/** Remove an additional client account from a portal login. */
export async function unlinkPortalUserFromClientAction(formData: FormData): Promise<void> {
  const { user, orgId, org } = await requireOrgSession();
  if (!canManagePortal(user.role)) return;
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const portalUserId = String(formData.get("portalUserId") ?? "").trim();
  const clientId = String(formData.get("clientId") ?? "").trim();
  const fromClientId = String(formData.get("fromClientId") ?? "").trim();
  if (!portalUserId || !clientId) return;

  // Scope the delete to this org's portal user.
  const pu = await prisma.portalUser.findFirst({ where: { id: portalUserId, orgId }, select: { id: true } });
  if (!pu) return;
  await prisma.portalUserClient.deleteMany({ where: { portalUserId, clientId } });

  await writeSystemAuditEvent({
    orgId, actorUserId: user.id,
    entityType: "PortalUser", entityId: portalUserId,
    action: "PORTAL_USER_ACCOUNT_UNLINKED",
    summary: `Removed an additional client account from a portal login`,
  }).catch(() => {});

  if (fromClientId) revalidatePath(`/clients/${fromClientId}`);
}

/** Deactivate (revoke) a portal login. */
export async function togglePortalUserAction(formData: FormData): Promise<void> {
  const { user, orgId, org } = await requireOrgSession();
  if (!canManagePortal(user.role)) return;
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const id = String(formData.get("portalUserId") ?? "").trim();
  const clientId = String(formData.get("clientId") ?? "").trim();
  if (!id) return;

  const target = await prisma.portalUser.findFirst({ where: { id, orgId }, select: { id: true, isActive: true } });
  if (!target) return;

  await prisma.portalUser.update({ where: { id }, data: { isActive: !target.isActive } });
  // Revoking access should also end any live sessions.
  if (target.isActive) await prisma.portalSession.deleteMany({ where: { portalUserId: id } });

  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "PortalUser",
    entityId: id,
    action: target.isActive ? "PORTAL_USER_DEACTIVATED" : "PORTAL_USER_REACTIVATED",
    summary: `Portal access ${target.isActive ? "revoked" : "restored"}`,
  });

  if (clientId) revalidatePath(`/clients/${clientId}`);
}

/**
 * Staff sets a new starting password on an existing portal login.
 *
 * For the customer who has forgotten theirs. There is no emailed reset link —
 * outgoing email is optional in this product — so the only route was to delete
 * the login and create it again, which also threw away its linked accounts and
 * its history in the audit trail.
 *
 * Same rule as creation: whoever typed the password knows it, so the login is
 * flagged to choose its own at the next sign-in. Every session is ended, on
 * every device: a reset that leaves an old session signed in has not locked
 * anyone out, which is half the reason to reset.
 */
export async function resetPortalUserPasswordAction(formData: FormData): Promise<void> {
  const { user, orgId, org } = await requireOrgSession();
  if (!canManagePortal(user.role)) return;
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const id = String(formData.get("portalUserId") ?? "").trim();
  const clientId = String(formData.get("clientId") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!id || !clientId) return;

  if (password.length < 8) {
    redirect(`/clients/${shortId(clientId)}?error=${encodeURIComponent("The portal password must be at least 8 characters.")}`);
  }

  // Scoped to the org: a portal user id from another tenant matches nothing.
  const target = await prisma.portalUser.findFirst({ where: { id, orgId }, select: { id: true, email: true } });
  if (!target) return;

  await prisma.$transaction([
    prisma.portalUser.update({
      where: { id: target.id },
      data: { passwordHash: await hashPortalPassword(password), mustChangePassword: true },
    }),
    prisma.portalSession.deleteMany({ where: { portalUserId: target.id } }),
  ]);

  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "PortalUser",
    entityId: target.id,
    action: "PORTAL_USER_PASSWORD_RESET",
    summary: `Portal password reset for ${target.email}`,
  });

  revalidatePath(`/clients/${clientId}`);
  redirect(flash(`/clients/${shortId(clientId)}`, `Password reset for ${target.email}. They choose their own at next sign-in.`));
}

/**
 * Delete a portal login outright.
 *
 * Revoking (the toggle above) keeps the row so access can be restored, which is
 * right for "this person is on leave" but wrong for "this person never should
 * have had access" or a login created by mistake — there was no way to actually
 * remove one. Sessions and linked accounts go with it: PortalSession and
 * PortalUserClient both cascade from PortalUser.
 *
 * The client, its repairs and its documents are untouched; only the login is
 * removed. The audit event survives the deletion because SystemAuditEvent holds
 * ids as plain strings, so who deleted what stays on record.
 */
export async function deletePortalUserAction(formData: FormData): Promise<void> {
  const { user, orgId, org } = await requireOrgSession();
  if (!canManagePortal(user.role)) return;
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const id = String(formData.get("portalUserId") ?? "").trim();
  const clientId = String(formData.get("clientId") ?? "").trim();
  if (!id) return;

  const target = await prisma.portalUser.findFirst({
    where: { id, orgId },
    select: { id: true, name: true, email: true, _count: { select: { linkedClients: true } } },
  });
  if (!target) return;

  await prisma.$transaction(async (tx) => {
    // Explicit rather than relying on the cascade, so the intent is readable and
    // it still holds if the foreign keys are ever loosened.
    await tx.portalSession.deleteMany({ where: { portalUserId: id } });
    await tx.portalUserClient.deleteMany({ where: { portalUserId: id } });
    await tx.portalUser.delete({ where: { id } });
  });

  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "PortalUser",
    entityId: id,
    action: "PORTAL_USER_DELETED",
    summary: `Portal login deleted for ${target.email} (${target.name})${target._count.linkedClients ? ` and its ${target._count.linkedClients} linked account(s)` : ""}`,
  });

  revalidatePath(`/clients/${clientId}`);
}
