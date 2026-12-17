import { plainCode } from "@/lib/ui/plain-words";

/**
 * What each message code means, in words, for Settings > Notifications >
 * Templates: under each message and in "Message to send". A code with no
 * entry falls back to its own words (design review AK3a).
 */
const TEMPLATE_NAMES: Record<string, string> = {
  JOB_CREATED: "Job booked in",
  JOB_STATUS_UPDATE: "Status changed",
  JOB_COMPLETED: "Job finished",
  READY_FOR_PICKUP_NUDGE_1: "Ready for collection reminder 1",
  READY_FOR_PICKUP_NUDGE_2: "Ready for collection reminder 2",
  REPAIR_REQUEST_CONFIRMATION: "Repair request received",
  FRONT_DESK_APPROVED: "Intake approved",
  FRONT_DESK_REJECTED: "Intake turned down",
  PAYMENT_REMINDER_UPCOMING: "Payment due soon",
  PAYMENT_REMINDER_OVERDUE: "Payment overdue",
  PAYMENT_REMINDER_STATEMENT: "Statement of what is owed",
};

export function templateName(key: string | null | undefined): string {
  if (!key) return "";
  return TEMPLATE_NAMES[key] ?? plainCode(key);
}
