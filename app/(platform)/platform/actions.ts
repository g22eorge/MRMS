"use server";

import { Prisma } from "@prisma/client";
import { tradeOffersModule } from "@/lib/trades/modules";
import { starterPriceItems } from "@/lib/trades/workspace";
import { modulesGainedOnSwitch, priceListIsUntouchedStarter } from "@/lib/trades/trade-switch";
import { revalidateTag } from "next/cache";
import { moveToFreePlan } from "@/lib/billing/free-plan";
import { getOrgAccess } from "@/lib/billing-access";
import { sendShopNotice } from "@/lib/notifications/shop-notices";
import { redirect } from "next/navigation";

import { disconnectGoogle } from "@/lib/auth/google";
import { prisma } from "@/lib/prisma";
import type { OrgPlan, OrgBillingStatus } from "@prisma/client";
import { transitionSubscription, type SubscriptionTransition } from "@/lib/billing/subscription";
import { orgModulesTag } from "@/lib/module-access";
import { ALL_MODULES, MODULE_LABELS } from "@/lib/module-catalog";
import { canViewWorkspace } from "@/lib/org-context";
import { flash, flashError } from "@/lib/flash";
import { planLabel } from "@/lib/plan-labels";
import { hashPassword } from "better-auth/crypto";
import { setOrgAtSenderId } from "@/lib/org-whatsapp-config";
import { checkIsPlatformAdmin, requirePlatformAdmin } from "@/lib/platform-admin";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { getCurrentUserRole } from "@/lib/session";
import { PLATFORM_ROUTES, PLATFORM_STATUS_LABEL } from "@/lib/platform/routes";
import {
  setImpersonationCookie,
  clearImpersonationCookie,
  readImpersonation,
  IMPERSONATION_MAX_AGE_MS,
} from "@/lib/platform/impersonation";
import { revalidatePlatformHome, revalidatePlatformOrg, revalidatePlatformOrgAndHome } from "@/lib/platform/revalidate";
import { changeHomeCurrency } from "@/lib/currency/home-currency-change";
import { consoleMayAssign, tradeReleases } from "@/lib/trades/release";
import { FINISHED_JOB_STATUSES } from "@/lib/job-status";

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

  const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, orgId: true, email: true, role: true, isActive: true } });
  if (!target) return { error: "User not found" };
  // The form offers a customer's administrators; the server holds to that,
  // and leaves other platform accounts alone (AO).
  if (target.id !== admin.id && (target.role !== "ADMIN" || !target.isActive || (target.email && checkIsPlatformAdmin(target.email)))) {
    return { error: "Only an active administrator of a customer can be reset here" };
  }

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
    await disconnectGoogle(tx, userId);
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
  redirect(flash(PLATFORM_ROUTES.org(orgId, "settings"), "Time zone saved"));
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
    redirect(`${PLATFORM_ROUTES.org(orgId, "settings")}&currencyError=${encodeURIComponent(result.message)}#home-currency`);
  }
  revalidatePlatformOrg(orgId);
  redirect(`${PLATFORM_ROUTES.org(orgId, "settings")}&currencyChanged=${encodeURIComponent(`${result.from},${result.to}`)}#home-currency`);
}

/** A change the subscription module refused is shown on the organisation's page, with its reason. */
function showRefusal(orgId: string, result: SubscriptionTransition) {
  if (result.status === "REFUSED") redirect(flashError(PLATFORM_ROUTES.org(orgId, "billing"), result.reason));
}

export async function setPlanAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = formData.get("orgId") as string;
  const plan = formData.get("plan") as OrgPlan;
  if (!orgId || !["STARTER", "STANDARD", "GROWTH", "PREMIUM", "ENTERPRISE"].includes(plan)) return;
  // The subscription module sets the status that goes with the plan and
  // records what the plan was and what it became.
  showRefusal(orgId, plan === "STARTER"
    ? await moveToFreePlan(orgId, admin.id, { byPlatform: true })
    : await transitionSubscription(orgId, { type: "PLAN_SET", plan }, { actorUserId: admin.id }));
  revalidateTag(orgModulesTag(orgId), "max");
  revalidatePlatformOrgAndHome(orgId);
  redirect(flash(PLATFORM_ROUTES.org(orgId, "billing"), `Plan changed to ${planLabel(plan)}`));
}

export async function toggleOrgActive(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = formData.get("orgId") as string;
  const isActive = formData.get("isActive") === "true";
  if (!orgId) return;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, plan: true, billingStatus: true, trialEndsAt: true, planRenewsAt: true, planCancelledAt: true } });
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
  // "Open again" only when it is: an unpaid plan stays read-only after this.
  if (isActive) await sendShopNotice(orgId, "ACCOUNT_PAUSED");
  else if (org && !getOrgAccess({ ...org, isActive: true }).isSuspended) await sendShopNotice(orgId, "ACCOUNT_OPEN");
  revalidatePlatformOrgAndHome(orgId);
  redirect(flash(PLATFORM_ROUTES.org(orgId, "settings"), `${org?.name ?? "Business"} ${isActive ? "deactivated" : "reactivated"}`));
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
  revalidatePlatformOrgAndHome(orgId);
  redirect(flash(PLATFORM_ROUTES.org(orgId, "billing"), `Trial extended by ${days} days`));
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
    redirect(flashError(PLATFORM_ROUTES.org(orgId, "settings"), "A sender name must be 11 characters or fewer, letters and numbers only."));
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
  redirect(flash(PLATFORM_ROUTES.org(orgId, "settings"), senderId ? `SMS sender name set to ${senderId}` : "SMS sender name cleared"));
}

/** Set which modules a business has, all at once. */
export async function setOrgModulesAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = String(formData.get("orgId") ?? "");
  if (!orgId) return;
  const chosen = new Set(formData.getAll("modules").map(String));
  const granted = ALL_MODULES.filter((module) => chosen.has(module));
  // No grants at all reads as "every module" (organisations from before
  // modules were chosen), so clearing them all would switch them all on.
  if (granted.length === 0) redirect(flashError(PLATFORM_ROUTES.org(orgId, "modules"), "A business needs at least one module."));

  const existing = await prisma.orgModuleGrant.findMany({ where: { orgId }, select: { module: true } });
  const before = existing.length === 0 ? ALL_MODULES : ALL_MODULES.filter((module) => existing.some((row) => row.module === module));
  // The business's own administrator can change modules too. Saving the whole
  // set over theirs would switch off one they have just turned on.
  const seen = new Set(String(formData.get("before") ?? "").split(","));
  if (seen.size !== before.length || before.some((module) => !seen.has(module))) {
    redirect(flashError(PLATFORM_ROUTES.org(orgId, "modules"), "The modules changed since you opened this page. Check them and save again."));
  }
  const added = granted.filter((module) => !before.includes(module));
  const removed = before.filter((module) => !granted.includes(module));

  await prisma.$transaction([
    prisma.orgModuleGrant.deleteMany({ where: { orgId } }),
    prisma.orgModuleGrant.createMany({ data: granted.map((module) => ({ orgId, module })) }),
  ]);
  // Modules decide which features a customer sees. Turning one off looks to
  // them like the product broke, so the record needs to name which one.
  const names = (modules: typeof granted) => modules.map((module) => MODULE_LABELS[module]).join(", ");
  await writeSystemAuditEvent({
    orgId,
    actorUserId: admin.id,
    entityType: "Organization",
    entityId: orgId,
    action: "ORG_MODULES_CHANGED",
    summary: [added.length ? `Turned on ${names(added)}` : "", removed.length ? `Turned off ${names(removed)}` : ""].filter(Boolean).join(". ") || "Modules saved with no change",
    before: { modules: before },
    after: { modules: granted },
  });
  revalidateTag(orgModulesTag(orgId), "max");
  revalidatePlatformOrgAndHome(orgId);
  redirect(flash(PLATFORM_ROUTES.org(orgId, "modules"), "Modules saved"));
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
  redirect(flash(PLATFORM_ROUTES.org(orgId, "billing"), `Status changed to ${PLATFORM_STATUS_LABEL[status]}`));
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

  if (!(await canViewWorkspace(orgId))) {
    redirect(flashError(PLATFORM_ROUTES.org(orgId), "Open Platform on duukar.com to view this business. This address serves Eagle Info only."));
  }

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
    redirect(`${PLATFORM_ROUTES.org(orgId, "settings")}&purgeError=${encodeURIComponent("Type the business's name exactly to confirm.")}`);
  }

  const { purgeOrganisation } = await import("@/lib/workspace/purge");
  let done: Awaited<ReturnType<typeof purgeOrganisation>>;
  try {
    done = await purgeOrganisation(orgId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not delete the workspace.";
    redirect(`${PLATFORM_ROUTES.org(orgId, "settings")}&purgeError=${encodeURIComponent(message)}`);
  }

  const recorded = await writeSystemAuditEvent({
    orgId: null,
    actorUserId: admin.id,
    entityType: "Organization",
    entityId: orgId,
    action: "ORG_DELETED",
    summary: `Deleted workspace "${org.name}" (/${org.slug}) at its administrator's request; ${done.removed} records and ${done.filesDeleted} files removed${done.filesLeft.length > 0 ? `, ${done.filesLeft.length} files not confirmed deleted` : ""}`,
    // The records that named these files are gone, so this is the only list.
    ...(done.filesLeft.length > 0 ? { after: { filesLeft: done.filesLeft } } : {}),
  });
  if (!recorded && done.filesLeft.length > 0) console.error(`[purge] files left by ${orgId}:`, done.filesLeft);
  revalidatePlatformHome();
  redirect(done.filesLeft.length > 0
    ? flashError(PLATFORM_ROUTES.home, `${org.name} is deleted, but ${done.filesLeft.length} files could not be confirmed deleted. Export the audit log for the list.`)
    : flash(PLATFORM_ROUTES.home, `${org.name} is deleted`));
}

/** Delete files that no photo or logo uses. Permanent; the list is worked out again here. */
export async function deleteLeftoverFilesAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const back = `${PLATFORM_ROUTES.settings}?files=1#files`;
  const { deleteLeftoverFiles } = await import("@/lib/platform/leftover-files");
  const entry = { orgId: null, actorUserId: admin.id, entityType: "StoredFile", entityId: "leftover" };

  let started = false;
  let done: Awaited<ReturnType<typeof deleteLeftoverFiles>>;
  try {
    done = await deleteLeftoverFiles(Number(formData.get("count")), async (files) => {
      started = await writeSystemAuditEvent({ ...entry, action: "LEFTOVER_FILES_DELETING", summary: `Deleting ${files.length} leftover files`, after: { files } });
      return started;
    });
  } catch (error) {
    console.error("[platform] leftover files:", error);
    if (!started) redirect(flashError(back, error instanceof Error && /^The (list|deletion) /.test(error.message) ? error.message : "The files could not be checked, so nothing was deleted."));
    await writeSystemAuditEvent({ ...entry, action: "LEFTOVER_FILES_STOPPED", summary: "Deleting leftover files stopped; some may already be deleted" });
    redirect(flashError(back, "File storage did not finish. Some files may already be deleted. Look again."));
  }
  await writeSystemAuditEvent({
    ...entry,
    action: "LEFTOVER_FILES_DELETED",
    summary: `${done.deleted} leftover files deleted${done.unconfirmed > 0 ? `, ${done.unconfirmed} not confirmed` : ""}`,
    ...(done.left.length > 0 ? { after: { filesNotConfirmed: done.left } } : {}),
  });
  redirect(done.unconfirmed > 0
    ? flashError(back, `${done.deleted} files deleted. ${done.unconfirmed} could not be confirmed.`)
    : flash(back, `${done.deleted} files deleted`));
}

/**
 * Give a business another trade. Only here, never in its own Settings: its
 * stages decide what every open job means. So it is refused while the
 * business has a job that is not finished, and the business's own edited
 * stages (which belonged to the old trade) are removed.
 */
export async function setOrgTradeAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const orgId = String(formData.get("orgId") ?? "");
  const tradeKey = String(formData.get("trade") ?? "");
  const back = PLATFORM_ROUTES.org(orgId, "settings");
  const before = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, tradeKey: true, plan: true } });
  if (!before || before.tradeKey === tradeKey) return;
  const trade = (await tradeReleases()).find((t) => t.template.key === tradeKey);
  if (!trade || !consoleMayAssign(trade.release)) {
    redirect(flashError(back, "That trade is hidden. Move it to Pilot or Live in Platform settings first."));
  }
  const openJobs = await prisma.job.count({
    where: { orgId, status: { notIn: [...FINISHED_JOB_STATUSES] } },
  });
  if (openJobs > 0) {
    redirect(flashError(back, `${before.name} has ${openJobs} open ${openJobs === 1 ? "job" : "jobs"}. Its trade can change once every job is finished.`));
  }
  // The new trade starts as a new business of it would: its own stages, the
  // modules it starts with as far as the plan covers them, its starter price
  // list in place of an old one nobody touched, no module it is never
  // offered, and no stage codes of the old trade on finished jobs.
  const offered = ALL_MODULES.filter((m) => !tradeOffersModule(tradeKey, m));
  const gained = modulesGainedOnSwitch(tradeKey, before.plan);
  const priceRows = await prisma.orgPriceItem.findMany({ where: { orgId }, select: { name: true, unit: true, kind: true, price: true, kitParts: true } });
  const swapPriceList = priceListIsUntouchedStarter(priceRows, before.tradeKey);
  await prisma.$transaction([
    prisma.orgJobStage.deleteMany({ where: { orgId } }),
    // A trade typed at sign up keeps its words and shared profile only while the business stays in it.
    prisma.organization.update({ where: { id: orgId }, data: { tradeKey, intakeFields: Prisma.DbNull, tradeWords: Prisma.DbNull, tradeProfileId: null } }),
    prisma.job.updateMany({ where: { orgId, stageKey: { not: null } }, data: { stageKey: null } }),
    ...(offered.length ? [prisma.orgModuleGrant.deleteMany({ where: { orgId, module: { in: offered } } })] : []),
    ...(gained.length ? [prisma.orgModuleGrant.createMany({ data: gained.map((module) => ({ orgId, module })), skipDuplicates: true })] : []),
    ...(swapPriceList
      ? [
          prisma.orgPriceItem.deleteMany({ where: { orgId } }),
          prisma.orgPriceItem.createMany({ data: starterPriceItems(tradeKey).map((item) => ({ orgId, ...item })) }),
        ]
      : []),
  ]);
  revalidateTag(orgModulesTag(orgId), "max");
  await writeSystemAuditEvent({
    orgId,
    actorUserId: admin.id,
    entityType: "Organization",
    entityId: orgId,
    action: "ORG_TRADE_CHANGED",
    summary: `${before.name}: trade ${before.tradeKey} to ${tradeKey}`,
    before: { tradeKey: before.tradeKey },
    after: { tradeKey },
  });
  revalidatePlatformOrg(orgId);
  redirect(flash(back, `Trade changed to ${trade.template.name}`));
}
