import type { ItemSerialStatus } from "@prisma/client";

import { cleanSerial } from "@/lib/inventory/serial-text";
import type { Db, TxClient } from "@/lib/prisma";

/**
 * Serial numbers of stock items (ADR-015): one `ItemSerial` per unit of an
 * item marked `trackSerials`. This module and `moveStock`, which calls it,
 * are the only writers.
 *
 * One rule holds at every location: the serials in stock there never exceed
 * the stock on hand there. So units may arrive before their serials are typed,
 * but once every unit has one, none may leave without being named.
 */

export type SerialRefusal = "SERIALS_NEEDED" | "SERIAL_NOT_HERE" | "SERIAL_IN_STOCK" | "TOO_MANY_SERIALS";

/** Message fit to show to staff; `moveStock` turns it into its own refusal. */
export class SerialRefused extends Error {
  constructor(
    message: string,
    public readonly code: SerialRefusal,
  ) {
    super(message);
    this.name = "SerialRefused";
  }
}

export { cleanSerial, parseSerials } from "@/lib/inventory/serial-text";

/** What took a unit out. At most one is set. */
export type SerialLink = { saleItemId?: string | null; invoiceLineId?: string | null; jobId?: string | null; transferId?: string | null };

type At = { orgId: string; partId: string; partName: string; locationId: string };

const NO_LINK = { saleItemId: null, invoiceLineId: null, jobId: null, transferId: null };

/** Units leave: name them out, and refuse if a unit with a serial left unnamed. */
export async function serialsOut(
  tx: TxClient,
  at: At,
  input: { units: number; left: number; serials: string[]; status: ItemSerialStatus; link: SerialLink },
): Promise<void> {
  const serials = [...new Set(input.serials.map(cleanSerial).filter(Boolean))];
  if (serials.length > input.units) {
    throw new SerialRefused(`${serials.length} serial numbers were given for ${input.units} of ${at.partName}.`, "TOO_MANY_SERIALS");
  }
  for (const serial of serials) {
    const taken = await tx.itemSerial.updateMany({
      where: { orgId: at.orgId, partId: at.partId, serial, status: "IN_STOCK", locationId: at.locationId },
      data: { ...NO_LINK, ...input.link, status: input.status, locationId: null, outAt: new Date() },
    });
    if (!taken.count) throw new SerialRefused(`Serial number ${serial} of ${at.partName} is not in stock here.`, "SERIAL_NOT_HERE");
  }
  const recorded = await tx.itemSerial.count({ where: { orgId: at.orgId, partId: at.partId, locationId: at.locationId, status: "IN_STOCK" } });
  if (recorded > input.left + 1e-9) {
    throw new SerialRefused(`Choose the serial numbers of ${at.partName} first.`, "SERIALS_NEEDED");
  }
}

/** Units arrive with these serials. One seen before comes back into stock. */
export async function serialsIn(
  tx: TxClient,
  at: At,
  input: { units: number; serials: string[]; grnId?: string | null; userId?: string | null },
): Promise<void> {
  const serials = [...new Set(input.serials.map(cleanSerial).filter(Boolean))];
  if (serials.length > input.units) {
    throw new SerialRefused(`${serials.length} serial numbers were given for ${input.units} of ${at.partName}.`, "TOO_MANY_SERIALS");
  }
  for (const serial of serials) {
    const known = await tx.itemSerial.findUnique({
      where: { orgId_partId_serial: { orgId: at.orgId, partId: at.partId, serial } },
      select: { id: true, status: true },
    });
    if (known?.status === "IN_STOCK") {
      throw new SerialRefused(`Serial number ${serial} of ${at.partName} is already in stock.`, "SERIAL_IN_STOCK");
    }
    if (known) {
      await tx.itemSerial.updateMany({
        where: { id: known.id, orgId: at.orgId },
        data: { ...NO_LINK, status: "IN_STOCK", locationId: at.locationId, outAt: null, ...(input.grnId ? { grnId: input.grnId } : {}) },
      });
    } else {
      await tx.itemSerial.create({
        data: {
          orgId: at.orgId, partId: at.partId, serial, locationId: at.locationId,
          grnId: input.grnId ?? null, createdById: input.userId ?? null,
        },
      });
    }
  }
}

/**
 * Type in serials for units already on the shelf. No stock moves, so there
 * must be units there without one.
 */
export async function recordSerials(
  tx: TxClient,
  input: { orgId: string; partId: string; locationId: string; serials: string[]; userId?: string | null },
): Promise<number> {
  const { orgId, partId, locationId } = input;
  // The part's row is locked, as every stock movement locks it.
  await tx.$queryRaw`SELECT id FROM "Part" WHERE id = ${partId} AND "orgId" = ${orgId} FOR UPDATE`;
  const [part, here, recorded] = await Promise.all([
    tx.part.findFirst({ where: { id: partId, orgId, trackSerials: true }, select: { name: true } }),
    tx.partLocationStock.findFirst({ where: { orgId, partId, locationId }, select: { qtyOnHand: true } }),
    tx.itemSerial.count({ where: { orgId, partId, locationId, status: "IN_STOCK" } }),
  ]);
  if (!part) throw new SerialRefused("That item does not keep serial numbers.", "SERIAL_NOT_HERE");
  const room = Math.max(0, Math.floor((here?.qtyOnHand ?? 0) - recorded + 1e-9));
  const serials = [...new Set(input.serials.map(cleanSerial).filter(Boolean))];
  if (serials.length > room) {
    throw new SerialRefused(
      room === 0 ? `Every ${part.name} here already has a serial number.` : `Only ${room} of ${part.name} here ${room === 1 ? "has" : "have"} no serial number.`,
      "TOO_MANY_SERIALS",
    );
  }
  await serialsIn(tx, { orgId, partId, partName: part.name, locationId }, { units: room, serials, userId: input.userId });
  return serials.length;
}

/** Take back a serial typed by mistake. The unit stays in stock without one. */
export async function forgetSerial(tx: TxClient, input: { orgId: string; partId: string; serialId: string }): Promise<string | null> {
  const row = await tx.itemSerial.findFirst({
    where: { id: input.serialId, orgId: input.orgId, partId: input.partId, status: "IN_STOCK" },
    select: { id: true, serial: true },
  });
  if (!row) return null;
  await tx.itemSerial.deleteMany({ where: { id: row.id, orgId: input.orgId, status: "IN_STOCK" } });
  return row.serial;
}

/**
 * The serials that went out on these sale or invoice lines or this transfer,
 * when all of them are coming back. Fewer units back than serials out: which
 * ones is not known here, so none are named and staff type them in on the
 * item's page.
 */
export async function serialsComingBack(
  db: Db | TxClient,
  input: { orgId: string; partId: string; units: number; from: { saleItemIds?: string[]; invoiceLineIds?: string[]; transferId?: string } },
): Promise<string[]> {
  const { saleItemIds, invoiceLineIds, transferId } = input.from;
  const source = saleItemIds?.length
    ? { saleItemId: { in: saleItemIds } }
    : invoiceLineIds?.length
      ? { invoiceLineId: { in: invoiceLineIds } }
      : transferId
        ? { transferId }
        : null;
  if (!source) return [];
  const rows = await db.itemSerial.findMany({
    where: { orgId: input.orgId, partId: input.partId, status: { not: "IN_STOCK" }, ...source },
    select: { serial: true },
  });
  return rows.length <= input.units + 1e-9 ? rows.map((r) => r.serial) : [];
}
