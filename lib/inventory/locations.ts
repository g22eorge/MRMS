import { branchForNewRecord } from "@/lib/branches/scope";
import type { Db, TxClient } from "@/lib/prisma";

/**
 * An organisation's default stock location (ADR-008): where a stock movement
 * happens when it names no location. Exactly one active location per
 * organisation carries `isDefault`; this module is the only writer of it.
 */

type Reader = Db | TxClient;

/** The default location, or null when the organisation has no active location. */
export async function defaultStockLocationId(db: Reader, orgId: string): Promise<string | null> {
  const flagged = await db.stockLocation.findFirst({
    where: { orgId, isActive: true, isDefault: true },
    select: { id: true },
  });
  if (flagged) return flagged.id;
  const oldest = await db.stockLocation.findFirst({
    where: { orgId, isActive: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  return oldest?.id ?? null;
}

/**
 * The default location, made if need be: the oldest active location is
 * flagged, and an organisation with none gets a "Main store".
 */
export async function ensureDefaultStockLocation(tx: TxClient, orgId: string): Promise<string> {
  const flagged = await tx.stockLocation.findFirst({
    where: { orgId, isActive: true, isDefault: true },
    select: { id: true },
  });
  if (flagged) return flagged.id;
  const oldest = await tx.stockLocation.findFirst({
    where: { orgId, isActive: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  if (oldest) {
    await setDefaultStockLocation(tx, orgId, oldest.id);
    return oldest.id;
  }
  const created = await tx.stockLocation.create({
    // Made by no one in particular, so it goes on the main branch (ADR-012).
    data: { orgId, name: "Main store", branchId: await branchForNewRecord(tx, orgId, null), isActive: true, isDefault: true },
    select: { id: true },
  });
  return created.id;
}

/** Make an active location the default. False when it is not one of the organisation's active locations. */
export async function setDefaultStockLocation(tx: TxClient, orgId: string, locationId: string): Promise<boolean> {
  const location = await tx.stockLocation.findFirst({ where: { id: locationId, orgId, isActive: true }, select: { id: true } });
  if (!location) return false;
  await tx.stockLocation.updateMany({ where: { orgId, isDefault: true, id: { not: locationId } }, data: { isDefault: false } });
  await tx.stockLocation.updateMany({ where: { id: locationId, orgId }, data: { isDefault: true } });
  return true;
}
