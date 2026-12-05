/**
 * What a client reads for a job's status in the portal. The staff app has more
 * stages than a client needs; the wording follows the public status page.
 */
const LABELS: Record<string, string> = {
  RECEIVED: "Received",
  DIAGNOSING: "Diagnosis",
  REFERRED: "Referred to a specialist",
  PENDING_EXTERNAL_ASSIGNMENT: "Referred to a specialist",
  ASSIGNED_ONE_TIME_EXTERNAL: "With a specialist",
  IN_EXTERNAL_REPAIR: "With a specialist",
  RETURNED_FROM_EXTERNAL: "In repair",
  WAITING_FOR_PARTS: "Waiting for parts",
  AWAITING_APPROVAL: "Awaiting your approval",
  IN_REPAIR: "In repair",
  READY_FOR_PICKUP: "Ready for collection",
  DELIVERED: "Delivered",
  COMPLETED: "Completed",
  CLOSED: "Closed",
};

/** "PARTIALLY_PAID" -> "Partially paid". For any stored status word. */
export function plainStatus(value: string): string {
  const words = value.replaceAll("_", " ").toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function portalStatusLabel(status: string): string {
  return LABELS[status] ?? plainStatus(status);
}
