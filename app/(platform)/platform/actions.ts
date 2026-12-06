"use server";

import { revalidateTag } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { OrgPlan, OrgModule, type OrgBillingStatus } from "@prisma/client";
import { transitionSubscription, type SubscriptionTransition } from "@/lib/billing/subscription";
import { orgModulesTag } from "@/lib/module-access";
import { hashPassword } from "better-auth/crypto";
import { setOrgAtSenderId } from "@/lib/org-whatsapp-config";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { getCurrentUserRole } from "@/lib/session";
import { PLATFORM_ROUTES } from "@/lib/platform/routes";
import {
  setImpersonationCookie,
  clearImpersonationCookie,
  readImpersonation,
  IMPERSONATION_MAX_AGE_MS,
} from "@/lib/platform/impersonation";
import { revalidatePlatformHome, revalidatePlatformOrg, revalidatePlatformOrgAndHome } from "@/lib/platform/revalidate";
import { changeHomeCurrency } from "@/lib/currency/home-currency-change";

export type PlatformResetState = { error?: string; success?: string };

/**
 * Reset an organization's admin (or any user's) password from the platform
 * console — for when an org admin is locked out. Sets a new credential, signs
 * the target out everywhere, and makes them choose their own password at next
 * sign-in. Platform-admin gated.
 */
export async function resetOrgAdminPasswordAction(
  _state: PlatformResetState,
  formData: FormData,
): Promise<PlatformResetState> {
  const admin = await requirePlatformAdmin();

  const userId = String(formData.get("userId") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password.length < 8) return { error: "Password must be at least 8 characters" };
  if (password !== confirm) return { error: "Passwords do not match" };
  if (!userId) return { error: "No user specified" };

  const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, orgId: true, email: true } });
  if (!target) return { error: "User not found" };

  const hashed = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    const updated = await tx.account.updateMany({
      where: { userId, providerId: "credential" },
      data: { password: hashed },
    });
    if (updated.count === 0) {
      await tx.account.create({
        data: { accountId: userId, providerId: "credential", userId, password: hashed },
      });
    }
    // The platform admin now knows this password. The user must choose their
    // own before the app opens to them; requireOrgSession enforces it. Not for
    // a platform admin resetting their own.
    await tx.user.update({
      where: { id: userId },
      data: { mustChangePassword: userId !== admin.id, twoFactorEnabled: false },
    });
    // A locked-out administrator may have lost their phone as well as their
    // password. Two-step sign-in comes off with the reset; they can turn it
    // back on once they are in.
    await tx.twoFactor.deleteMany({ where: { userId } });
    // Force re-login everywhere after a platform reset.
    await tx.session.deleteMany({ where: { userId } });
  });

  await writeSystemAuditEvent({
    orgId: target.orgId,
    actorUserId: admin.id,
    entityType: "User",
    entityId: userId,
    action: "ORG_ADMIN_PASSWORD_RESET",
    summary: `Platform admin reset password for ${target.email} and signed out all sessions`,
  });

  if (target.orgId) revalidatePlatformOrg(target.orgId);
  return { success: `Password reset — ${target.email} signed out everywhere` };
}

/** Set the time zone a business keeps its day by. */
export async function setOrgTimezoneAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = String(formData.get("orgId") ?? "");
  const timezone = String(formData.get("timezone") ?? "").trim();
  const { isValidZone } = await import("@/lib/zoned-time");
  if (!orgId || !isValidZone(timezone)) return;
  const before = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, timezone: true } });
  if (!before || before.timezone === timezone) return;
  await prisma.organization.update({ where: { id: orgId }, data: { timezone } });
  await writeSystemAuditEvent({
    orgId,
    actorUserId: admin.id,
    entityType: "Organization",
    entityId: orgId,
    action: "ORG_TIMEZONE_CHANGED",
    summary: `${before.name}: time zone ${before.timezone} to ${timezone}`,
    before: { timezone: before.timezone },
    after: { timezone },
  });
  revalidatePlatformOrg(orgId);
}

/**
 * Change a business's home currency after it has records. Only the platform
 * owner can; the business's own administrators cannot. Nothing is converted,
 * and a business holding records the change would misread is refused
 * (lib/currency/home-currency-change).
 */
export async function changeOrgHomeCurrencyAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = String(formData.get("orgId") ?? "");
  if (!orgId) return;
  const result = await changeHomeCurrency(prisma, {
    orgId,
    actorUserId: admin.id,
    newCurrency: String(formData.get("newCurrency") ?? ""),
    confirmName: String(formData.get("confirmName") ?? ""),
  });
  if (result.status === "NOT_FOUND") redirect(PLATFORM_ROUTES.home);
  if (result.status !== "CHANGED") {
    redirect(`${PLATFORM_ROUTES.org(orgId)}?currencyError=${encodeURIComponent(result.message)}#home-currency`);
  }
  revalidatePlatformOrg(orgId);
  redirect(`${PLATFORM_ROUTES.org(orgId)}?currencyChanged=${encodeURIComponent(`${result.from},${result.to}`)}#home-currency`);
}

/** A change the subscription module refused is shown on the organisation's page, with its reason. */
function showRefusal(orgId: string, result: SubscriptionTransition) {
  if (result.status === "REFUSED") redirect(`/platform/orgs/${orgId}?error=${encodeURIComponent(result.reason)}`);
}

export async function setPlanAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = formData.get("orgId") as string;
  const plan = formData.get("plan") as OrgPlan;
  if (!orgId || !["STARTER", "STANDARD", "GROWTH", "PREMIUM", "ENTERPRISE"].includes(plan)) return;
  // The subscription module sets the status that goes with the plan and
  // records what the plan was and what it became.
  showRefusal(orgId, await transitionSubscription(orgId, { type: "PLAN_SET", plan }, { actorUserId: admin.id }));
  revalidatePlatformHome();
}

export async function toggleOrgActive(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = formData.get("orgId") as string;
  const isActive = formData.get("isActive") === "true";
  if (!orgId) return;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
  // Reactivating cancels a pending deletion request; deactivating leaves any
  // request as it is.
  await prisma.organization.update({
    where: { id: orgId },
    data: { isActive: !isActive, ...(isActive ? {} : { deletionRequestedAt: null }) },
  });
  // Cutting off a customer's access is the platform action with the most
  // immediate effect on them; it should never be the one nobody can date.
  await writeSystemAuditEvent({
    orgId,
    actorUserId: admin.id,
    entityType: "Organization",
    entityId: orgId,
    action: !isActive ? "ORG_REACTIVATED" : "ORG_DEACTIVATED",
    summary: `${!isActive ? "Reactivated" : "Deactivated"} ${org?.name ?? orgId}`,
    before: { isActive },
    after: { isActive: !isActive },
  });
  revalidatePlatformHome();
}

export async function extendTrialAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = formData.get("orgId") as string;
  const days = parseInt(formData.get("days") as string, 10);
  if (!orgId || isNaN(days) || days <= 0) return;

  // Free time given away is a commercial decision; the subscription module
  // records it with the number of days and the new end date. It refuses an
  // organisation in a paid period, which has no trial to extend.
  showRefusal(orgId, await transitionSubscription(orgId, { type: "TRIAL_EXTENDED", days }, { actorUserId: admin.id }));
  revalidatePlatformHome();
}

export async function setOrgSmsSenderAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = formData.get("orgId") as string;
  const raw = (formData.get("senderId") as string | null)?.trim() ?? "";
  if (!orgId) return;
  const senderId = raw === "" ? null : raw;
  if (senderId && (senderId.length > 11 || !/^[A-Za-z0-9]+$/.test(senderId))) {
    // Africa's Talking caps alphanumeric sender IDs at 11 characters, letters and
    // digits only. Silently ignoring a bad one looked like the save had worked.
    redirect(`/platform/orgs/${orgId}?error=${encodeURIComponent("A sender ID must be 11 characters or fewer, letters and digits only.")}`);
  }
  const beforeSender = await prisma.organization
    .findUnique({ where: { id: orgId }, select: { name: true } })
    .catch(() => null);
  await setOrgAtSenderId(orgId, senderId);
  // The sender ID is what a customer's clients see on every SMS; a silent change
  // to it is a support ticket nobody can trace.
  await writeSystemAuditEvent({
    orgId,
    actorUserId: admin.id,
    entityType: "Organization",
    entityId: orgId,
    action: "ORG_SMS_SENDER_CHANGED",
    summary: `SMS sender ID for ${beforeSender?.name ?? orgId} set to ${senderId ?? "(cleared)"}`,
    after: { senderId },
  });
  revalidatePlatformOrg(orgId);
}

export async function setOrgAiModelAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = formData.get("orgId") as string;
  const model = ((formData.get("aiModel") as string | null) ?? "").trim() || null;
  if (!orgId) return;
  const before = await prisma.organization
    .findUnique({ where: { id: orgId }, select: { name: true, aiModel: true } })
    .catch(() => null);
  await prisma.organization.update({ where: { id: orgId }, data: { aiModel: model } });
  await writeSystemAuditEvent({
    orgId,
    actorUserId: admin.id,
    entityType: "Organization",
    entityId: orgId,
    action: "ORG_AI_MODEL_CHANGED",
    summary: `AI model for ${before?.name ?? orgId} set to ${model ?? "(default)"}`,
    before: { aiModel: before?.aiModel ?? null },
    after: { aiModel: model },
  });
  revalidatePlatformOrg(orgId);
}

export async function toggleOrgModuleAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = formData.get("orgId") as string;
  const orgModule = formData.get("module") as string;
  const currentlyEnabled = formData.get("currentlyEnabled") === "true";
  if (!orgId || !orgModule) return;
  // No grants at all reads as "every module" (organisations from before
  // modules were chosen), so switching off the last one would switch them all
  // on. The last one stays.
  if (currentlyEnabled) {
    const remaining = await prisma.orgModuleGrant.count({ where: { orgId } });
    if (remaining <= 1) return;
  }
  // A failed write is not audited as a change: the error surfaces instead.
  {
    if (currentlyEnabled) {
      await prisma.orgModuleGrant.deleteMany({ where: { orgId, module: orgModule as OrgModule } });
    } else {
      await prisma.orgModuleGrant.upsert({
        where: { orgId_module: { orgId, module: orgModule as OrgModule } },
        create: { orgId, module: orgModule as OrgModule },
        update: {},
      });
    }
  }
  // Modules decide which features a customer sees. Turning one off looks to
  // them like the product broke, so the record needs to name which one.
  await writeSystemAuditEvent({
    orgId,
    actorUserId: admin.id,
    entityType: "Organization",
    entityId: orgId,
    action: currentlyEnabled ? "ORG_MODULE_DISABLED" : "ORG_MODULE_ENABLED",
    summary: `Module ${orgModule} ${currentlyEnabled ? "disabled" : "enabled"}`,
    before: { module: orgModule, enabled: currentlyEnabled },
    after: { module: orgModule, enabled: !currentlyEnabled },
  });
  revalidateTag(orgModulesTag(orgId), "max");
  revalidatePlatformOrg(orgId);
}

export async function setBillingStatusAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = formData.get("orgId") as string;
  const status = formData.get("status") as string;
  if (!orgId || !["TRIALING", "ACTIVE", "PAST_DUE", "CANCELLED"].includes(status)) return;
  // Marking an organisation ACTIVE by hand is indistinguishable from a payment
  // that worked unless someone wrote down that a person did it; the
  // subscription module records it, and keeps the dates agreeing with the
  // status so the nightly check does not undo it.
  showRefusal(orgId, await transitionSubscription(orgId, { type: "STATUS_SET", status: status as OrgBillingStatus }, { actorUserId: admin.id }));
  revalidatePlatformOrgAndHome(orgId);
}

export async function updateOrgDetailsAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = formData.get("orgId") as string;
  if (!orgId) return;
  const data: Record<string, unknown> = {};
  for (const key of ["name", "tagline", "website", "phone", "email", "address"]) {
    const val = formData.get(key) as string | null;
    if (val !== null) data[key] = val || null;
  }
  const enableRepair = formData.get("enableRepairModule");
  if (enableRepair !== null) data.enableRepairModule = enableRepair === "true";
  // Only `name` is selected because only `name` exists. This action writes
  // tagline, website, phone, email, address and enableRepairModule too, none of
  // which are fields on Organization — `data as never` casts the check away, so
  // it would throw at runtime. Nothing calls it: there is no caller anywhere in
  // the app. Left in place rather than deleted on my own judgement, but it is
  // dead and it is broken, and the audit entry below records whichever keys a
  // caller sent so a future invocation is at least legible.
  const before = await prisma.organization
    .findUnique({ where: { id: orgId }, select: { name: true } })
    .catch(() => null);
  await prisma.organization.update({ where: { id: orgId }, data: data as never });
  await writeSystemAuditEvent({
    orgId,
    actorUserId: admin.id,
    entityType: "Organization",
    entityId: orgId,
    action: "ORG_DETAILS_UPDATED",
    summary: `Details updated for ${before?.name ?? orgId}: ${Object.keys(data).join(", ")}`,
    before,
    after: data,
  });
  revalidatePlatformOrg(orgId);
}

/**
 * Look at a customer's workspace as they see it, read-only, for thirty minutes.
 *
 * The session is forced to accessMode READ_ONLY, which assertOrgCanMutate
 * already enforces at every mutation site — so this grants sight, not reach.
 * Both ends are audited: an impersonation nobody can date is what turns a
 * support tool into a liability.
 */
export async function startImpersonationAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = formData.get("orgId") as string;
  if (!orgId) return;

  const org = await prisma.organization
    .findUnique({ where: { id: orgId }, select: { name: true } })
    .catch(() => null);
  if (!org) return;

  await setImpersonationCookie(orgId);
  await writeSystemAuditEvent({
    orgId,
    actorUserId: admin.id,
    entityType: "Organization",
    entityId: orgId,
    action: "PLATFORM_IMPERSONATION_STARTED",
    summary: `${admin.email} began viewing ${org.name} read-only`,
    after: { readOnly: true, expiresInMinutes: IMPERSONATION_MAX_AGE_MS / 60000 },
  });
  redirect("/dashboard");
}

export async function stopImpersonationAction() {
  const { user } = await getCurrentUserRole();
  // Deliberately not requirePlatformAdmin: stopping must work even if admin
  // access was revoked mid-session, or the cookie would outlive the right to
  // hold it with no way to put it down.
  const current = await readImpersonation(user?.email);
  await clearImpersonationCookie();

  if (current) {
    await writeSystemAuditEvent({
      orgId: current.orgId,
      actorUserId: user?.id ?? null,
      entityType: "Organization",
      entityId: current.orgId,
      action: "PLATFORM_IMPERSONATION_ENDED",
      summary: `${user?.email ?? "unknown"} stopped viewing this workspace after ${Math.round((Date.now() - current.startedAt) / 60000)} minute(s)`,
      before: { startedAt: new Date(current.startedAt).toISOString() },
    });
  }
  redirect(PLATFORM_ROUTES.home);
}


/**
 * Carry out a workspace deletion its administrator asked for. Permanent.
 * The platform admin types the organisation's name, so this cannot be a slip.
 */
export async function purgeOrganisationAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = String(formData.get("orgId") ?? "");
  const typed = String(formData.get("confirmName") ?? "").trim().toLowerCase();
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, slug: true } });
  if (!org) redirect(PLATFORM_ROUTES.home);
  if (typed !== org.name.trim().toLowerCase()) {
    redirect(`${PLATFORM_ROUTES.org(orgId)}?purgeError=${encodeURIComponent("Type the organisation's name exactly to confirm.")}`);
  }

  const { purgeOrganisation } = await import("@/lib/workspace/purge");
  let removed = 0;
  try {
    ({ removed } = await purgeOrganisation(orgId));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not delete the workspace.";
    redirect(`${PLATFORM_ROUTES.org(orgId)}?purgeError=${encodeURIComponent(message)}`);
  }

  await writeSystemAuditEvent({
    orgId: null,
    actorUserId: admin.id,
    entityType: "Organization",
    entityId: orgId,
    action: "ORG_DELETED",
    summary: `Deleted workspace "${org.name}" (/${org.slug}) at its administrator's request; ${removed} records removed`,
  });
  revalidatePlatformHome();
  redirect(PLATFORM_ROUTES.home);
}
