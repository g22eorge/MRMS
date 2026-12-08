import { canRecordPaymentsWhenSuspended, suspensionMessage, type OrgAccess } from "@/lib/billing-access";
import { readOnlyRefusal } from "@/lib/read-only-refusal";

export function assertOrgCanMutate(params: {
  access: OrgAccess;
  userRole: string;
  userAccessMode: "FULL" | "READ_ONLY";
  kind: "GENERAL" | "PAYMENT";
}) {
  // A read-only account writes nothing, payments included. The payment
  // allowance below is for a suspended workspace, not a read-only person.
  if (params.userAccessMode === "READ_ONLY") {
    throw readOnlyRefusal("ACCOUNT", "This account is read-only.");
  }
  if (!params.access.isSuspended) return;
  if (params.kind === "PAYMENT" && canRecordPaymentsWhenSuspended(params.userRole)) return;
  const msg = suspensionMessage(params.access) ?? "Workspace is read-only.";
  throw readOnlyRefusal(params.access.reason ?? "INACTIVE", msg);
}

/**
 * For actions a suspended workspace must still reach (paying for its plan,
 * cancelling it): refuses only a read-only account, which includes a platform
 * administrator looking at the workspace (owner 2026-12-08, finding 82).
 */
export function assertAccountCanWrite(userAccessMode: "FULL" | "READ_ONLY") {
  if (userAccessMode === "READ_ONLY") {
    throw readOnlyRefusal("ACCOUNT", "This account is read-only.");
  }
}
