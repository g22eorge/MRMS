import { recordAudit, type AuditEntry } from "@/lib/audit/record";

/**
 * The older name for writing to the system record. New code calls
 * `recordAudit` from `lib/audit/record`, which this is.
 */
export async function writeSystemAuditEvent(input: Omit<AuditEntry, "jobId">) {
  return recordAudit(input);
}
