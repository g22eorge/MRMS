import { NextRequest, NextResponse } from "next/server";

import { findSellingLocation } from "@/lib/inventory/locations";
import { requireOrgSession } from "@/lib/org-context";
import { prisma } from "@/lib/prisma";

/** The serial numbers of one item in stock at a location, to choose from when units leave. */
export async function GET(req: NextRequest) {
  const { user, orgId } = await requireOrgSession();
  if (user.role === "TECHNICIAN_EXTERNAL") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const partId = req.nextUrl.searchParams.get("partId") ?? "";
  const locationId = req.nextUrl.searchParams.get("locationId") || (await findSellingLocation(prisma, orgId, null));
  if (!partId || !locationId) return NextResponse.json({ serials: [] });
  const rows = await prisma.itemSerial.findMany({
    where: { orgId, partId, locationId, status: "IN_STOCK" },
    orderBy: [{ receivedAt: "asc" }, { serial: "asc" }],
    take: 200,
    select: { serial: true },
  });
  return NextResponse.json({ serials: rows.map((r) => r.serial) });
}
