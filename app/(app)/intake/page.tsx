import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { IntakeClient } from "@/components/intake/IntakeClient";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { requireOrgSession } from "@/lib/org-context";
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
  const requests = await prisma.repairRequest.findMany({
    where: { orgId },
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
