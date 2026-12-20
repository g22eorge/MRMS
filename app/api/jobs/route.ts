import { NextResponse, type NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { apiModuleDenied } from "@/lib/module-access";
import { jobForViewer, STAFF_JOB_SELECT } from "@/lib/jobs/api-job-fields";

export async function GET(req: NextRequest) {
  const { session, user, orgId } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "JOBS");
  if (moduleDenied) return moduleDenied;
  // Bounded list: the response stays a top-level array (e2e privacy specs
  // assert Array.isArray), but page/limit keep a large history from
  // becoming an unbounded JSON dump.
  const params = req.nextUrl.searchParams;
  const limit = Math.min(Math.max(Number(params.get("limit") ?? 200) || 200, 1), 500);
  const page = Math.max(Number(params.get("page") ?? 1) || 1, 1);

  // A staff member limited to a branch gets that branch's jobs only (ADR-012).
  const where =
    user.role === "TECHNICIAN_EXTERNAL"
      ? { orgId, ...branchWhere(user), assignedToId: session.user.id }
      : user.role === "TECHNICIAN_INTERNAL"
        ? { orgId, ...branchWhere(user), assignedToId: session.user.id }
        : { orgId, ...branchWhere(user) };

  const jobs = await (async () => {
    if (user.role === "TECHNICIAN_EXTERNAL") {
      const selectBase = {
        id: true,
        jobNumber: true,
        status: true,
        repairPath: true,
        deviceType: true,
        brand: true,
        model: true,
        serialOrImei: true,
        accessories: true,
        externalDiagnosis: true,
        partsNeeded: true,
        repairTimeline: true,
        timelineMinMinutes: true,
        timelineMaxMinutes: true,
        timelineConfidence: true,
        timelineNote: true,
        assignedToId: true,
        assignedTo: { select: { id: true, name: true } },
        updatedAt: true,
        receivedAt: true,
        oneTimeExternalAssignment: { select: { technicianName: true } },
      } as const;

      return prisma.job.findMany({ where, select: selectBase, orderBy: { updatedAt: "desc" }, take: limit, skip: (page - 1) * limit });
    }

    // Fields each role may see are kept to that role (lib/jobs/api-job-fields).
    const rows = await prisma.job.findMany({ where, select: STAFF_JOB_SELECT, orderBy: { updatedAt: "desc" }, take: limit, skip: (page - 1) * limit });
    const viewer = { role: user.role, permissions: user.permissions };
    return rows.map((row) => jobForViewer(row, viewer));
  })();

  return NextResponse.json(jobs);
}
