import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { IntakeClient } from "@/components/intake/IntakeClient";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { requireOrgSession } from "@/lib/org-context";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { resolveBranchView } from "@/lib/reports/branch-view";
import { getOrgModules } from "@/lib/module-access";

export const dynamic = "force-dynamic";

export default async function IntakePage({
  searchParams,
}: {
  searchParams?: Promise<{ branch?: string }>;
}) {
  let session: Awaited<ReturnType<typeof requireOrgSession>>;
  try {
    session = await requireOrgSession();
  } catch {
    redirect("/dashboard");
  }
  const { user, orgId } = session;
  if (!canOpenPage("/intake", user)) redirect("/dashboard");
  const params = (await searchParams?.catch(() => ({}))) ?? {};

  // A database error is an error, not an empty queue: it reaches the error
  // page instead of telling the front desk there is nothing waiting.
  // Someone limited to a branch sees that branch's requests only (ADR-012);
  // anyone else may narrow the queue to one branch with ?branch=<id>.
  const branchView = await resolveBranchView(orgId, user, (params as { branch?: string }).branch);
  const requests = await prisma.repairRequest.findMany({
    where: { orgId, ...branchView.where },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  const fieldEnabled = await getOrgModules(orgId as string).then((m) => m.has("FIELD")).catch(() => false);
  const pending = requests.filter((r) => r.requestStatus === "PENDING_FRONT_DESK" || r.requestStatus === "PENDING_INTAKE").length;

  return (
    <div className="space-y-0">
      {branchView.showPicker ? (
        <div className="mb-3 flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="mb-3 text-right max-sm:text-left" />
      ) : null}
      {/* Keyed by branch: the client keeps its rows in state, so a new branch
          must mount a fresh one rather than keep the old list. */}
      <IntakeClient
        key={branchView.picked ?? "all"}
        initialRequests={requests}
        pending={pending}
        canManageIntake={can.manageIntake(user)}
        isAdmin={user.role === "ADMIN"}
        canScheduleVisits={can.manageFieldVisits(user) && fieldEnabled}
      />
    </div>
  );
}
