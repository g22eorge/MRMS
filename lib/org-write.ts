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
