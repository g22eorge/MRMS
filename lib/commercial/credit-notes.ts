import { branchForNewRecord } from "@/lib/branches/scope";
import { creditValueForReturn } from "@/lib/commercial/credit-note-parent";
import { creditedSoFar, loadCreditNoteSource } from "@/lib/commercial/credit-note-source";
import { nextDocumentNumber } from "@/lib/commercial/document-workflow";
import { syncInvoicePaymentState, syncSalePaymentState } from "@/lib/commercial/payment-sync";
import { normalizeCurrency, roundMoney } from "@/lib/currency";
import { findRecentDuplicate } from "@/lib/dedup";
import { serialsComingBack } from "@/lib/inventory/serials";
import { moveStock } from "@/lib/inventory/stock";
import type { TxClient } from "@/lib/prisma";

/**
 * Credit notes (issue #28). The only writer of CreditNote rows and the only
 * place returned items go back into stock: the credit notes page, "return and
 * refund now" and the till all come here.
 *
 * One valuation everywhere (owner, 2026-12-03): a return is worth its share of
 * what the customer was actually billed, so it carries the document's
 * discount and tax, on a sale and on an invoice alike.
 */

export type CreditNoteSourceRef = { kind: "sale" | "invoice"; id: string };

export type IssueCreditNoteResult =
  | {
      status: "ISSUED";
      creditNoteId: string;
      creditNoteNumber: string;
      totalAmount: number;
      currency: string;
      /** The parent's own number, for messages. */
      parentReference: string;
    }
  /** The same credit note landed seconds ago: a double submission. */
  | { status: "DUPLICATE"; creditNoteId: string; creditNoteNumber: string }
  /** No such sale or invoice in this organisation, or none of the picked lines are on it. */
  | { status: "NOT_FOUND" }
  /** Nothing has been paid on it, so there is nothing to credit back. */
  | { status: "NOT_SETTLED"; parentReference: string }
  /** More units than the line sold. */
  | { status: "QUANTITY_OVER"; description: string; sold: number; alreadyReturned?: number }
  /** The picked quantities are worth nothing. */
  | { status: "NOTHING_TO_CREDIT" }
  /** With the credit notes already raised this would exceed the bill; `left` may still be credited. */
  | { status: "OVER_CREDITED"; left: number; currency: string; parentReference: string };

/** The sentence a screen shows when a credit note is refused. */
export function creditNoteRefusalMessage(result: Exclude<IssueCreditNoteResult, { status: "ISSUED" | "DUPLICATE" }>, money: (amount: number, currency: string) => string): string {
  switch (result.status) {
    case "NOT_FOUND":
      return "That sale or invoice could not be found.";
    case "NOT_SETTLED":
      return `${result.parentReference} has not been paid, so there is nothing to credit back yet.`;
    case "QUANTITY_OVER":
      return result.alreadyReturned
        ? `Return quantity for "${result.description}" exceeds what is left: ${result.sold} sold, ${result.alreadyReturned} already returned.`
        : `Return quantity for "${result.description}" exceeds the ${result.sold} sold.`;
    case "NOTHING_TO_CREDIT":
      return "Those quantities come to nothing to credit. Check the amounts and try again.";
    case "OVER_CREDITED":
      return `${result.parentReference} has already been credited down to ${money(result.left, result.currency)}. Reduce the quantities and try again.`;
  }
}

/** What a returned line is matched on: the product and the unit it was sold in, or its words. */
export function returnKey(item: { partId: string | null; description: string; saleUomFactor?: number | null }): string {
  return item.partId ? `${item.partId}:${item.saleUomFactor ?? 1}` : `text:${item.description}`;
}

export async function issueCreditNote(
  tx: TxClient,
  input: {
    orgId: string;
    userId: string;
    baseCurrency: string;
    source: CreditNoteSourceRef;
    reason: string | null;
    /** Units returned per line of the parent (a sale item id or an invoice line id); null returns the whole line. */
    returns: { lineId: string; quantity: number | null }[];
    /** The items are back on the shelf already: restock them now. */
    receivedBack?: boolean;
    /**
     * A write-off: the credit cancels a debt that was never paid, so the
     * "nothing paid, nothing to credit back" refusal does not apply.
     */
    writeOff?: boolean;
  },
): Promise<IssueCreditNoteResult> {
  const { orgId, userId, baseCurrency, source } = input;

  // Every credit note on one document waits here, so the cap below counts the
  // one before it.
  if (source.kind === "sale") await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${source.id} AND "orgId" = ${orgId} FOR UPDATE`;
  else await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${source.id} AND "orgId" = ${orgId} FOR UPDATE`;

  const wanted = new Map(
    input.returns
      .filter((r) => r.quantity === null || (Number.isFinite(r.quantity) && r.quantity > 0))
      .map((r) => [r.lineId, r.quantity]),
  );
  if (wanted.size === 0) return { status: "NOTHING_TO_CREDIT" };
  // Every line, so units already returned can be checked per product below.
  const parent = await loadCreditNoteSource(tx, { orgId, kind: source.kind, id: source.id });
  if (!parent || parent.lines.length === 0) return { status: "NOT_FOUND" };
  if (!parent.settled && !input.writeOff) return { status: "NOT_SETTLED", parentReference: parent.reference };
  const currency = normalizeCurrency(parent.currency, baseCurrency);

  // Units already returned on earlier credit notes count against what was sold
  // (finding 24): a credit note item carries the product (or, for a line with
  // none, its description), not the line, so units are compared per product.
  // A carton and a single of the same product are counted apart (ADR-015).
  const keyOf = returnKey;
  const earlier = await tx.creditNoteItem.findMany({
    where: { creditNote: { orgId, ...(source.kind === "sale" ? { saleId: source.id } : { invoiceId: source.id }) } },
    select: { partId: true, description: true, quantity: true, saleUomFactor: true },
  });
  const left = new Map<string, number>();
  for (const line of parent.lines) left.set(keyOf(line), (left.get(keyOf(line)) ?? 0) + line.quantity);
  for (const item of earlier) left.set(keyOf(item), (left.get(keyOf(item)) ?? 0) - item.quantity);

  const items: { partId: string | null; description: string; quantity: number; unitPrice: number; saleUomFactor: number | null }[] = [];
  for (const line of parent.lines) {
    if (!wanted.has(line.id)) continue;
    const quantity = wanted.get(line.id) ?? line.quantity;
    if (quantity <= 0) continue;
    if (quantity > line.quantity) return { status: "QUANTITY_OVER", description: line.description, sold: line.quantity };
    const stillToReturn = left.get(keyOf(line)) ?? 0;
    if (quantity - stillToReturn > 1e-9) {
      return { status: "QUANTITY_OVER", description: line.description, sold: line.quantity, alreadyReturned: Math.max(0, line.quantity - Math.max(0, stillToReturn)) };
    }
    left.set(keyOf(line), stillToReturn - quantity);
    items.push({ partId: line.partId, description: line.description, quantity, unitPrice: line.unitPrice, saleUomFactor: line.saleUomFactor });
  }
  const grossReturned = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const totalAmount = creditValueForReturn({
    grossReturned,
    parentSubtotal: parent.subtotal,
    parentTotal: parent.total,
    round: (value) => roundMoney(value, currency),
  });
  if (!(totalAmount > 0)) return { status: "NOTHING_TO_CREDIT" };

  const parentLink = source.kind === "sale" ? { saleId: source.id } : { invoiceId: source.id };
  const duplicate = await findRecentDuplicate(tx.creditNote, { orgId, ...parentLink, totalAmount });
  if (duplicate) return { status: "DUPLICATE", creditNoteId: duplicate.id, creditNoteNumber: duplicate.creditNoteNumber };

  // Everything credited so far plus this one may not exceed what was billed.
  const already = await creditedSoFar(tx, { orgId, kind: source.kind, id: source.id });
  if (already + totalAmount - parent.total > 0.005) {
    return { status: "OVER_CREDITED", left: Math.max(0, parent.total - already), currency, parentReference: parent.reference };
  }

  const creditNoteNumber = await nextDocumentNumber(tx, "CN", "creditNote", orgId);
  // The credit note goes on its sale's or invoice's branch (ADR-012).
  const parentBranch = source.kind === "sale"
    ? await tx.sale.findFirst({ where: { id: source.id, orgId }, select: { branchId: true } })
    : await tx.invoice.findFirst({ where: { id: source.id, orgId }, select: { branchId: true } });
  const branchId = await branchForNewRecord(tx, orgId, null, parentBranch?.branchId);
  const created = await tx.creditNote.create({
    data: {
      orgId,
      branchId,
      ...parentLink,
      creditNoteNumber,
      currency,
      totalAmount,
      reason: input.reason,
      createdById: userId,
      items: {
        create: items.map((item) => ({
          partId: item.partId,
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: item.quantity * item.unitPrice,
          saleUomFactor: item.saleUomFactor,
        })),
      },
    },
    select: { id: true },
  });

  if (input.receivedBack) await receiveReturnedItems(tx, { orgId, userId, creditNoteId: created.id });

  // The credit lowers what is owed: a part-paid document it now covers is
  // settled, and a sale shows as returned.
  if (source.kind === "sale") await syncSalePaymentState(tx, { orgId, saleId: source.id });
  else await syncInvoicePaymentState(tx, { orgId, invoiceId: source.id, baseCurrency, actorUserId: userId });

  return { status: "ISSUED", creditNoteId: created.id, creditNoteNumber, totalAmount, currency, parentReference: parent.reference };
}

export type ReceiveReturnedItemsResult =
  | { status: "RECEIVED"; creditNoteNumber: string }
  | { status: "ALREADY_RECEIVED"; creditNoteNumber: string }
  | { status: "NOT_FOUND" };

/**
 * The returned items are back: put them into stock, once. The credit note is
 * claimed before any stock moves, so of two submissions only one restocks.
 */
export async function receiveReturnedItems(
  tx: TxClient,
  input: { orgId: string; userId: string; creditNoteId: string; /** When given, the credit note must belong to this sale. */ saleId?: string; note?: string | null },
): Promise<ReceiveReturnedItemsResult> {
  const { orgId, userId, creditNoteId } = input;
  const creditNote = await tx.creditNote.findFirst({
    where: { id: creditNoteId, orgId, ...(input.saleId ? { saleId: input.saleId } : {}) },
    select: { id: true, creditNoteNumber: true, saleId: true, invoiceId: true },
  });
  if (!creditNote) return { status: "NOT_FOUND" };

  const claimed = await tx.creditNote.updateMany({
    where: { id: creditNote.id, orgId, itemsReceivedBackAt: null },
    data: { itemsReceivedBackAt: new Date(), itemsReceivedBackById: userId, itemsReceivedBackNote: input.note?.trim() || null },
  });
  if (!claimed.count) return { status: "ALREADY_RECEIVED", creditNoteNumber: creditNote.creditNoteNumber };

  // Only lines that came from stock carry a part, so labour on a repair
  // invoice credits money without touching inventory. A part no longer sold
  // is not restocked.
  const items = await tx.creditNoteItem.findMany({
    where: { creditNoteId: creditNote.id },
    select: { partId: true, quantity: true, description: true, saleUomFactor: true },
  });
  const partIds = [...new Set(items.map((item) => item.partId).filter((id): id is string => Boolean(id)))];
  const parts = partIds.length
    ? await tx.part.findMany({ where: { id: { in: partIds }, orgId, isActive: true }, select: { id: true, name: true } })
    : [];
  const partById = new Map(parts.map((part) => [part.id, part]));
  // An invoice puts back only what it took from stock: a service line that
  // names a part took none, and an earlier return already put some back
  // (finding 48).
  const stillOut = creditNote.invoiceId ? await invoiceStockStillOut(tx, orgId, creditNote.invoiceId, creditNote.id) : null;
  // The lines the goods were sold on: they go back to the shelf they left,
  // with their serial numbers (ADR-015).
  const saleLines = creditNote.saleId && partIds.length
    ? await tx.saleItem.findMany({ where: { saleId: creditNote.saleId, partId: { in: partIds } }, select: { id: true, partId: true, saleUomFactor: true, locationId: true, description: true } })
    : [];
  const invoiceLines = creditNote.invoiceId && partIds.length
    ? await tx.invoiceLine.findMany({ where: { orgId, invoiceId: creditNote.invoiceId, sourceType: "Part", sourceId: { in: partIds } }, select: { id: true, sourceId: true } })
    : [];
  for (const item of items) {
    const part = item.partId ? partById.get(item.partId) : undefined;
    let baseQty = Math.abs(item.quantity) * (item.saleUomFactor ?? 1);
    if (part && stillOut) {
      baseQty = Math.min(baseQty, Math.max(0, stillOut.get(part.id) ?? 0));
      stillOut.set(part.id, (stillOut.get(part.id) ?? 0) - baseQty);
    }
    if (!part || baseQty <= 1e-9) continue;
    const soldOn = saleLines.filter((line) => returnKey(line) === returnKey(item));
    await moveStock(tx, {
      orgId,
      partId: part.id,
      change: baseQty,
      saleId: creditNote.saleId ?? null,
      locationId: soldOn.find((line) => line.locationId)?.locationId ?? null,
      serials: await serialsComingBack(tx, {
        orgId, partId: part.id, units: baseQty,
        from: {
          saleItemIds: soldOn.map((line) => line.id),
          invoiceLineIds: invoiceLines.filter((line) => line.sourceId === part.id).map((line) => line.id),
        },
      }),
      reason: `Return (${creditNote.creditNoteNumber}) ${item.description || part.name}`,
      userId,
    });
  }
  return { status: "RECEIVED", creditNoteNumber: creditNote.creditNoteNumber };
}

/**
 * Per product, the base quantity an invoice took from stock that has not yet
 * come back on another credit note received back.
 */
async function invoiceStockStillOut(tx: TxClient, orgId: string, invoiceId: string, exceptCreditNoteId: string): Promise<Map<string, number>> {
  const [lines, earlier] = await Promise.all([
    tx.invoiceLine.findMany({ where: { orgId, invoiceId, sourceType: "Part", sourceId: { not: null } }, select: { sourceId: true, stockTakenQty: true } }),
    tx.creditNoteItem.findMany({
      where: { partId: { not: null }, creditNote: { orgId, invoiceId, id: { not: exceptCreditNoteId }, itemsReceivedBackAt: { not: null } } },
      select: { partId: true, quantity: true, saleUomFactor: true },
    }),
  ]);
  const out = new Map<string, number>();
  for (const line of lines) out.set(line.sourceId as string, (out.get(line.sourceId as string) ?? 0) + line.stockTakenQty);
  for (const item of earlier) {
    const id = item.partId as string;
    out.set(id, (out.get(id) ?? 0) - Math.abs(item.quantity) * (item.saleUomFactor ?? 1));
  }
  return out;
}
