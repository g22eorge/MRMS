"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  canExpireQuotationDrafts,
  canSendQuoteFollowUps,
  expireStaleQuotationDrafts,
  sendQuoteFollowUpForJob,
  sendQuoteFollowUpForQuotation,
  sendQuoteFollowUpsBulk,
} from "@/lib/commercial/quote-followups";
import { flash, flashError } from "@/lib/flash";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { ownDocumentsOnly } from "@/lib/nav/page-access";
import { resolveBranchView } from "@/lib/reports/branch-view";
import { recordOnUserBranch } from "../branch-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { plural } from "@/lib/plural";

function safeReturnPath(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/documents/quotations")) return "/documents/quotations";
  return trimmed.split("?")[0] ?? "/documents/quotations";
}

function appendQuery(path: string, query: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export async function sendQuoteFollowUpAction(formData: FormData) {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  assertOrgCanMutate({
    access: org.access,
    userRole: user.role,
    userAccessMode: user.accessMode,
    kind: "GENERAL",
  });

  const returnTo = safeReturnPath(String(formData.get("returnTo") ?? "/documents/quotations"));
  // Only to come back to the same list: the record is checked by recordOnUserBranch.
  const branch = (await resolveBranchView(orgId, user, String(formData.get("branch") ?? ""))).picked ?? undefined;
  const jobId = String(formData.get("jobId") ?? "").trim();
  const quotationId = String(formData.get("quotationId") ?? "").trim();

  if (!canSendQuoteFollowUps(user)) {
    redirect(flashError(appendQuery(returnTo, { followupError: "forbidden", branch }), "You can't do that with your role."));
  }

  // Staff limited to a branch follow up that branch's jobs and quotations only
  // (ADR-012); one of another branch is "not found".
  if (jobId && !(await recordOnUserBranch(user, orgId, "job", jobId))) {
    redirect(flashError(appendQuery(returnTo, { followupError: "Job not found", branch }), "Job not found"));
  }
  if (!jobId && quotationId && !(await recordOnUserBranch(user, orgId, "quotation", quotationId))) {
    redirect(flashError(appendQuery(returnTo, { followupError: "Sent quotation not found", branch }), "Sent quotation not found"));
  }

  const result = jobId
    ? await sendQuoteFollowUpForJob({ orgId, jobId, actorUserId: user.id })
    : quotationId
      ? await sendQuoteFollowUpForQuotation({ orgId, quotationId, actorUserId: user.id })
      : { ok: false as const, targetType: "quotation" as const, targetId: "", error: "Nothing was picked to follow up." };

  revalidatePath("/documents/quotations");

  if (!result.ok) {
    redirect(flashError(appendQuery(returnTo, { followupError: result.error, branch }), result.error));
  }

  redirect(flash(appendQuery(returnTo, { followupSent: "1", branch }), "Reminder queued to send"));
}

export async function sendQuoteFollowUpsBulkAction(formData: FormData) {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  assertOrgCanMutate({
    access: org.access,
    userRole: user.role,
    userAccessMode: user.accessMode,
    kind: "GENERAL",
  });

  const returnTo = safeReturnPath(String(formData.get("returnTo") ?? "/documents/quotations"));
  // ADR-012: the branch the list shows, so the button acts on what it counts.
  // A person limited to a branch always gets their own; an id that is not one
  // of this business's branches means none picked.
  const view = await resolveBranchView(orgId, user, String(formData.get("branch") ?? ""));
  const branch = view.picked ?? undefined;

  if (!canSendQuoteFollowUps(user)) {
    redirect(flashError(appendQuery(returnTo, { followupError: "forbidden", branch }), "You can't do that with your role."));
  }

  const summary = await sendQuoteFollowUpsBulk({
    orgId,
    actorUserId: user.id,
    branchId: view.where.branchId ?? null,
    // Someone who sees only the documents they raised follows up only those.
    createdById: ownDocumentsOnly(user) ? user.id : null,
  });
  revalidatePath("/documents/quotations");

  // "Queued", not "sent": the Outbox says whether each one arrived.
  const said = [
    summary.sent > 0 ? `${plural(summary.sent, "reminder")} queued to send` : "No reminders sent",
    summary.failed > 0 ? `${summary.failed} could not go: ${[...new Set(summary.errors)].slice(0, 2).join(", ")}` : null,
  ].filter(Boolean).join(". ");
  const back = appendQuery(returnTo, {
    followupBulk: summary.sent,
    followupSkipped: summary.skipped,
    followupFailed: summary.failed,
    branch,
  });
  redirect(summary.failed > 0 ? flashError(back, said) : flash(back, said));
}

export async function expireStaleQuotationDraftsAction(formData: FormData) {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  assertOrgCanMutate({
    access: org.access,
    userRole: user.role,
    userAccessMode: user.accessMode,
    kind: "GENERAL",
  });

  const returnTo = safeReturnPath(String(formData.get("returnTo") ?? "/documents/quotations"));
  // ADR-012: as in sendQuoteFollowUpsBulkAction.
  const view = await resolveBranchView(orgId, user, String(formData.get("branch") ?? ""));
  const branch = view.picked ?? undefined;

  if (!canExpireQuotationDrafts(user)) {
    redirect(flashError(appendQuery(returnTo, { followupError: "forbidden", branch }), "You can't do that with your role."));
  }

  const summary = await expireStaleQuotationDrafts({
    orgId,
    actorUserId: user.id,
    branchId: view.where.branchId ?? null,
    createdById: ownDocumentsOnly(user) ? user.id : null,
  });
  revalidatePath("/documents/quotations");

  redirect(flash(appendQuery(returnTo, { expiredDrafts: summary.expired, branch }), summary.expired > 0 ? `${plural(summary.expired, "draft")} marked as expired` : "No old drafts to expire"));
}
