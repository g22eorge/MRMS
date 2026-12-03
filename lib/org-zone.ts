import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { DEFAULT_ZONE, zoneOrDefault } from "@/lib/zoned-time";

/**
 * The time zone an organisation keeps its day by, for code that has an `orgId`
 * but not the session (`requireOrgSession` already returns `org.timezone`).
 * One query per request however many sections ask.
 */
export const loadOrgZone = cache(async (orgId: string | null | undefined): Promise<string> => {
  if (!orgId) return DEFAULT_ZONE;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true } }).catch(() => null);
  return zoneOrDefault(org?.timezone);
});
