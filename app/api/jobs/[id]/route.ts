import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { apiModuleDenied } from "@/lib/module-access";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const { session, user, orgId } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "JOBS");
  if (moduleDenied) return moduleDenied;
  try {
    // A job of another branch is "Not found" for a branch-limited person (ADR-012).
    const where =
      user.role === "TECHNICIAN_EXTERNAL"
        ? { id, orgId, ...branchWhere(user), assignedToId: session.user.id }
        : user.role === "TECHNICIAN_INTERNAL"
          ? { id, orgId, ...branchWhere(user), assignedToId: session.user.id }
          : { id, orgId, ...branchWhere(user) };

    const job =
      user.role === "TECHNICIAN_EXTERNAL"
        ? await prisma.job.findFirst({
            where,
            select: {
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
              clientApproved: true,
              approvalDate: true,
              photos: { select: { id: true, url: true, label: true, uploadedAt: true } },
              updatedAt: true,
              receivedAt: true,
            },
          })
        : await prisma.job.findFirst({
            where,
            include: { client: true, photos: true },
          });

    if (!job) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json(job);
  } catch (err) {
    console.error("[jobs/[id]] GET error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
