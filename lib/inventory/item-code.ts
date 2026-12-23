import type { Db, TxClient } from "@/lib/prisma";
import { cleanSerial } from "@/lib/inventory/serials";

/**
 * Finding an item by a scanned or typed code (ADR-015): its barcode, then its
 * pack's barcode, then its SKU, then the serial number of a unit in stock.
 */
export type CodeMatch = {
  partId: string;
  /** The pack was scanned, not one unit. */
  pack: boolean;
  /** One particular unit was scanned. */
  serial: string | null;
};

export const BARCODE_MAX_LENGTH = 64;

/** A code as it is kept: scanners add spaces and line ends, never part of it. */
export function cleanCode(value: string | null | undefined): string {
  return String(value ?? "").replace(/\s+/g, "").slice(0, BARCODE_MAX_LENGTH);
}

export async function findItemByCode(
  db: Db | TxClient,
  orgId: string,
  raw: string,
  options: { /** Prefer a serial at this location. */ locationId?: string | null } = {},
): Promise<CodeMatch | null> {
  const code = cleanCode(raw);
  if (!code) return null;
  const active = { orgId, isActive: true };
  const byBarcode = await db.part.findFirst({ where: { ...active, barcode: code }, select: { id: true } });
  if (byBarcode) return { partId: byBarcode.id, pack: false, serial: null };
  const byPack = await db.part.findFirst({ where: { ...active, packBarcode: code, packSize: { gt: 1 } }, select: { id: true } });
  if (byPack) return { partId: byPack.id, pack: true, serial: null };
  const bySku = await db.part.findFirst({ where: { ...active, sku: { equals: raw.trim(), mode: "insensitive" } }, select: { id: true } });
  if (bySku) return { partId: bySku.id, pack: false, serial: null };
  const units = await db.itemSerial.findMany({
    where: { orgId, serial: cleanSerial(raw), status: "IN_STOCK", part: { isActive: true, trackSerials: true } },
    select: { partId: true, serial: true, locationId: true },
    take: 5,
  });
  const unit = units.find((u) => u.locationId === options.locationId) ?? units[0];
  // Two different items can carry the same number; a guess would sell the wrong one.
  if (!unit || units.some((u) => u.partId !== unit.partId)) return null;
  return { partId: unit.partId, pack: false, serial: unit.serial };
}

/** Why these codes cannot be used, or null. A code names one thing in the business. */
export async function codeTaken(
  db: Db | TxClient,
  orgId: string,
  codes: { barcode?: string | null; packBarcode?: string | null },
  exceptPartId?: string,
): Promise<string | null> {
  const barcode = cleanCode(codes.barcode);
  const packBarcode = cleanCode(codes.packBarcode);
  if (barcode && barcode === packBarcode) return "The item and its pack need different barcodes.";
  const wanted = [barcode, packBarcode].filter(Boolean);
  if (!wanted.length) return null;
  const clash = await db.part.findFirst({
    where: { orgId, ...(exceptPartId ? { id: { not: exceptPartId } } : {}), OR: [{ barcode: { in: wanted } }, { packBarcode: { in: wanted } }] },
    select: { name: true },
  });
  return clash ? `That barcode is already on ${clash.name}.` : null;
}
