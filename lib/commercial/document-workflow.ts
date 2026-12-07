import type { TxClient } from "@/lib/prisma";

import { postSalePayment } from "@/lib/accounting/post";
import { branchForNewRecord } from "@/lib/branches/scope";
import { getOrgNumberConfig, composeUniversalNumber } from "@/lib/commercial/org-number";
import { roundMoney, toBaseAmount } from "@/lib/currency";

type Tx = TxClient;
type CountModel = "quotation" | "invoice" | "deliveryNote" | "receipt" | "creditNote" | "complaint" | "refund";

/** How far nextDocumentNumber will walk past numbers that are already taken. */
const MAX_NUMBER_ATTEMPTS = 25;

/**
 * Allocate the next org-scoped, org-tagged document number in the universal
 * format TAG/TYPE/YYYY/MM/NNN (e.g. "EIS/INV/2026/09/001").
 *
 * Uses an atomic per-(orgId,type,year,month) counter (DocumentSequence) so
 * concurrent creation can't compute the same number, and the sequence resets
 * every month. The org tag (branding code) keeps the full number globally
 * unique, so the existing @unique columns keep working. Monthly counters
 * start at zero — new-format strings can never equal a legacy number, so no
 * history seeding is needed and old numbers stay grandfathered.
 */
export async function nextDocumentNumber(tx: Tx, type: string, countModel: CountModel, orgId: string, at = new Date()) {
  const year = at.getFullYear();
  const month = at.getMonth() + 1;
  // Pass `tx` so the branding read runs on the transaction's own connection.
  // Using the global client here deadlocks the interactive tx on Turso/libSQL
  // (see getOrgNumberConfig) — the bug that silently hung repair/POS payments
  // for fresh orgs and cold serverless instances.
  const { prefix, pad } = await getOrgNumberConfig(orgId, tx);

  // The sequence is unique per (orgId, type, year, month), and the upsert's
  // increment keeps concurrent callers apart. It does not keep the counter
  // ahead of numbers that reached the tables some other way: jobs imported
  // with their numbers already stamped arrived without their DocumentSequence
  // rows, which left November's INV counter at 2 with 0003 and 0004 in use.
  // The loop used to check for a collision on the first attempt only and hand
  // back the second candidate unchecked, so the first invoice generated for a
  // job after that failed on the unique index, and kept failing: the
  // transaction rolled the counter back with everything else.
  //
  // So every candidate is checked, and the loop walks the counter past
  // whatever is taken — the same shape as nextUniversalNumber. The old limit
  // of 3 dated from Turso, where each round trip was a network hop inside a
  // single-connection transaction; here it is two indexed lookups.
  for (let attempt = 0; attempt < MAX_NUMBER_ATTEMPTS; attempt += 1) {
    let candidate: string;
    try {
      const seq = await tx.documentSequence.upsert({
        where: { orgId_type_year_month: { orgId, type, year, month } },
        create: { orgId, type, year, month, value: 1 },
        update: { value: { increment: 1 } },
        select: { value: true },
      });
      candidate = composeUniversalNumber(prefix, type, at, seq.value, pad);
    } catch (error) {
      // Lost a concurrent upsert race on a fresh month row — the winner's
      // row exists now, so retrying lands on the update path.
      if (error instanceof Error && "code" in error && (error as { code?: string }).code === "P2002" && attempt < MAX_NUMBER_ATTEMPTS - 1) continue;
      throw error;
    }
    if (await documentNumberTaken(tx, countModel, candidate, orgId)) continue;
    return candidate;
  }
  throw new Error(`Could not allocate a unique ${type} number for this organisation.`);
}

/**
 * Is this composed number already used? By ANY org for the older document
 * types, whose columns are global @unique; within the org for a refund, whose
 * number is unique per business.
 */
async function documentNumberTaken(tx: Tx, countModel: CountModel, value: string, orgId: string): Promise<boolean> {
  switch (countModel) {
    case "refund":
      return Boolean(await tx.refund.findFirst({ where: { orgId, refundNumber: value }, select: { id: true } }));
    case "quotation":
      // Job quotations print a number without creating a Quotation row, so the
      // job column has to be checked too — Job.quotationNumber is unique, and a
      // candidate that collides with one would fail the write with P2002.
      return Boolean(
        (await tx.quotation.findFirst({ where: { quoteNumber: value }, select: { id: true } })) ??
        (await tx.job.findFirst({ where: { quotationNumber: value }, select: { id: true } })),
      );
    case "invoice":
      // Same reason as quotations: Job.invoiceNumber is unique in its own
      // right, and a job can hold a number that no Invoice row carries.
      return Boolean(
        (await tx.invoice.findFirst({ where: { invoiceNumber: value }, select: { id: true } })) ??
        (await tx.job.findFirst({ where: { invoiceNumber: value }, select: { id: true } })),
      );
    case "deliveryNote":
      return Boolean(await tx.deliveryNote.findFirst({ where: { deliveryNoteNumber: value }, select: { id: true } }));
    case "creditNote":
      return Boolean(await tx.creditNote.findFirst({ where: { creditNoteNumber: value }, select: { id: true } }));
    case "complaint":
      return Boolean(await tx.complaint.findFirst({ where: { complaintNumber: value }, select: { id: true } }));
    default:
      return Boolean(await tx.receipt.findFirst({ where: { receiptNumber: value }, select: { id: true } }));
  }
}

export async function nextAvailableInvoiceNumber(tx: Tx, orgId: string, preferred?: string | null, excludeInvoiceId?: string | null) {
  const preferredNumber = preferred?.trim();
  if (preferredNumber) {
    const existing = await tx.invoice.findUnique({
      where: { invoiceNumber: preferredNumber },
      select: { id: true },
    });
    if (!existing || existing.id === excludeInvoiceId) {
      return preferredNumber;
    }
  }

  // Single call to nextDocumentNumber — the sequence is atomic, so one
  // generated number is guaranteed unique (unless manual collision).
  const candidate = await nextDocumentNumber(tx, "INV", "invoice", orgId);
  const existing = await tx.invoice.findUnique({
    where: { invoiceNumber: candidate },
    select: { id: true },
  });
  if (!existing || existing.id === excludeInvoiceId) {
    return candidate;
  }

  // Fallback: one retry with fresh sequence (extremely rare collision).
  const candidate2 = await nextDocumentNumber(tx, "INV", "invoice", orgId);
  return candidate2;
}

/**
 * Which quotations may become an invoice (issue #31, owner 2026-12-03): any
 * except a rejected or voided one. A draft, sent, accepted or expired quote
 * converts; a rejected one has to be reopened first.
 */
export function quotationCanConvert(status: string): boolean {
  return status !== "REJECTED" && status !== "VOID";
}

/**
 * The invoice for a quotation: the one it already became, or a new one. The
 * only place a quotation is converted, so the status rule and the one-invoice
 * guarantee hold whichever screen asks. Null when it may not convert.
 */
export async function ensureInvoiceFromQuotation(tx: Tx, params: { orgId: string; quotationId: string; currency: string }) {
  // Two conversions of one quotation wait for each other here; the second
  // finds the first one's invoice instead of creating another.
  await tx.$queryRaw`SELECT id FROM "Quotation" WHERE id = ${params.quotationId} AND "orgId" = ${params.orgId} FOR UPDATE`;
  const quotation = await tx.quotation.findFirst({
    where: { id: params.quotationId, orgId: params.orgId },
    include: { items: true },
  });
  if (!quotation) return null;
  if (!quotationCanConvert(quotation.status)) return null;

  if (quotation.convertedToInvoiceId) {
    const existing = await tx.invoice.findFirst({ where: { id: quotation.convertedToInvoiceId, orgId: params.orgId } });
    if (existing) return existing;
  }

  // A repair job's invoice is issued only by issueJobInvoice
  // (lib/commercial/job-invoice.ts, ADR-006): a repair quote is a job-level
  // document, not a Quotation. A Quotation linked to a job (none are created
  // any more) links to the job's invoice if it has one, and is otherwise not
  // converted here.
  if (quotation.jobId) {
    const existing = await tx.invoice.findFirst({ where: { jobId: quotation.jobId, orgId: params.orgId } });
    if (!existing) return null;
    await tx.quotation.update({ where: { id: quotation.id }, data: { convertedToInvoiceId: existing.id } });
    return existing;
  }

  const invoiceNumber = await nextAvailableInvoiceNumber(tx, params.orgId);
  const totalAmount = quotation.totalAmount;
  const taxableSubtotal = quotation.subtotal > 0 ? quotation.subtotal : totalAmount;

  // Snapshot the cost of any stocked product on the quotation, exactly as the
  // direct-invoice path does. These lines were written as sourceType
  // "QuotationItem" with no costAtSale, and the COGS query only looks at
  // sourceType "Part" — so every quotation-converted sale reported zero cost
  // and therefore a 100% gross margin, with not even the live-cost fallback
  // applying.
  const quotedPartIds = [...new Set(quotation.items.map((i) => i.partId).filter((id): id is string => Boolean(id)))];
  const quotedParts = quotedPartIds.length
    ? await tx.part.findMany({
        where: { id: { in: quotedPartIds }, orgId: params.orgId },
        select: { id: true, unitCost: true, saleUomFactor: true },
      })
    : [];
  const quotedPartById = new Map(quotedParts.map((p) => [p.id, p]));
  // The invoice goes on the quotation's branch (ADR-012).
  const branchId = await branchForNewRecord(tx, params.orgId, null, quotation.branchId);
  const invoice = await tx.invoice.create({
    data: {
      orgId: params.orgId,
      branchId,
      clientId: quotation.clientId,
      // The invoice belongs to whoever raised the quotation, whoever converts it,
      // and is credited to the quotation's salesperson.
      createdById: quotation.createdById,
      salesPersonId: quotation.salesPersonId ?? quotation.createdById,
      invoiceType: "SERVICE",
      subject: `Invoice from quotation ${quotation.quoteNumber}`,
      invoiceNumber,
      currency: quotation.currency || params.currency,
      // The quote's rate, not today's. An invoice raised from a quote agreed at
      // 3,750 is worth what was agreed; re-reading a live rate here would make
      // the same work worth a different number of shillings depending on when
      // the conversion happened to be clicked.
      exchangeRateToBase: quotation.exchangeRateToBase,
      status: "ISSUED",
      totalAmount,
      notes: `Converted from quotation ${quotation.quoteNumber}`,
      lines: {
        create: quotation.items.length > 0
          ? quotation.items.map((item) => {
              const lineCurrency = quotation.currency || params.currency;
              const taxAmount = roundMoney(
                quotation.vatAmount > 0 && taxableSubtotal > 0
                  ? quotation.vatAmount * (item.lineTotal / taxableSubtotal)
                  : 0,
                lineCurrency,
              );
              const part = item.partId ? quotedPartById.get(item.partId) : undefined;
              return {
                orgId: params.orgId,
                // Part-linked lines are tagged "Part" so cost reporting sees
                // them; free-text lines keep pointing back at the quote item.
                sourceType: part ? "Part" : "QuotationItem",
                sourceId: part ? item.partId : item.id,
                costAtSale: part?.unitCost ?? null,
                saleUomFactor: part?.saleUomFactor ?? null,
                description: item.description,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                // QuotationItem.discount is a percentage; InvoiceLine.discountAmount
                // is an absolute currency value — convert instead of copying raw.
                discountAmount: roundMoney(item.quantity * item.unitPrice * ((item.discount ?? 0) / 100), lineCurrency),
                taxAmount,
                lineTotal: item.lineTotal,
              };
            })
          : [{
              orgId: params.orgId,
              sourceType: "Quotation",
              sourceId: quotation.id,
              description: `Quotation ${quotation.quoteNumber}`,
              quantity: 1,
              unitPrice: totalAmount,
              taxAmount: quotation.vatAmount,
              lineTotal: totalAmount,
            }],
      },
    },
  });

  await tx.quotation.update({ where: { id: quotation.id }, data: { convertedToInvoiceId: invoice.id } });
  return invoice;
}

export async function createReceiptForPayment(tx: Tx, params: { orgId: string; paymentId: string; invoiceId?: string | null; saleId?: string | null; clientId?: string | null; amount: number; currency: string; issuedById?: string | null; method?: string | null; /** When the money was received, for a payment recorded after the fact. Defaults to now. */ date?: Date }) {
  const receipt = await (async () => {
    const existing = await tx.receipt.findFirst({ where: { orgId: params.orgId, paymentId: params.paymentId } });
    if (existing) return existing;
    const receiptNumber = await nextDocumentNumber(tx, "RCT", "receipt", params.orgId);
    // The receipt goes on its payment's branch, else its invoice's or sale's (ADR-012).
    const paid = await tx.payment.findFirst({
      where: { id: params.paymentId, orgId: params.orgId },
      select: { branchId: true, invoice: { select: { branchId: true } }, sale: { select: { branchId: true } } },
    });
    const branchId = await branchForNewRecord(tx, params.orgId, null, paid?.branchId ?? paid?.invoice?.branchId ?? paid?.sale?.branchId);
    try {
      return await tx.receipt.create({
        data: {
          orgId: params.orgId,
          branchId,
          receiptNumber,
          paymentId: params.paymentId,
          invoiceId: params.invoiceId ?? null,
          saleId: params.saleId ?? null,
          clientId: params.clientId ?? null,
          amount: params.amount,
          currency: params.currency,
          issuedById: params.issuedById ?? null,
          ...(params.date ? { issuedAt: params.date } : {}),
        },
      });
    } catch (err) {
      // @@unique([orgId, paymentId]) — a concurrent create won the race; return it
      // instead of surfacing a 500.
      if (err && typeof err === "object" && "code" in err && (err as { code?: string }).code === "P2002") {
        const winner = await tx.receipt.findFirst({ where: { orgId: params.orgId, paymentId: params.paymentId } });
        if (winner) return winner;
      }
      throw err;
    }
  })();

  // C5: cash-basis ledger post for the customer payment. Idempotent on the
  // payment id, so it fires exactly once even across the six payment paths
  // that funnel through here. issuedById is the required journal author.
  if (params.issuedById) {
    // The ledger posts in org base currency, but params.amount is in the
    // document's currency — convert so a foreign payment posts its true base
    // value (a 100 USD payment must post ~380,000 UGX, not 100). No-op in base.
    let baseAmount = params.amount;
    const org = await tx.organization.findUnique({ where: { id: params.orgId }, select: { baseCurrency: true } });
    const baseCurrency = org?.baseCurrency ?? params.currency;
    let method = params.method ?? null;
    if (params.currency !== baseCurrency) {
      const pay = await tx.payment.findUnique({ where: { id: params.paymentId }, select: { exchangeRateToBase: true, method: true } });
      baseAmount = toBaseAmount({ amount: params.amount, currency: params.currency, baseCurrency, exchangeRateToBase: pay?.exchangeRateToBase ?? null });
      method ??= pay?.method ?? null;
    } else if (!method) {
      const pay = await tx.payment.findUnique({ where: { id: params.paymentId }, select: { method: true } });
      method = pay?.method ?? null;
    }
    await postSalePayment(tx, {
      orgId: params.orgId,
      userId: params.issuedById,
      amount: baseAmount,
      date: params.date,
      method,
      reference: `pay:${params.paymentId}`,
      description: `Payment received (receipt ${receipt.receiptNumber})`,
    });
  }

  return receipt;
}
