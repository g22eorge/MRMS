import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { branchLimit } from "@/lib/branches/scope";
import { getOrgModules } from "@/lib/module-access";
import { getOrgSessionOptional } from "@/lib/org-context";
import { maySeePhotos } from "@/lib/jobs/photo-access";
import { getPortalApiSession } from "@/lib/portal-auth";
import { streamPrivateBlob } from "@/lib/blob-storage";
import { cookies } from "next/headers";
import { statusPassCookieName, statusPassIsValid } from "@/lib/public-status-access";

/**
 * Authenticated relay for a private repair photo. The blob itself is private
 * (not directly reachable); this route decides who may see it:
 *  - staff: any member of the photo's org, or
 *  - portal client: only a CLIENT-visible photo on a job belonging to one of
 *    their accessible accounts.
 * then streams the bytes. Nothing is served from a guessable URL.
 */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;

  const photo = await prisma.photo.findUnique({
    where: { id },
    select: {
      url: true, storageKey: true, mimeType: true, visibility: true,
      job: { select: { id: true, orgId: true, clientId: true, assignedToId: true, branchId: true, org: { select: { tradeKey: true } } } },
    },
  });
  if (!photo || !photo.job) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let authorised = false;

  // Staff path — any in-org staff member may view the job's photos, EXCEPT
  // technicians, who are limited to jobs assigned to them. Every sibling photo
  // route already enforces this (api/upload, api/uploads/[...segments],
  // api/jobs/[id]); this one did not, so an external technician holding any
  // photo id in the org could stream jobs they were never assigned.
  const staff = await getOrgSessionOptional();
  if (staff.user && staff.orgId && staff.orgId === photo.job.orgId) {
    // Staff limited to a branch see that branch's jobs only (finding 85), and
    // only while repairs are switched on.
    const limit = branchLimit(staff.user);
    const onBranch = !limit || photo.job.branchId === limit;
    const jobsOn = (await getOrgModules(staff.orgId)).has("JOBS");
    authorised = onBranch && jobsOn && maySeePhotos(staff.user, photo.job);
  }

  // Portal path — client-visible photos on one of the login's own accounts only.
  if (!authorised) {
    const portal = await getPortalApiSession();
    if (
      portal &&
      photo.visibility === "CLIENT" &&
      portal.org.id === photo.job.orgId &&
      photo.job.clientId != null &&
      portal.accessibleClients.some((c) => c.id === photo.job!.clientId)
    ) {
      authorised = true;
    }
  }

  // Status link path: a visitor who unlocked this job's status page with the
  // last digits of its phone number sees the photos marked for the client (a
  // printer's proof, a carpenter's design), as the page shows them to approve.
  // A trade business only: repair's status page shows no photos.
  if (!authorised && photo.visibility === "CLIENT" && photo.job.org?.tradeKey && photo.job.org.tradeKey !== "repair") {
    const pass = (await cookies()).get(statusPassCookieName(photo.job.id))?.value;
    if (statusPassIsValid(photo.job.id, pass)) authorised = true;
  }

  if (!authorised) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const blob = await streamPrivateBlob(photo.storageKey || photo.url);
  if (!blob) return NextResponse.json({ error: "Unavailable" }, { status: 404 });

  return new NextResponse(blob.stream, {
    headers: {
      "content-type": photo.mimeType || blob.contentType,
      "cache-control": "private, max-age=300",
    },
  });
}
