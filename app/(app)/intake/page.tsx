import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { IntakeClient } from "@/components/intake/IntakeClient";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { requireOrgSession } from "@/lib/org-context";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { resolveBranchView } from "@/lib/reports/branch-view";
import { getOrgModules } from "@/lib/module-access";
import { withLiveJobs } from "@/lib/repair-requests/linked-jobs";
import { REQUEST_PHOTOS } from "@/lib/repair-requests/photos";
import { publicRequestFormFor } from "@/lib/repair-requests/public-form";
import { PublicFormLink } from "@/components/intake/PublicFormLink";

export const dynamic = "force-dynamic";

export default async function IntakePage({
  searchParams,
}: {
  searchParams?: Promise<{ branch?: string; request?: string }>;
}) {
  const { user, orgId } = await requireOrgSession();
  const sw = await loadScreenWords(orgId);
  if (!canOpenPage("/intake", user)) redirect("/dashboard");
  const params: { branch?: string; request?: string } = (await searchParams?.catch(() => ({}))) ?? {};

  // A database error is an error, not an empty queue: it reaches the error
  // page instead of telling the front desk there is nothing waiting.
  // Someone limited to a branch sees that branch's requests only (ADR-012);
  // anyone else may narrow the queue to one branch with ?branch=<id>.
  const branchView = await resolveBranchView(orgId, user, params.branch);
  const requests = await withLiveJobs(orgId, await prisma.repairRequest.findMany({
    where: { orgId, ...branchView.where },
    orderBy: { createdAt: "desc" },
    include: REQUEST_PHOTOS,
    take: 200,
  }));
  // An alert names its request, which may be older than the list reaches. The
  // same business and branch limits apply; one they may not see just is not open.
  const asked = typeof params.request === "string" ? params.request : null;
  const opened = asked
    ? requests.find((r) => r.id === asked)
      ?? (await withLiveJobs(orgId, await prisma.repairRequest.findMany({ where: { AND: [{ id: asked, orgId }, branchView.where] }, include: REQUEST_PHOTOS, take: 1 })))[0]
      ?? null
    : null;

  const fieldEnabled = await getOrgModules(orgId as string).then((m) => m.has("FIELD")).catch(() => false);
  // Where clients send these from: the business's own form, to share.
  const form = await publicRequestFormFor(orgId as string).catch(() => null);
  const pending = requests.filter((r) => r.requestStatus === "PENDING_FRONT_DESK" || r.requestStatus === "PENDING_INTAKE").length;

  return (
    <div className="space-y-0">
      {form ? <PublicFormLink url={form.url} posterUrl={form.posterUrl} className="mb-3" /> : null}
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
        key={`${branchView.picked ?? "all"}:${opened?.id ?? ""}`}
        openRequest={opened}
        initialRequests={requests}
        pending={pending}
        canManageIntake={can.manageIntake(user)}
        isAdmin={user.role === "ADMIN"}
        canScheduleVisits={can.manageFieldVisits(user) && fieldEnabled}
        tradeBusiness={sw.staged}
      />
    </div>
  );
}
