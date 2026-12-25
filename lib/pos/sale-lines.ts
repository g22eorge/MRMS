import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { isBelowCost } from "@/lib/commercial/margin-guard";
import { formatMoney } from "@/lib/currency";
import { repriceLine, unitPriceFor } from "@/lib/inventory/item-price";
import { sellingLocationFor } from "@/lib/inventory/locations";
import { serialsComingBack } from "@/lib/inventory/serials";
import { moveStock, StockRefused, type StockMove } from "@/lib/inventory/stock";
import { recalcSaleTotals } from "@/lib/pos/sale-totals";
import type { TxClient } from "@/lib/prisma";

/**
 * The lines of an open till sale (ADR-015): what goes on, what it costs, where
 * its stock comes from and which units it takes. The sale page and scanning
 * both use these, so a scanned item and a picked one follow the same rules.
 *
 * Stock leaves when the line is added and goes back when it is removed.
 */

/** Fit to show at the till. Let it leave the transaction so nothing is half done. */
export class SaleRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SaleRefused";
  }
}

type Who = {
  orgId: string; userId: string; saleId: string; baseCurrency: string;
  /** They may only sell an item at its own price (ADR-016). */
  ownPricesOnly?: boolean;
  /** They may not see what an item cost (ADR-016). */
  hidesCosts?: boolean;
};

const PART = {
  id: true, name: true, sellingPrice: true, unitCost: true, saleUomFactor: true,
  wholesalePrice: true, wholesaleMinQty: true, packName: true, packSize: true, trackSerials: true,
} as const;

/** Lock the sale and check it is still open. One change at a time (finding 56). */
async function openSale(tx: TxClient, who: Who) {
  await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${who.saleId} AND "orgId" = ${who.orgId} FOR UPDATE`;
  const sale = await tx.sale.findFirst({
    where: { id: who.saleId, orgId: who.orgId },
    select: { id: true, status: true, branchId: true, creditAt: true, client: { select: { wholesale: true } } },
  });
  if (!sale || sale.status !== "OPEN") throw new SaleRefused("This sale is no longer open.");
  // Its total was checked against the client's credit limit as it stood.
  if (sale.creditAt) throw new SaleRefused("This sale is on credit. Cancel the credit before changing it.");
  return { ...sale, wholesaleClient: Boolean(sale.client?.wholesale) };
}

async function move(tx: TxClient, saleId: string, change: StockMove): Promise<void> {
  await moveStock(tx, { ...change, saleId }).catch((error) => {
    if (error instanceof StockRefused) throw new SaleRefused(error.message);
    throw error;
  });
}

const perUnit = (part: { saleUomFactor: number | null }) => (part.saleUomFactor && part.saleUomFactor > 0 ? part.saleUomFactor : 1);
/** Selling units in one of what the line counts: 24 on a carton line, else 1. */
const packOf = (line: { saleUomFactor: number | null }, part: { saleUomFactor: number | null }) =>
  Math.max(1, Math.round(((line.saleUomFactor ?? perUnit(part)) / perUnit(part)) * 1000) / 1000);

async function unitsOnSale(tx: TxClient, saleId: string, part: { id: string; saleUomFactor: number | null }, exceptLineId?: string): Promise<number> {
  const lines = await tx.saleItem.findMany({
    where: { saleId, partId: part.id, ...(exceptLineId ? { id: { not: exceptLineId } } : {}) },
    select: { quantity: true, saleUomFactor: true },
  });
  return lines.reduce((sum, line) => sum + line.quantity * packOf(line, part), 0);
}

function refuseLowPrice(who: Who, part: { name: string; unitCost: number | null }, line: { unitPrice: number; lowest: number | null; factor: number }) {
  if (who.ownPricesOnly && line.lowest != null && Math.abs(line.unitPrice - line.lowest) >= 0.005) {
    throw new SaleRefused(`${part.name} sells at ${formatMoney(line.lowest, who.baseCurrency)}. You are not allowed to change prices.`);
  }
  if (line.lowest != null && line.unitPrice < line.lowest - 0.005) {
    throw new SaleRefused(`${part.name} cannot be sold below its minimum of ${formatMoney(line.lowest, who.baseCurrency)}.`);
  }
  if (isBelowCost({ unitPrice: line.unitPrice, unitCost: part.unitCost, saleUomFactor: line.factor })) {
    throw new SaleRefused(`${part.name} cannot be sold below its cost.`);
  }
}

export type AddToSale =
  | {
      partId: string;
      quantity: number;
      /** By the pack: quantity counts packs. */
      pack?: boolean;
      /** The price typed for one (or one pack). Null: the item's own. */
      unitPrice?: number | null;
      serials?: string[];
    }
  | { partId: null; description: string; quantity: number; unitPrice: number };

/** Put something on the sale. A second scan of the same item adds to its line. */
export async function addToSale(tx: TxClient, who: Who, item: AddToSale): Promise<{ lineId: string; description: string }> {
  const sale = await openSale(tx, who);
  if (!Number.isInteger(item.quantity) || item.quantity <= 0) throw new SaleRefused("Quantity must be a whole number.");

  if (item.partId === null) {
    const line = await tx.saleItem.create({
      data: { saleId: sale.id, description: item.description, quantity: item.quantity, unitPrice: item.unitPrice, lineTotal: item.unitPrice * item.quantity, saleUomFactor: 1 },
      select: { id: true },
    });
    await recalcSaleTotals(tx, sale.id, who.orgId);
    return { lineId: line.id, description: item.description };
  }

  const part = await tx.part.findFirst({ where: { id: item.partId, orgId: who.orgId, isActive: true }, select: PART });
  if (!part) throw new SaleRefused("That product was not found or is inactive.");
  if (item.pack && !(part.packSize && part.packSize > 1)) throw new SaleRefused(`${part.name} is not sold by the pack.`);
  const pack = item.pack ? (part.packSize as number) : 1;
  const packName = item.pack ? part.packName || "Pack" : null;
  const factor = perUnit(part) * pack;
  const description = packName ? `${part.name}, ${packName.toLowerCase()} of ${pack}` : part.name;
  const locationId = await sellingLocationFor(tx, who.orgId, sale.branchId);

  const units = (await unitsOnSale(tx, sale.id, part)) + item.quantity * pack;
  const own = unitPriceFor(part, { wholesaleClient: sale.wholesaleClient, units });
  const lowest = own == null ? null : own * pack;
  if (who.hidesCosts && item.unitPrice == null && lowest == null) throw new SaleRefused(`${part.name} has no price. Type one.`);
  const unitPrice = item.unitPrice ?? lowest ?? (part.unitCost ?? 0) * factor;
  refuseLowPrice(who, part, { unitPrice, lowest, factor });

  const same = await tx.saleItem.findFirst({
    where: { saleId: sale.id, partId: part.id, saleUomFactor: factor, locationId, description },
    select: { id: true, quantity: true, unitPrice: true },
  });
  const joins = same && (item.unitPrice == null || Math.abs(item.unitPrice - same.unitPrice) < 0.005) ? same : null;
  const lineId = joins
    ? joins.id
    : (await tx.saleItem.create({
        data: {
          saleId: sale.id, partId: part.id, description, quantity: item.quantity, unitPrice, lineTotal: unitPrice * item.quantity,
          saleUomFactor: factor, costAtSale: part.unitCost ?? null, locationId, packName,
        },
        select: { id: true },
      })).id;
  if (joins) {
    const quantity = joins.quantity + item.quantity;
    await tx.saleItem.update({ where: { id: joins.id }, data: { quantity, lineTotal: quantity * joins.unitPrice } });
  }
  await move(tx, sale.id, {
    orgId: who.orgId, partId: part.id, change: -item.quantity * factor, locationId, userId: who.userId,
    serials: item.serials, serialLink: { saleItemId: lineId }, reason: `POS sale item (${description})`,
  });
  await repriceSale(tx, who);
  return { lineId, description };
}

/** Change a line's words, quantity or price. */
export async function changeSaleLine(
  tx: TxClient,
  who: Who,
  input: { lineId: string; description: string; quantity: number; unitPrice: number },
): Promise<void> {
  const sale = await openSale(tx, who);
  const line = await tx.saleItem.findFirst({
    where: { id: input.lineId, saleId: sale.id },
    select: { id: true, partId: true, quantity: true, unitPrice: true, saleUomFactor: true, locationId: true, _count: { select: { serials: true } } },
  });
  if (!line) return;
  const part = line.partId ? await tx.part.findFirst({ where: { id: line.partId, orgId: who.orgId }, select: PART }) : null;

  // A price left as it was follows the quantity (wholesale from 12); one typed
  // now is held to the lowest price for the new quantity.
  const priceTyped = Math.abs(input.unitPrice - line.unitPrice) >= 0.005;
  if (part && priceTyped) {
    const pack = packOf(line, part);
    const units = (await unitsOnSale(tx, sale.id, part, line.id)) + input.quantity * pack;
    const own = unitPriceFor(part, { wholesaleClient: sale.wholesaleClient, units });
    refuseLowPrice(who, part, { unitPrice: input.unitPrice, lowest: own == null ? null : own * pack, factor: line.saleUomFactor ?? 1 });
  }

  if (!part && who.ownPricesOnly && input.unitPrice < line.unitPrice - 0.005) {
    throw new SaleRefused("You are not allowed to lower a price.");
  }

  const more = input.quantity - line.quantity;
  if (part && more !== 0) {
    if (more < 0 && line._count.serials > 0) {
      throw new SaleRefused(`Remove ${part.name} from the sale and add the units again by serial number.`);
    }
    await move(tx, sale.id, {
      orgId: who.orgId, partId: part.id, change: -more * (line.saleUomFactor ?? 1), locationId: line.locationId, userId: who.userId,
      reason: `POS sale item updated (${input.description})`,
    });
  }
  await tx.saleItem.update({
    where: { id: line.id },
    data: { description: input.description, quantity: input.quantity, unitPrice: input.unitPrice, lineTotal: input.quantity * input.unitPrice },
  });
  await repriceSale(tx, who);
}

/** Take a line off; its stock and serial numbers go back where they came from. */
export async function removeSaleLine(tx: TxClient, who: Who, lineId: string): Promise<void> {
  const sale = await openSale(tx, who);
  const line = await tx.saleItem.findFirst({ where: { id: lineId, saleId: sale.id }, select: LINE_BACK });
  if (!line) return;
  await putLineBack(tx, who, line, `POS sale item deleted (${line.description})`, true);
  await tx.saleItem.delete({ where: { id: line.id } });
  await repriceSale(tx, who);
}

const LINE_BACK = { id: true, partId: true, quantity: true, description: true, saleUomFactor: true, locationId: true } as const;

async function putLineBack(
  tx: TxClient,
  who: Who,
  line: { id: string; partId: string | null; quantity: number; description: string; saleUomFactor: number | null; locationId: string | null },
  reason: string,
  keepSale: boolean,
): Promise<void> {
  const units = Math.abs(line.quantity) * (line.saleUomFactor ?? 1);
  // The item may have been removed from inventory since.
  const part = line.partId ? await tx.part.findFirst({ where: { id: line.partId, orgId: who.orgId }, select: { id: true } }) : null;
  if (!part || units <= 0) return;
  const back: StockMove = {
    orgId: who.orgId, partId: part.id, change: units, locationId: line.locationId, userId: who.userId, reason,
    serials: await serialsComingBack(tx, { orgId: who.orgId, partId: part.id, units, from: { saleItemIds: [line.id] } }),
  };
  if (keepSale) await move(tx, who.saleId, back);
  else await moveStock(tx, back);
}

/** Delete an open sale nobody has paid for: every line goes back first. */
export async function deleteOpenSale(tx: TxClient, who: Who): Promise<void> {
  await openSale(tx, who);
  const lines = await tx.saleItem.findMany({ where: { saleId: who.saleId, sale: { orgId: who.orgId } }, select: LINE_BACK });
  // Not tied to the sale: its row is deleted just below.
  for (const line of lines) await putLineBack(tx, who, line, `POS sale deleted (${line.description})`, false);
  await tx.sale.deleteMany({ where: { id: who.saleId, orgId: who.orgId } });
}

/** Name the client, or none. Their wholesale price applies at once. */
export async function setSaleClient(tx: TxClient, who: Who, clientId: string | null): Promise<void> {
  await openSale(tx, who);
  if (clientId) {
    const client = await tx.client.findFirst({ where: { id: clientId, orgId: who.orgId }, select: { id: true } });
    if (!client) throw new SaleRefused("That client could not be found.");
  }
  await tx.sale.updateMany({ where: { id: who.saleId, orgId: who.orgId }, data: { clientId } });
  await repriceSale(tx, who);
}

/** Paid for and kept: its client can still be named, but its prices are settled. */
export const isPaidSale = (sale: { status: string; invoicedAt: Date | null }): boolean =>
  (sale.status === "PAID" || sale.status === "PARTIALLY_RETURNED") && !sale.invoicedAt;

/**
 * Name the client on a sale already paid for. Nothing is repriced. Only someone
 * who may refund can change or remove a client once there is one. Returns what
 * changed, for the audit log, or null.
 */
export async function setPaidSaleClient(tx: TxClient, who: Who, clientId: string | null, mayReplace: boolean): Promise<string | null> {
  await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${who.saleId} AND "orgId" = ${who.orgId} FOR UPDATE`;
  const sale = await tx.sale.findFirst({ where: { id: who.saleId, orgId: who.orgId }, select: {
    status: true, invoicedAt: true, clientId: true, client: { select: { fullName: true } },
    totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
  } });
  // A part-returned sale can owe again once its payment is removed: that debt stays where it is.
  if (!sale || !isPaidSale(sale) || documentOwed(sale, who.baseCurrency).doc.owed > 0) throw new SaleRefused("The client on this sale can no longer be changed.");
  if (sale.clientId === clientId) return null;
  if (sale.clientId && !mayReplace) throw new SaleRefused("This sale already has a client.");
  const client = clientId ? await tx.client.findFirst({ where: { id: clientId, orgId: who.orgId }, select: { fullName: true } }) : null;
  if (clientId && !client) throw new SaleRefused("That client could not be found.");
  await tx.sale.updateMany({ where: { id: who.saleId, orgId: who.orgId }, data: { clientId } });
  // Its receipts are the client's too.
  await tx.receipt.updateMany({ where: { orgId: who.orgId, saleId: who.saleId }, data: { clientId } });
  return `Client on a paid POS sale changed from ${sale.client?.fullName ?? "none"} to ${client?.fullName ?? "none"}`;
}

/** Every stock line at the price its client and quantity call for, then the totals. */
async function repriceSale(tx: TxClient, who: Who): Promise<void> {
  const sale = await tx.sale.findFirst({ where: { id: who.saleId, orgId: who.orgId }, select: { client: { select: { wholesale: true } } } });
  const lines = await tx.saleItem.findMany({
    where: { saleId: who.saleId, partId: { not: null } },
    select: { id: true, quantity: true, unitPrice: true, saleUomFactor: true, part: { select: PART } },
  });
  const units = new Map<string, number>();
  for (const line of lines) if (line.part) units.set(line.part.id, (units.get(line.part.id) ?? 0) + line.quantity * packOf(line, line.part));
  for (const line of lines) {
    if (!line.part) continue;
    const packSize = packOf(line, line.part);
    const unitPrice = repriceLine(line.part, { unitPrice: line.unitPrice, packSize }, { wholesaleClient: Boolean(sale?.client?.wholesale), units: units.get(line.part.id) ?? 0 });
    if (Math.abs(unitPrice - line.unitPrice) < 0.005) continue;
    refuseLowPrice(who, line.part, { unitPrice, lowest: null, factor: line.saleUomFactor ?? 1 });
    await tx.saleItem.update({ where: { id: line.id }, data: { unitPrice, lineTotal: unitPrice * line.quantity } });
  }
  await recalcSaleTotals(tx, who.saleId, who.orgId);
}
