import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { IntakeClient } from "@/components/intake/IntakeClient";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { getOrgModules } from "@/lib/module-access";

export const dynamic = "force-dynamic";

export default async function IntakePage() {
  let user;
  let orgId;
  try {
    ({ user, orgId } = await requireOrgSession());
  } catch {
    redirect("/dashboard");
  }
  if (!canOpenPage("/intake", user)) redirect("/dashboard");

  // A database error is an error, not an empty queue: it reaches the error
  // page instead of telling the front desk there is nothing waiting.
  // Someone limited to a branch sees that branch's requests only (ADR-012).
  const requests = await prisma.repairRequest.findMany({
    where: { orgId, ...branchWhere(user) },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  const fieldEnabled = await getOrgModules(orgId as string).then((m) => m.has("FIELD")).catch(() => false);
  const pending = requests.filter((r) => r.requestStatus === "PENDING_FRONT_DESK" || r.requestStatus === "PENDING_INTAKE").length;

  return (
    <div className="space-y-0">
      <IntakeClient
        initialRequests={requests}
        pending={pending}
        canManageIntake={can.manageIntake(user)}
        isAdmin={user.role === "ADMIN"}
        canScheduleVisits={can.manageFieldVisits(user) && fieldEnabled}
      />
    </div>
  );
}
