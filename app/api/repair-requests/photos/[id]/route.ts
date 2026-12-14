import { NextRequest, NextResponse } from "next/server";

import { streamPrivateBlob } from "@/lib/blob-storage";
import { branchWhere } from "@/lib/branches/scope";
import { getOrgModules } from "@/lib/module-access";
import { canOpenPage } from "@/lib/nav/page-access";
import { getOrgSessionOptional } from "@/lib/org-context";
import { prisma } from "@/lib/prisma";

/** A photo on a repair request, for staff who may open that request in Intake. Nobody else. */
export async function GET(_request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { user, orgId } = await getOrgSessionOptional();
  if (!user || !orgId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canOpenPage("/intake", user) || !(await getOrgModules(orgId)).has("JOBS")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await ctx.params;
  const photo = await prisma.repairRequestPhoto.findFirst({
    where: { id, orgId, request: { orgId, ...branchWhere(user) } },
    select: { url: true, storageKey: true, mimeType: true },
  });
  const blob = photo ? await streamPrivateBlob(photo.storageKey || photo.url) : null;
  if (!photo || !blob) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return new NextResponse(blob.stream, {
    headers: {
      "content-type": photo.mimeType || blob.contentType,
      "cache-control": "private, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}
