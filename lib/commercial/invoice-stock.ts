import { defaultStockLocationId } from "@/lib/inventory/locations";
import { serialsComingBack } from "@/lib/inventory/serials";
import { moveStock } from "@/lib/inventory/stock";
import type { Db, TxClient } from "@/lib/prisma";
import { jobHistoryWrite } from "@/lib/audit/record";
import { invoiceTypeFor } from "@/lib/commercial/invoice-type";

/**
 * What an invoice does to stock (issue #24).
 *
 * An invoice line can name a part for two reasons: the invoice sold it off
 * the shelf (a goods invoice written or edited on the invoices pages), or it
 * only records what the line is for and what it cost (a converted quotation,
 * a repair job's lines). `InvoiceLine.stockTakenQty` says which: the base
 * units that line took from stock, zero when it took none. Voiding or editing
 * an invoice puts back exactly that, never a quantity inferred from the line.
 *
 * The only writer of that column, and the only place an invoice is voided, has
 * its lines replaced, or has a line matched to stock after it was raised.
 */

export type InvoiceLineInput = {
  /** A part sold from stock by this line, or null for a free-text line. */
  partId: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  taxAmount: number;
  lineTotal: number;
  /** The units sold, for a part that keeps serial numbers. */
  serials?: string[];
};

type Target = { orgId: string; invoiceId: string; invoiceNumber: string; userId: string };

/**
 * Write a goods invoice's lines and take their parts from stock. Each part
 * line snapshots its unit factor and cost and records what it took. Throws
 * `StockRefused` when there is not enough stock; let it roll the invoice back.
 */
export async function writeInvoiceLinesTakingStock(
  tx: TxClient,
  input: Target & {
    lines: InvoiceLineInput[];
    edited?: boolean;
    /** False writes the lines with their snapshots but leaves stock alone. */
    takeStock?: boolean;
  },
): Promise<void> {
  const takeStock = input.takeStock ?? true;
  const { orgId, invoiceId, invoiceNumber, userId, lines } = input;
  const partIds = [...new Set(lines.map((l) => l.partId).filter((id): id is string => Boolean(id)))];
  const parts = partIds.length
    ? await tx.part.findMany({ where: { orgId, id: { in: partIds } }, select: { id: true, saleUomFactor: true, unitCost: true, trackSerials: true } })
    : [];
  const partById = new Map(parts.map((p) => [p.id, p]));

  // Lines kept from before an edit already hold their stock.
  const before = (await tx.invoiceLine.findMany({ where: { orgId, invoiceId }, select: { id: true } })).map((line) => line.id);
  const takeByPart = new Map<string, { qty: number; description: string }>();
  await tx.invoiceLine.createMany({
    data: lines.map((line) => {
      // A part that is not this organisation's is written as a free-text line.
      const part = line.partId ? partById.get(line.partId) : undefined;
      const factor = part ? (part.saleUomFactor ?? 1) : null;
      const taken = part && takeStock ? Math.max(0, line.quantity * (factor ?? 1)) : 0;
      if (part && taken > 0 && !part.trackSerials) {
        const soFar = takeByPart.get(part.id);
        takeByPart.set(part.id, { qty: (soFar?.qty ?? 0) + taken, description: soFar?.description ?? line.description });
      }
      return {
        orgId,
        invoiceId,
        sourceType: part ? ("Part" as const) : ("Custom" as const),
        sourceId: part?.id ?? null,
        description: line.description,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discountAmount: line.discountAmount,
        taxAmount: line.taxAmount,
        lineTotal: line.lineTotal,
        saleUomFactor: factor,
        costAtSale: part ? (part.unitCost ?? null) : null,
        stockTakenQty: taken,
      };
    }),
  });

  // A part with serial numbers leaves line by line, so each unit is kept
  // against the line that sold it. Lines alike in every way are interchangeable.
  const tracked = takeStock ? lines.filter((line) => line.partId && partById.get(line.partId)?.trackSerials) : [];
  const written = tracked.length
    ? await tx.invoiceLine.findMany({
        where: { orgId, invoiceId, sourceId: { in: tracked.map((line) => line.partId as string) }, stockTakenQty: { gt: 0 }, id: { notIn: before } },
        select: { id: true, sourceId: true, quantity: true, description: true, stockTakenQty: true },
      })
    : [];
  for (const line of tracked) {
    const at = written.findIndex((row) => row.sourceId === line.partId && row.description === line.description && Math.abs(row.quantity - line.quantity) < 0.001);
    if (at < 0) continue;
    const [row] = written.splice(at, 1);
    await moveStock(tx, {
      orgId,
      partId: line.partId as string,
      change: -row.stockTakenQty,
      reason: input.edited ? `Invoice edited (${invoiceNumber}): line added` : `Invoice ${invoiceNumber}: ${line.description}`,
      userId,
      serials: line.serials,
      serialLink: { invoiceLineId: row.id },
    });
  }

  for (const [partId, take] of takeByPart) {
    await moveStock(tx, {
      orgId,
      partId,
      change: -take.qty,
      reason: input.edited ? `Invoice edited (${invoiceNumber}): line added` : `Invoice ${invoiceNumber}: ${take.description}`,
      userId,
    });
  }
}

/** Put back what the invoice's lines took, and record that they hold none now. */
async function returnStockTaken(tx: TxClient, target: Target, why: string, keep: string[] = []): Promise<void> {
  const { orgId, invoiceId, userId } = target;
  const lines = await tx.invoiceLine.findMany({
    where: { orgId, invoiceId, id: { notIn: keep }, stockTakenQty: { gt: 0 }, sourceId: { not: null } },
    select: { id: true, sourceId: true, stockTakenQty: true, description: true },
  });
  for (const line of lines) {
    // The part may have been removed from inventory since.
    const part = await tx.part.findFirst({ where: { id: line.sourceId as string, orgId }, select: { id: true } });
    if (part) {
      const match = await liveMatch(tx, orgId, line.id, part.id);
      await moveStock(tx, {
        orgId, partId: part.id, change: line.stockTakenQty, reason: `${why}: ${line.description}`, userId,
        locationId: match?.locationId, receiptCost: match?.boughtAt,
        serials: await serialsComingBack(tx, { orgId, partId: part.id, units: line.stockTakenQty, from: { invoiceLineIds: [line.id] } }),
      });
    }
  }
  if (lines.length) {
    await tx.invoiceLine.updateMany({ where: { orgId, id: { in: lines.map((l) => l.id) } }, data: { stockTakenQty: 0 } });
  }
}

export type VoidInvoiceResult =
  | { status: "VOIDED"; invoiceNumber: string }
  | { status: "ALREADY_VOID"; invoiceNumber: string }
  /** No such invoice in this organisation. */
  | { status: "NOT_FOUND" }
  /** Money has been collected: refund or delete the payments first. */
  | { status: "HAS_PAYMENTS" }
  /**
   * A credit note was issued against it, or its cost has counted: it stays
   * paid with its credit note, which already undoes it (owner 2026-12-08,
   * finding 48). Voiding would put the goods back twice and take the cost
   * out of a closed month.
   */
  | { status: "HAS_CREDIT_NOTES"; invoiceNumber: string };

/**
 * Void an invoice and put back the stock it took. The invoice row is locked,
 * so of two voids at once the second finds it already void and returns
 * nothing to stock.
 */
export async function voidInvoice(
  tx: TxClient,
  input: { orgId: string; invoiceId: string; userId: string },
): Promise<VoidInvoiceResult> {
  const { orgId, invoiceId, userId } = input;
  await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId} AND "orgId" = ${orgId} FOR UPDATE`;
  const invoice = await tx.invoice.findFirst({
    where: { id: invoiceId, orgId },
    select: { id: true, invoiceNumber: true, status: true, paidAmount: true, costOfGoodsAt: true, invoiceType: true, jobId: true, _count: { select: { creditNotes: true } } },
  });
  if (!invoice) return { status: "NOT_FOUND" };
  if (invoice.status === "VOID") await releaseVoidedInvoice(tx, { orgId, invoiceId, userId });
  if (invoice.status === "VOID") return { status: "ALREADY_VOID", invoiceNumber: invoice.invoiceNumber };
  // Voiding leaves payments and their ledger entries in place, so a paid void
  // invoice would strand received cash against a cancelled document.
  if ((invoice.paidAmount ?? 0) > 0.005) return { status: "HAS_PAYMENTS" };
  if (invoice._count.creditNotes > 0) return { status: "HAS_CREDIT_NOTES", invoiceNumber: invoice.invoiceNumber };
  // Once paid in full, a cost counted in that month: its stock lines, or a
  // repair job's parts. An invoice with neither counted no cost, so voiding
  // it after its payments were deleted takes nothing out of a closed month.
  if (invoice.costOfGoodsAt) {
    const costCounted =
      (invoice.invoiceType === "REPAIR" && invoice.jobId !== null) ||
      (await tx.invoiceLine.count({ where: { orgId, invoiceId, sourceType: "Part", sourceId: { not: null } } })) > 0;
    if (costCounted) return { status: "HAS_CREDIT_NOTES", invoiceNumber: invoice.invoiceNumber };
  }

  await tx.invoice.updateMany({ where: { id: invoice.id, orgId }, data: { status: "VOID" } });
  await returnStockTaken(tx, { orgId, invoiceId, invoiceNumber: invoice.invoiceNumber, userId }, `Invoice ${invoice.invoiceNumber} voided`);
  await releaseVoidedInvoice(tx, { orgId, invoiceId, userId });
  return { status: "VOIDED", invoiceNumber: invoice.invoiceNumber };
}

/**
 * A voided invoice lets go of what it was for (owner 2026-12-08), so the job
 * or quotation can be invoiced again under a new number:
 *
 * - a repair job's invoice is unlinked from the job (a job has one invoice),
 *   its notes keep which job it was, and the job's stamped number and issue
 *   date are cleared so the new invoice does not reuse the voided number;
 * - a quotation converted into it is no longer marked converted.
 *
 * Idempotent; only for an invoice already VOID.
 */
export async function releaseVoidedInvoice(
  tx: TxClient,
  input: { orgId: string; invoiceId: string; userId?: string | null },
): Promise<void> {
  const { orgId, invoiceId } = input;
  const invoice = await tx.invoice.findFirst({
    where: { id: invoiceId, orgId, status: "VOID" },
    select: { invoiceNumber: true, jobId: true, notes: true, job: { select: { jobNumber: true, invoiceNumber: true } } },
  });
  if (!invoice) return;
  if (invoice.jobId) {
    const note = `Voided invoice for job ${invoice.job?.jobNumber ?? invoice.jobId}.`;
    await tx.invoice.updateMany({
      where: { id: invoiceId, orgId },
      data: { jobId: null, notes: invoice.notes ? `${invoice.notes}\n${note}` : note },
    });
    if (invoice.job?.invoiceNumber === invoice.invoiceNumber) {
      await tx.job.updateMany({ where: { id: invoice.jobId, orgId }, data: { invoiceNumber: null, invoiceIssuedAt: null } });
    }
    if (input.userId) {
      await jobHistoryWrite(tx, {
        orgId,
        jobId: invoice.jobId,
        userId: input.userId,
        action: "INVOICE_VOIDED",
        detail: JSON.stringify({ invoiceNumber: invoice.invoiceNumber }),
      });
    }
  }
  await tx.quotation.updateMany({ where: { orgId, convertedToInvoiceId: invoiceId }, data: { convertedToInvoiceId: null } });
}

/**
 * Replace an invoice's lines: what the old lines took goes back to stock,
 * the new part lines take theirs. Throws `StockRefused` when the new lines
 * need more than is on hand after the return.
 *
 * A line matched to stock by hand keeps its match, its cost and its id while
 * its item and quantity stay the same. One whose goods were bought for it
 * cannot be changed past that (`MatchRefused`): its purchase is tied to it.
 */
export async function replaceInvoiceLines(tx: TxClient, input: Target & { lines: InvoiceLineInput[] }): Promise<void> {
  const takeStock = await invoiceMovesStock(tx, input.orgId, input.invoiceId);
  const { orgId, invoiceId } = input;
  const rest = [...input.lines];
  const kept: string[] = [];
  const old = await tx.invoiceLine.findMany({
    where: { orgId, invoiceId, stockTakenQty: { gt: 0 }, sourceId: { not: null } },
    select: { id: true, sourceId: true, quantity: true, description: true },
  });
  for (const line of old) {
    const match = await liveMatch(tx, orgId, line.id, line.sourceId as string);
    if (!match) continue;
    const at = rest.findIndex((l) => l.partId === line.sourceId && Math.abs(l.quantity - line.quantity) < 0.001);
    if (at < 0) {
      if (match.grnNumber) throw new MatchRefused(`"${line.description}" was added to inventory for this sale. Undo its match before you change its item or quantity.`);
      continue;
    }
    const [{ description, unitPrice, discountAmount, taxAmount, lineTotal }] = rest.splice(at, 1);
    await tx.invoiceLine.updateMany({ where: { id: line.id, orgId }, data: { description, unitPrice, discountAmount, taxAmount, lineTotal } });
    kept.push(line.id);
  }
  await returnStockTaken(tx, input, `Invoice edited (${input.invoiceNumber}): line removed`, kept);
  await tx.invoiceLine.deleteMany({ where: { orgId, invoiceId, id: { notIn: kept } } });
  await writeInvoiceLinesTakingStock(tx, { ...input, lines: rest, edited: true, takeStock });
}

/**
 * Whether editing this invoice moves stock. An invoice whose part lines took
 * none (a converted quotation, a repair job's invoice) stays that way when
 * its lines are edited; any other invoice is a goods invoice.
 */
export async function invoiceMovesStock(tx: Db | TxClient, orgId: string, invoiceId: string): Promise<boolean> {
  const partLines = await tx.invoiceLine.findMany({
    where: { orgId, invoiceId, sourceType: "Part", sourceId: { not: null } },
    select: { stockTakenQty: true },
  });
  return partLines.length === 0 || partLines.some((line) => line.stockTakenQty > 0);
}

/** Why a line was not matched, or its match not undone. `message` is fit to show to staff. */
export class MatchRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MatchRefused";
  }
}

const MATCHED = "matched to stock";
const MATCHED_NAMED_ITEM = "matched to stock, item already on the line";

/** Where to take the goods: undefined for the default location. */
async function locationHolding(tx: TxClient, orgId: string, partId: string, qty: number): Promise<string | undefined> {
  const standard = await defaultStockLocationId(tx, orgId);
  const active = await tx.stockLocation.findMany({ where: { orgId, isActive: true }, select: { id: true } });
  const rows = await tx.partLocationStock.findMany({
    where: { orgId, partId, qtyOnHand: { gte: qty }, locationId: { in: active.map((l) => l.id) } },
    select: { locationId: true },
    orderBy: { qtyOnHand: "desc" },
  });
  return (rows.find((r) => r.locationId === standard) ?? rows[0])?.locationId;
}

/** The stock movement that matched each of these lines; a line sold from stock when written has none. */
export async function matchMoves(db: Db | TxClient, orgId: string, lineIds: string[]) {
  if (!lineIds.length) return [];
  return db.partStockTransaction.findMany({
    where: { orgId, sourceId: { in: lineIds }, sourceType: null, type: "OUT", reason: { contains: MATCHED } },
    orderBy: { createdAt: "desc" },
    select: { sourceId: true, locationId: true, reason: true },
  });
}

/** Ends the reason of a match whose goods were bought for that line (lib/commercial/invoice-purchase.ts). */
export const receivedOn = (grnNumber: string) => `, received on ${grnNumber}`;
export const grnOfReason = (reason: string | null) => reason?.split(receivedOn(""))[1] ?? null;

type LiveMatch = {
  moveId: string;
  locationId: string | null;
  reason: string;
  /** The delivery the goods were bought on for this line, and their cost per base unit if known. */
  grnNumber: string | null;
  boughtAt: number | null;
};

/**
 * The hand match a line holds now, or null when it was sold from stock as it
 * was written. Goods bought for the line go back in at what they cost, so the
 * average, and a later reversal of their delivery, come out right.
 */
async function liveMatch(tx: TxClient, orgId: string, lineId: string, partId: string): Promise<LiveMatch | null> {
  const last = await tx.partStockTransaction.findFirst({
    where: { orgId, sourceId: lineId, sourceType: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, type: true, locationId: true, reason: true },
  });
  if (last?.type !== "OUT" || !last.reason?.includes(MATCHED)) return null;
  const grnNumber = grnOfReason(last.reason);
  const grn = grnNumber ? await tx.goodsReceived.findFirst({ where: { orgId, grnNumber }, select: { id: true } }) : null;
  const cameIn = grn
    ? await tx.partStockTransaction.findFirst({ where: { orgId, partId, sourceType: "GRN", sourceId: grn.id, type: "IN" }, select: { unitCost: true } })
    : null;
  return { moveId: last.id, locationId: last.locationId, reason: last.reason, grnNumber, boughtAt: cameIn?.unitCost ?? null };
}

/** The invoice lines still holding goods that came in on this delivery. */
export async function linesHoldingDelivery(tx: TxClient, orgId: string, grnNumber: string) {
  const moves = await tx.partStockTransaction.findMany({
    where: { orgId, type: "OUT", sourceType: null, sourceId: { not: null }, reason: { endsWith: receivedOn(grnNumber) } },
    select: { id: true, sourceId: true, partId: true },
  });
  const held: Array<{ lineId: string; moveId: string; partId: string; taken: number; invoiceNumber: string }> = [];
  for (const move of moves) {
    const line = await tx.invoiceLine.findFirst({
      where: { id: move.sourceId as string, orgId, sourceId: move.partId, stockTakenQty: { gt: 0 } },
      select: { id: true, stockTakenQty: true, invoice: { select: { invoiceNumber: true } } },
    });
    if (!line || (await liveMatch(tx, orgId, line.id, move.partId))?.moveId !== move.id) continue;
    held.push({ lineId: line.id, moveId: move.id, partId: move.partId, taken: line.stockTakenQty, invoiceNumber: line.invoice.invoiceNumber });
  }
  return held;
}

export type MatchTarget = { orgId: string; invoiceId: string; userId: string };

/** Lock the invoice and refuse one whose stock is settled some other way. */
export async function lockForMatch(tx: TxClient, { orgId, invoiceId }: MatchTarget) {
  await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId} AND "orgId" = ${orgId} FOR UPDATE`;
  const invoice = await tx.invoice.findFirst({
    where: { id: invoiceId, orgId },
    select: {
      id: true, invoiceNumber: true, invoiceType: true, status: true, jobId: true, subject: true, totalAmount: true, branchId: true, issuedAt: true, createdAt: true,
      _count: { select: { creditNotes: true, lines: true } },
    },
  });
  if (!invoice) throw new MatchRefused("Invoice not found.");
  if (invoice.status === "VOID") throw new MatchRefused("This invoice is void.");
  // A repair is costed from the parts fitted on its job.
  if (invoice.jobId || invoice.invoiceType === "REPAIR") throw new MatchRefused("Parts for a repair are added on the job.");
  // A credit note may already have put the goods back.
  if (invoice._count.creditNotes > 0) throw new MatchRefused("This invoice has a credit note, so its stock cannot be changed here.");
  return invoice;
}

/**
 * Match a line of an invoice already raised, paid or not, to the stock item it
 * sold: the goods leave stock and their cost is recorded on the line. They
 * leave the default location, or the one that has enough when it does not. The
 * prices, total, payments and receipts stay as they are.
 *
 * `lineId` null is for an invoice saved with a total and no lines: one line is
 * written for the whole total, so the total does not change.
 *
 * Throws `MatchRefused` or `StockRefused`; let either roll the transaction back.
 */
export async function matchInvoiceLineToStock(
  tx: TxClient,
  input: MatchTarget & {
    lineId: string | null;
    partId: string;
    /** The units sold, for an item that keeps serial numbers. */
    serials?: string[];
    /** Goods bought for this very line: where they came in, and what each base unit cost if known. */
    bought?: { grnNumber: string; locationId: string; baseCost: number | null };
  },
): Promise<{ invoiceNumber: string; partName: string; taken: number; lineId: string }> {
  const { orgId, invoiceId, userId, bought } = input;
  const invoice = await lockForMatch(tx, input);
  const part = await tx.part.findFirst({
    where: { id: input.partId, orgId, isActive: true },
    select: { id: true, name: true, saleUomFactor: true, unitCost: true },
  });
  if (!part) throw new MatchRefused("That item is not in your inventory.");

  let line: { id: string; quantity: number; sourceType: string | null; sourceId: string | null; saleUomFactor: number | null; costAtSale: number | null; stockTakenQty: number } | null;
  const select = { id: true, quantity: true, sourceType: true, sourceId: true, saleUomFactor: true, costAtSale: true, stockTakenQty: true } as const;
  if (input.lineId) {
    line = await tx.invoiceLine.findFirst({ where: { id: input.lineId, orgId, invoiceId }, select });
  } else {
    if (invoice._count.lines > 0) throw new MatchRefused("Choose the line to match.");
    line = await tx.invoiceLine.create({
      data: {
        orgId, invoiceId, sourceType: "Custom", description: invoice.subject?.trim() || part.name,
        quantity: 1, unitPrice: invoice.totalAmount, discountAmount: 0, taxAmount: 0, lineTotal: invoice.totalAmount,
      },
      select,
    });
  }
  if (!line) throw new MatchRefused("That line is no longer on the invoice.");
  if (line.stockTakenQty > 0) throw new MatchRefused("This line is already matched to stock.");

  // A line that already named this item keeps the unit and cost it was sold at.
  const samePart = line.sourceType === "Part" && line.sourceId === part.id;
  const factor = (samePart ? line.saleUomFactor : null) ?? part.saleUomFactor ?? 1;
  // Goods bought for this line cost what they cost, not the average; not known
  // yet stays empty until it is added to the purchase.
  const cost = bought
    ? bought.baseCost ?? (samePart ? line.costAtSale : null)
    : (samePart ? line.costAtSale : null) ?? part.unitCost ?? null;
  const taken = line.quantity * factor;
  if (!(taken > 0)) throw new MatchRefused("This line has no quantity to take from stock.");

  await moveStock(tx, {
    orgId,
    partId: part.id,
    change: -taken,
    locationId: bought ? bought.locationId : await locationHolding(tx, orgId, part.id, taken),
    // Read by unmatchInvoiceLine: which line this was, and what it named before.
    source: { id: line.id },
    serials: input.serials,
    serialLink: { invoiceLineId: line.id },
    reason: `Invoice ${invoice.invoiceNumber}: ${samePart ? MATCHED_NAMED_ITEM : MATCHED}${bought ? receivedOn(bought.grnNumber) : ""}`,
    userId,
  });
  await tx.invoiceLine.updateMany({
    where: { id: line.id, orgId },
    data: { sourceType: "Part", sourceId: part.id, saleUomFactor: factor, costAtSale: cost, stockTakenQty: taken },
  });
  await tx.invoice.updateMany({
    where: { id: invoiceId, orgId },
    data: { invoiceType: invoiceTypeFor({ current: invoice.invoiceType, sellsStock: true }) },
  });
  return { invoiceNumber: invoice.invoiceNumber, partName: part.name, taken, lineId: line.id };
}

/**
 * Undo a match: the goods go back where they came from and the line is as it
 * was before. Only for a line matched by hand: goods sold from stock when the
 * invoice was written come back by voiding it or on a credit note (finding 48).
 */
export async function unmatchInvoiceLine(
  tx: TxClient,
  input: MatchTarget & { lineId: string },
): Promise<{ invoiceNumber: string; description: string; returned: number }> {
  const { orgId, invoiceId, userId, lineId } = input;
  const invoice = await lockForMatch(tx, input);
  const line = await tx.invoiceLine.findFirst({
    where: { id: lineId, orgId, invoiceId },
    select: { id: true, description: true, sourceId: true, stockTakenQty: true },
  });
  if (!line?.sourceId || !(line.stockTakenQty > 0)) throw new MatchRefused("This line is not matched to stock.");
  const made = await liveMatch(tx, orgId, line.id, line.sourceId);
  if (!made) throw new MatchRefused("This line was sold from stock when the invoice was written. Use a credit note instead.");
  await moveStock(tx, { orgId, partId: line.sourceId, change: line.stockTakenQty, locationId: made.locationId, receiptCost: made.boughtAt, source: { id: line.id }, reason: `Invoice ${invoice.invoiceNumber}: match undone`, userId, serials: await serialsComingBack(tx, { orgId, partId: line.sourceId, units: line.stockTakenQty, from: { invoiceLineIds: [line.id] } }) });
  // A line that already named the item keeps it, with the cost it was sold at.
  const namedBefore = made.reason.includes(MATCHED_NAMED_ITEM);
  await tx.invoiceLine.updateMany({
    where: { id: line.id, orgId },
    data: namedBefore ? { stockTakenQty: 0 } : { sourceType: "Custom", sourceId: null, saleUomFactor: null, costAtSale: null, stockTakenQty: 0 },
  });
  // The type is left as it is: goods no longer tied to stock are still goods.
  return { invoiceNumber: invoice.invoiceNumber, description: line.description, returned: line.stockTakenQty };
}
