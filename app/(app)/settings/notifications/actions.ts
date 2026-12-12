"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";

import { requireOrgSession } from "@/lib/org-context";
import { updateUserPreferences } from "@/lib/notifications";
import { assertOrgCanMutate } from "@/lib/org-write";

const schema = z.object({
  notifyStatusChange: z.enum(["on"]).optional(),
  notifyApprovalNeeded: z.enum(["on"]).optional(),
  notifyJobAssigned: z.enum(["on"]).optional(),
  notifyEstimateSubmitted: z.enum(["on"]).optional(),
  notifyPaymentReceived: z.enum(["on"]).optional(),
  notifyPayoutGenerated: z.enum(["on"]).optional(),
  notifyTimelineUpdated: z.enum(["on"]).optional(),
  notifyDelayNote: z.enum(["on"]).optional(),
  notifyStockAlert: z.enum(["on"]).optional(),
  notifyJobCreated: z.enum(["on"]).optional(),
  notifyRepairRequest: z.enum(["on"]).optional(),
  notifyQuotationStatus: z.enum(["on"]).optional(),
  notifyLeadStatus: z.enum(["on"]).optional(),
  notifyPurchaseRequest: z.enum(["on"]).optional(),
  notifyStockMovement: z.enum(["on"]).optional(),
  notifyFieldVisit: z.enum(["on"]).optional(),
  notifyCreditNote: z.enum(["on"]).optional(),
  notifyMorningSummary: z.enum(["on"]).optional(),
});

export type UpdateNotificationPrefsState = {
  error?: string;
  success?: string;
};

function asBool(value: "on" | undefined) {
  return value === "on";
}

export async function updateNotificationPrefsAction(
  _prev: UpdateNotificationPrefsState,
  formData: FormData,
): Promise<UpdateNotificationPrefsState> {
  const { session, user, org } = await requireOrgSession();
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  const parsed = schema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid preferences" };
  }

  try {
    await updateUserPreferences(session.user.id, {
      notifyStatusChange: asBool(parsed.data.notifyStatusChange),
      notifyApprovalNeeded: asBool(parsed.data.notifyApprovalNeeded),
      notifyJobAssigned: asBool(parsed.data.notifyJobAssigned),
      notifyEstimateSubmitted: asBool(parsed.data.notifyEstimateSubmitted),
      notifyPaymentReceived: asBool(parsed.data.notifyPaymentReceived),
      notifyPayoutGenerated: asBool(parsed.data.notifyPayoutGenerated),
      notifyTimelineUpdated: asBool(parsed.data.notifyTimelineUpdated),
      notifyDelayNote: asBool(parsed.data.notifyDelayNote),
      notifyStockAlert: asBool(parsed.data.notifyStockAlert),
      notifyJobCreated: asBool(parsed.data.notifyJobCreated),
      notifyRepairRequest: asBool(parsed.data.notifyRepairRequest),
      notifyQuotationStatus: asBool(parsed.data.notifyQuotationStatus),
      notifyLeadStatus: asBool(parsed.data.notifyLeadStatus),
      notifyPurchaseRequest: asBool(parsed.data.notifyPurchaseRequest),
      notifyStockMovement: asBool(parsed.data.notifyStockMovement),
      notifyFieldVisit: asBool(parsed.data.notifyFieldVisit),
      notifyCreditNote: asBool(parsed.data.notifyCreditNote),
      // Only administrators get the email, so only their form has the switch. An
      // absent tick box from anyone else must not read as "off".
      ...(user.role === "ADMIN" ? { notifyMorningSummary: asBool(parsed.data.notifyMorningSummary) } : {}),
    });
  } catch {
    return { error: "Could not save notification preferences" };
  }

  revalidatePath("/settings/notifications");
  revalidatePath("/dashboard");

  return { success: "Notification preferences saved" };
}
