import { moveStock } from "@/lib/inventory/stock";
import type { Db, TxClient } from "@/lib/prisma";
import { jobHistoryWrite } from "@/lib/audit/record";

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
 * The only writer of that column, and the only place an invoice is voided or
 * has its lines replaced.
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
    ? await tx.part.findMany({ where: { orgId, id: { in: partIds } }, select: { id: true, saleUomFactor: true, unitCost: true } })
    : [];
  const partById = new Map(parts.map((p) => [p.id, p]));

  const takeByPart = new Map<string, { qty: number; description: string }>();
  await tx.invoiceLine.createMany({
    data: lines.map((line) => {
      // A part that is not this organisation's is written as a free-text line.
      const part = line.partId ? partById.get(line.partId) : undefined;
      const factor = part ? (part.saleUomFactor ?? 1) : null;
      const taken = part && takeStock ? Math.max(0, line.quantity * (factor ?? 1)) : 0;
      if (part && taken > 0) {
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
async function returnStockTaken(tx: TxClient, target: Target, why: string): Promise<void> {
  const { orgId, invoiceId, userId } = target;
  const lines = await tx.invoiceLine.findMany({
    where: { orgId, invoiceId, stockTakenQty: { gt: 0 }, sourceId: { not: null } },
    select: { id: true, sourceId: true, stockTakenQty: true, description: true },
  });
  for (const line of lines) {
    // The part may have been removed from inventory since.
    const part = await tx.part.findFirst({ where: { id: line.sourceId as string, orgId }, select: { id: true } });
    if (part) {
      await moveStock(tx, { orgId, partId: part.id, change: line.stockTakenQty, reason: `${why}: ${line.description}`, userId });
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
    select: { id: true, invoiceNumber: true, status: true, paidAmount: true, costOfGoodsAt: true, _count: { select: { creditNotes: true } } },
  });
  if (!invoice) return { status: "NOT_FOUND" };
  if (invoice.status === "VOID") await releaseVoidedInvoice(tx, { orgId, invoiceId, userId });
  if (invoice.status === "VOID") return { status: "ALREADY_VOID", invoiceNumber: invoice.invoiceNumber };
  // Voiding leaves payments and their ledger entries in place, so a paid void
  // invoice would strand received cash against a cancelled document.
  if ((invoice.paidAmount ?? 0) > 0.005) return { status: "HAS_PAYMENTS" };
  if (invoice._count.creditNotes > 0 || invoice.costOfGoodsAt) return { status: "HAS_CREDIT_NOTES", invoiceNumber: invoice.invoiceNumber };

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
 */
export async function replaceInvoiceLines(tx: TxClient, input: Target & { lines: InvoiceLineInput[] }): Promise<void> {
  const takeStock = await invoiceMovesStock(tx, input.orgId, input.invoiceId);
  await returnStockTaken(tx, input, `Invoice edited (${input.invoiceNumber}): line removed`);
  await tx.invoiceLine.deleteMany({ where: { orgId: input.orgId, invoiceId: input.invoiceId } });
  await writeInvoiceLinesTakingStock(tx, { ...input, edited: true, takeStock });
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
