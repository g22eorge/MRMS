import { loadScreenWords } from "@/lib/trades/screen-words";
import { VOID_SALE_MONEY_LOCKED, saleIsVoid } from "@/lib/commercial/void-sale";
export const dynamic = "force-dynamic";

import { linkRef } from "@/lib/routing/short-ref";
import { paymentIdStartFromSearch } from "@/lib/commercial/legacy-references";
import { startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed, type CreditedRow } from "@/lib/commercial/amount-owed";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { formatMoney, normalizeCurrency, roundMoney, toBaseAmount } from "@/lib/currency";
import { paidOnFromInput, redatePayment } from "@/lib/commercial/payment-date";
import { can } from "@/lib/permissions";
import { canOpenPage, ownDocumentsOnly } from "@/lib/nav/page-access";
import { prisma } from "@/lib/prisma";
import { findRecentDuplicate } from "@/lib/dedup";
import { orgDb } from "@/lib/db";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { recordOnUserBranch } from "../branch-access";
import { branchForNewRecord } from "@/lib/branches/scope";
import { assertOrgCanMutate } from "@/lib/org-write";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { RowActionsMenu, MenuDestructiveRow, MenuActionLink, MenuSection } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { EditDialog } from "@/components/ui/EditDialog";
import { DocumentPreviewButton } from "@/components/documents/DocumentPreviewButton";
import { createReceiptForPayment } from "@/lib/commercial/document-workflow";
import { recordInvoicePayment } from "@/lib/commercial/invoice-payments";
import { overBalanceMessage } from "@/lib/commercial/payment-refusals";
import { syncInvoicePaymentState, syncSalePaymentState } from "@/lib/commercial/payment-sync";
import { amendPosting, reversePosting } from "@/lib/accounting/post";
import { PAYMENT_METHODS, parsePaymentMethod } from "@/lib/constants/payment-methods";
import { formatEATDate, formatEATTime, eatDateKey } from "@/lib/date-eat";
import { dateFilterForDocumentPeriod } from "@/lib/documents/period-filters";
import { shareReceiptDocument } from "@/lib/notifications/share-document";
import { DocumentShareMenuSection, DocumentEmptyState } from "@/components/documents";
import { DOCUMENT_PERIOD_OPTIONS } from "@/lib/documents/period-filters";
import { StatCards } from "@/components/ui/StatCards";
import { enumLabel } from "@/lib/labels";
import { DocListToolbar } from "../invoices/DocListToolbar";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { type SourceGroup } from "@/components/documents/DocumentSourcePicker";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { CreateReceiptDialog, type ReceiptFormState } from "./CreateReceiptDialog";
import { clientDisplayName, saleCustomerName } from "@/lib/client-name";
import { icontains } from "@/lib/db/search";
import { docNo } from "@/lib/document-number-display";
import type { Prisma } from "@prisma/client";
import { readFailed } from "@/lib/read-failed";

export default async function ReceiptsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; period?: string; new?: string; page?: string; size?: string; error?: string; edit?: string; branch?: string }>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  const db = orgDb(orgId);
  const sw = await loadScreenWords(orgId);
  const baseCurrency = org.baseCurrency;
  if (!canOpenPage("/documents/receipts", user)) {
    redirect("/dashboard");
  }
  const canVoid = can.voidInvoices(user);

  const params = await searchParams;
  const q = (params.q ?? "").trim();
  const period = params.period ?? "all";
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const createMode = params.new === "1";
  const editId = (params.edit ?? "").trim() || null;
  // ADR-012: someone who sees every branch may narrow the list to one, as on
  // the Jobs list. Only a view filter: actions keep the person's own limit.
  const branchView = await resolveBranchView(orgId, user, params.branch);

  // Edit-dialog link that keeps the current list filters.
  const editHref = (id: string) => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (period !== "all") sp.set("period", period);
    if (params.page) sp.set("page", params.page);
    if (params.size) sp.set("size", params.size);
    if (branchView.picked) sp.set("branch", branchView.picked);
    sp.set("edit", id);
    return `/documents/receipts?${sp.toString()}`;
  };

  // Edit-dialog target: loaded only when ?edit= is set, void-gated like the menu form was.
  const editPayment = editId && canVoid
    ? await prisma.payment.findFirst({
        where: { id: editId, orgId, ...branchWhere(user) },
        select: {
          id: true, amount: true, method: true, reference: true, note: true,
          receivedAt: true, receipts: { select: { issuedAt: true }, orderBy: { issuedAt: "desc" }, take: 1 },
        },
      }).catch(readFailed("(app)/documents/receipts/page.tsx", null))
    : null;

  async function createReceiptAction(_prev: ReceiptFormState, formData: FormData): Promise<ReceiptFormState> {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    // Payment capture stays available while suspended (canRecordPaymentsWhenSuspended).
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });
    const baseCurrency = org.baseCurrency;
    if (!(can.viewFinancials(user) || ["ADMIN", "OPS"].includes(user.role))) redirect("/dashboard");
    // Payment + receipt + C5 ledger post run inside the txn below; ensure schema first.

    const sourceKey = String(formData.get("sourceKey") ?? "").trim();
    const legacyInvoiceId = String(formData.get("invoiceId") ?? "").trim();
    const [sourceType, sourceId] = sourceKey.includes(":")
      ? sourceKey.split(":", 2)
      : ["invoice", legacyInvoiceId];
    const amount = Number(String(formData.get("amount") ?? "").replace(/[^\d.]/g, "").trim());
    const methodRaw = String(formData.get("method") ?? "CASH").trim();
    const reference = String(formData.get("reference") ?? "").trim();
    const currency = normalizeCurrency(formData.get("currency"), baseCurrency);
    const paidOn = paidOnFromInput(String(formData.get("paidOn") ?? ""));
    if (!sourceId || !["invoice", "sale"].includes(sourceType)) return { error: "Choose the invoice or sale this receipt is for." };
    if (!Number.isFinite(amount) || amount <= 0) return { error: "Enter an amount greater than zero." };

    const method = parsePaymentMethod(methodRaw, "OTHER");
    if (sourceType === "invoice") {
      // Staff limited to a branch take payments on that branch's invoices only (ADR-012).
      if (!(await recordOnUserBranch(user, orgId, "invoice", sourceId))) return { error: "That invoice could not be found." };
      // Lock, balance check, duplicate check, receipt and paid state:
      // lib/commercial/invoice-payments.ts. The payment is in the invoice's
      // own currency; the form's rate is used when the invoice has none.
      const rateRaw = String(formData.get("exchangeRateToBase") ?? "").replace(/,/g, "").trim();
      if (!paidOn.ok) return { error: paidOn.error };
      const result = await prisma.$transaction((tx) =>
        recordInvoicePayment(tx, {
          orgId,
          userId: user.id,
          baseCurrency,
          invoiceId: sourceId,
          amount,
          ...(rateRaw ? { exchangeRateToBase: Number(rateRaw) } : {}),
          method,
          reference,
          receivedAt: paidOn.at,
        }),
      );
      if (result.status === "NOT_FOUND") return { error: "That invoice could not be found." };
      if (result.status === "OVER_BALANCE") {
        return { error: overBalanceMessage(result) };
      }
      if (result.status === "RATE_REQUIRED") {
        return { error: `This invoice is in ${result.currency}. Use Collect payment on the invoice, which records the exchange rate.` };
      }
      if (result.status === "RECORDED") await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "Invoice", entityId: sourceId, action: "RECEIPT_CREATED", summary: "Receipt generated from invoice" });
    } else {
      const sale = await prisma.sale.findFirst({ where: { id: sourceId, orgId, ...branchWhere(user), status: { not: "VOID" } }, select: { id: true, totalAmount: true, paidAmount: true, currency: true, clientId: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT } } });
      if (!sale) return { error: "That sale could not be found." };
      const saleOwed = documentOwed(sale, baseCurrency).doc.owed;
      if (roundMoney(amount, normalizeCurrency(sale.currency, baseCurrency)) > saleOwed) {
        return { error: `That is more than the balance — ${formatMoney(saleOwed, normalizeCurrency(sale.currency, baseCurrency))} outstanding.` };
      }
      const saleCurrency = normalizeCurrency(sale.currency, baseCurrency);
      if (!paidOn.ok) return { error: paidOn.error };
      if (saleCurrency !== baseCurrency || currency !== baseCurrency) {
        return { error: `Receipts for ${saleCurrency} sales are not supported yet — record the payment on the sale itself.` };
      }

      let deduped = false;
      let overBy: number | null = null;
      await prisma.$transaction(async (tx) => {
        // Lock the sale and measure the balance again: the check above read
        // it before this transaction, so two receipts sent together could
        // both pass it (issue #27).
        await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${sale.id} AND "orgId" = ${orgId} FOR UPDATE`;
        const locked = await tx.sale.findFirst({ where: { id: sale.id, orgId, status: { not: "VOID" } }, select: { totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true, branchId: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT } } });
        const lockedOwed = locked ? documentOwed(locked, baseCurrency).doc.owed : 0;
        if (roundMoney(amount, saleCurrency) > lockedOwed) { overBy = lockedOwed; return; }
        const dup = await findRecentDuplicate(tx.payment, { orgId, saleId: sale.id, amount, method });
        if (dup) { deduped = true; return; }
        // The payment goes on its sale's branch (ADR-012).
        const branchId = await branchForNewRecord(tx, orgId, null, locked?.branchId);
        const payment = await tx.payment.create({ data: { orgId, branchId, saleId: sale.id, amount, method, reference: reference || null, currency: saleCurrency, createdById: user.id, receivedAt: paidOn.at } });
        await createReceiptForPayment(tx, { orgId, paymentId: payment.id, saleId: sale.id, clientId: sale.clientId, amount, currency: saleCurrency, issuedById: user.id, date: paidOn.at });
        await syncSalePaymentState(tx, { orgId, saleId: sale.id });
      });
      if (overBy !== null) return { error: `That is more than the balance — ${formatMoney(overBy, saleCurrency)} outstanding.` };
      if (!deduped) await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "Sale", entityId: sale.id, action: "RECEIPT_CREATED", summary: "Receipt generated from sale" });
    }
    revalidatePath("/documents/receipts");
    revalidatePath("/documents/invoices");
    return null;
  }

  async function updateReceiptAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const db = orgDb(orgId);
    const baseCurrency = org.baseCurrency;
    // Rewriting a recorded amount is void-class: same grant as deletion.
    if (!can.voidInvoices(user)) redirect("/dashboard");

    const paymentId = String(formData.get("paymentId") ?? "").trim();
    const amount = Number(String(formData.get("amount") ?? "").trim());
    const methodRaw = String(formData.get("method") ?? "CASH").trim();
    const reference = String(formData.get("reference") ?? "").trim();
    const note = String(formData.get("note") ?? "").trim();
    const paidOn = paidOnFromInput(String(formData.get("paidOn") ?? ""));
    if (!paidOn.ok) redirect(`/documents/receipts?error=${encodeURIComponent(paidOn.error)}`);
    if (!paymentId) return;
    if (!Number.isFinite(amount) || amount <= 0) {
      redirect(`/documents/receipts?error=${encodeURIComponent("Enter a receipt amount greater than zero.")}`);
    }

    const method = parsePaymentMethod(methodRaw, "OTHER");

    const source = await prisma.payment.findFirst({
      where: { id: paymentId, orgId, ...branchWhere(user) },
      select: { amount: true, kind: true, method: true, invoiceId: true, saleId: true, currency: true, exchangeRateToBase: true },
    });
    if (!source) return;
    if (await saleIsVoid(prisma, orgId, source.saleId)) {
      redirect(`/documents/receipts?error=${encodeURIComponent(VOID_SALE_MONEY_LOCKED)}`);
    }
    // Governance: a voided receipt is a closed record — never edit it.
    const existingReceipt = await prisma.receipt.findFirst({ where: { orgId, paymentId }, select: { voidedAt: true } });
    if (existingReceipt?.voidedAt) {
      redirect(`/documents/receipts?error=${encodeURIComponent("That receipt has been voided, so it can no longer be edited.")}`);
    }
    // Cap at what is still owed without this payment: total - credited - net
    // paid, in base currency (documentOwed). Refund-kind rows are money out, so
    // the overpayment cap does not apply to them.
    if (source.kind !== "REFUND" && (source.invoiceId || source.saleId)) {
      const owedSelect = {
        totalAmount: true,
        paidAmount: true,
        currency: true,
        exchangeRateToBase: true,
        creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      } as const;
      const doc = source.invoiceId
        ? await db.invoice.findFirst({ where: { id: source.invoiceId }, select: owedSelect })
        : await db.sale.findFirst({ where: { id: source.saleId! }, select: owedSelect });
      if (!doc) return;
      const toBase = (value: number) =>
        toBaseAmount({ amount: value, currency: source.currency, baseCurrency, exchangeRateToBase: source.exchangeRateToBase });
      const owedWithout = documentOwed({ ...doc, paidAmount: doc.paidAmount - toBase(source.amount) }, baseCurrency).base.owed;
      if (roundMoney(toBase(amount), baseCurrency) > owedWithout) {
        const label = source.invoiceId ? "invoice" : "sale";
        redirect(`/documents/receipts?error=${encodeURIComponent(`That amount would pay more than is owed on the ${label} — ${formatMoney(owedWithout, baseCurrency)} outstanding.`)}`);
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.payment.updateMany({
        where: { id: paymentId, orgId, ...branchWhere(user) },
        data: { amount, method, reference: reference || null, note: note || null },
      });

      // Keep the linked Receipt document in sync (no relation/cascade exists,
      // so the amount must be updated explicitly or the job timeline goes stale).
      await tx.receipt.updateMany({ where: { orgId, paymentId }, data: { amount } });

      // The amount or the channel changed: the ledger entry and the bank or
      // till balance are corrected together, in base currency and on the
      // channel's own account (lib/accounting/post.ts, issue #25).
      if (Math.abs(amount - source.amount) > 0.005 || method !== source.method) {
        await amendPosting(tx, {
          orgId,
          userId: user.id,
          reference: `pay:${paymentId}`,
          kind: source.kind === "REFUND" ? "REFUND" : "RECEIPT",
          amount: toBaseAmount({ amount, currency: source.currency, baseCurrency, exchangeRateToBase: source.exchangeRateToBase }),
          method,
          description: `Receipt corrected (${source.amount} to ${amount})`,
        });
      }

      // A new date moves the payment, its receipt and its book entry to that
      // day (lib/commercial/payment-date.ts). Left blank, the date stays.
      if (String(formData.get("paidOn") ?? "").trim() && paidOn.ok) {
        await redatePayment(tx, { orgId, userId: user.id, paymentId, receivedAt: paidOn.at, baseCurrency });
      }

      if (source.invoiceId) {
        const invoice = await tx.invoice.findFirst({ where: { id: source.invoiceId, orgId }, select: { id: true, totalAmount: true, jobId: true } });
        if (invoice) {
          await syncInvoicePaymentState(tx, { orgId, invoiceId: invoice.id, baseCurrency, actorUserId: user.id });
        }
      }

      if (source.saleId) {
        const sale = await tx.sale.findFirst({ where: { id: source.saleId, orgId }, select: { id: true, totalAmount: true } });
        if (sale) {
          await syncSalePaymentState(tx, { orgId, saleId: sale.id });
        }
      }
    });
    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "Payment", entityId: paymentId, action: "RECEIPT_UPDATED", summary: "Receipt/payment updated" });

    revalidatePath("/documents/receipts");
    revalidatePath("/documents/invoices");
    // Close the edit dialog: a plain revalidate would leave ?edit= set.
    redirect("/documents/receipts");
  }

  async function deleteReceiptAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const baseCurrency = org.baseCurrency;
    // Deleting a cash record destroys money history: voidInvoices grant only.
    if (!can.voidInvoices(user)) return;

    const paymentId = String(formData.get("paymentId") ?? "").trim();
    if (!paymentId) return;

    const source = await prisma.payment.findFirst({
      where: { id: paymentId, orgId, ...branchWhere(user) },
      select: { invoiceId: true, saleId: true },
    });
    if (!source) return;
    if (await saleIsVoid(prisma, orgId, source.saleId)) {
      redirect(`/documents/receipts?error=${encodeURIComponent(VOID_SALE_MONEY_LOCKED)}`);
    }

    await prisma.$transaction(async (tx) => {
      // Void (rather than delete) the linked Receipt document so the numbered
      // record is retained for audit; the job timeline already hides voided rows.
      //
      // This MUST run before the payment is deleted: Receipt.paymentId is an
      // onDelete: SetNull FK, so deleting the payment first detaches the receipt
      // and this update then matches zero rows — leaving a live, un-voided,
      // still-printable receipt pointing at nothing.
      await tx.receipt.updateMany({
        where: { orgId, paymentId },
        data: { voidedAt: new Date(), voidReason: "Payment deleted" },
      });

      await tx.payment.deleteMany({ where: { id: paymentId, orgId } });

      // Reverse everything this payment posted (its entry and any later
      // corrections) and the bank or till balance with it, so the deletion
      // doesn't leave the books overstating cash.
      await reversePosting(tx, { orgId, userId: user.id, reference: `pay:${paymentId}`, description: "Reversal — receipt/payment deleted" });

      if (source.invoiceId) {
        const invoice = await tx.invoice.findFirst({ where: { id: source.invoiceId, orgId }, select: { id: true, totalAmount: true, jobId: true } });
        if (invoice) {
          await syncInvoicePaymentState(tx, { orgId, invoiceId: invoice.id, baseCurrency, actorUserId: user.id });
        }
      }

      if (source.saleId) {
        const sale = await tx.sale.findFirst({ where: { id: source.saleId, orgId }, select: { id: true, totalAmount: true } });
        if (sale) {
          await syncSalePaymentState(tx, { orgId, saleId: sale.id });
        }
      }
    });
    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "Payment", entityId: paymentId, action: "RECEIPT_DELETED", summary: "Receipt/payment deleted" });

    revalidatePath("/documents/receipts");
    revalidatePath("/documents/invoices");
  }

  async function shareReceiptWhatsAppAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });
    if (!canOpenPage("/documents/receipts", user)) return;

    const paymentId = String(formData.get("paymentId") ?? "").trim();
    if (!paymentId) return;
    if (ownDocumentsOnly(user) && !(await prisma.payment.findFirst({ where: { id: paymentId, orgId, createdById: user.id }, select: { id: true } }))) return;
    if (!(await recordOnUserBranch(user, orgId, "payment", paymentId))) return;
    await shareReceiptDocument({ orgId, paymentId, channel: "whatsapp" });
    revalidatePath("/documents/receipts");
  }

  async function shareReceiptEmailAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });
    if (!canOpenPage("/documents/receipts", user)) return;

    const paymentId = String(formData.get("paymentId") ?? "").trim();
    if (!paymentId) return;
    if (ownDocumentsOnly(user) && !(await prisma.payment.findFirst({ where: { id: paymentId, orgId, createdById: user.id }, select: { id: true } }))) return;
    if (!(await recordOnUserBranch(user, orgId, "payment", paymentId))) return;
    await shareReceiptDocument({ orgId, paymentId, channel: "email" });
    revalidatePath("/documents/receipts");
  }

  const periodFilter = dateFilterForDocumentPeriod(period, new Date(), org.timezone);

  // A receipt printed for a payment that had no receipt number says "RCPT-" and
  // the start of the payment's id; it is still found by that.
  const legacyIdStart = q ? paymentIdStartFromSearch(q) : null;
  const searchWhere = q
    ? {
        OR: [
          { receipts: { some: { receiptNumber: icontains(q) } } },
          ...(legacyIdStart ? [{ id: { startsWith: legacyIdStart } }] : []),
          { reference: icontains(q) },
          { note: icontains(q) },
          { invoice: { invoiceNumber: icontains(q) } },
          { sale: { saleNumber: icontains(q) } },
        ],
      }
    : {};

  // Sales staff see the receipts they recorded; see lib/nav/page-guards.
  const mine = ownDocumentsOnly(user) ? { createdById: user.id } : {};
  const paymentsWhere = {
    orgId,
    ...branchView.where,
    ...mine,
    ...(periodFilter ? { receivedAt: periodFilter } : {}),
    ...(q ? searchWhere : {}),
  };

  // Whole-dataset KPIs, summed by the database per currency and rate (each
  // group is converted once below) rather than reading every payment ever
  // taken into memory on each visit (owner, 2026-12-20).
  const paymentGroups = (extra: Prisma.PaymentWhereInput = {}) =>
    prisma.payment.groupBy({
      by: ["currency", "exchangeRateToBase", "method", "kind"],
      where: { AND: [paymentsWhere, extra] },
      _sum: { amount: true },
      _count: { _all: true },
    });
  const [receiptsTotal, statsGroups, pageRows] = await Promise.all([
    prisma.payment.count({ where: paymentsWhere }),
    paymentGroups(),
    prisma.payment.findMany({
      where: paymentsWhere,
      orderBy: { receivedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        amount: true,
        currency: true,
        exchangeRateToBase: true,
        method: true,
        reference: true,
        note: true,
        receivedAt: true,
        receipts: { select: { issuedAt: true, receiptNumber: true }, orderBy: { issuedAt: "desc" }, take: 1 },
        sale: { select: { id: true, saleNumber: true, name: true, client: { select: { fullName: true, phone: true, email: true, organization: true } } } },
        invoice: { select: { id: true, invoiceNumber: true, client: { select: { fullName: true, phone: true, email: true, organization: true } }, job: { select: { id: true, jobNumber: true, client: { select: { fullName: true, phone: true, email: true, organization: true } } } } } },
      },
    }),
  ]);
  const payments = pageRows;
  // Tab counts: the search applies, the period is each tab's own.
  const periodCounts = await Promise.all(
    DOCUMENT_PERIOD_OPTIONS.map((o) => {
      const range = dateFilterForDocumentPeriod(o.key, new Date(), org.timezone);
      return prisma.payment.count({ where: { orgId, ...branchView.where, ...mine, ...(range ? { receivedAt: range } : {}), ...(q ? searchWhere : {}) } });
    }),
  );
  const pageView = paginationView(page, receiptsTotal, pageSize);
  const receiptsHrefFilters = { q, period: period !== "all" ? period : "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
    branch: branchView.picked ?? "",
  };
  const receiptsHref = pageHrefBuilder("/documents/receipts", receiptsHrefFilters);
  const receiptsHrefSize = sizeHrefBuilder("/documents/receipts", receiptsHrefFilters);

  const now = new Date();
  const tz = org.timezone;
  const monthStart = startOfMonthIn(now, tz);
  // Money in only: a refund is money out and a write-off (Adjustment) brought
  // none in, so neither adds to the takings (finding 93).
  type PaymentGroup = Awaited<ReturnType<typeof paymentGroups>>[number];
  const isMoneyIn = (g: PaymentGroup) => g.kind !== "REFUND" && g.kind !== "ADJUSTMENT";
  const groupsToBase = (groups: PaymentGroup[]) =>
    groups.filter(isMoneyIn).reduce(
      (sum, g) =>
        sum +
          toBaseAmount({
            amount: Number(g._sum.amount ?? 0),
            currency: normalizeCurrency(g.currency, baseCurrency),
            baseCurrency,
            exchangeRateToBase: g.exchangeRateToBase == null ? null : Number(g.exchangeRateToBase),
          }),
      0,
    );
  const totalAmountBase = groupsToBase(statsGroups);
  const thisMonthGroups = await paymentGroups({ receivedAt: { gte: monthStart } });
  const thisMonthAmountBase = groupsToBase(thisMonthGroups);
  // Money-in receipts this month, as the old row count gave.
  const thisMonthCount = thisMonthGroups.filter(isMoneyIn).reduce((n, g) => n + g._count._all, 0);
  const cashPaymentsCount = statsGroups.filter((g) => g.method === "CASH").reduce((n, g) => n + g._count._all, 0);
  type InvoiceOption = {
    id: string;
    invoiceNumber: string;
    totalAmount: number;
    paidAmount: number;
    currency: string | null;
    exchangeRateToBase: number | null;
    creditNotes: CreditedRow[];
    job: { jobNumber: string; client: { fullName: string; phone: string | null; organization: string | null } | null } | null;
    client: { fullName: string; phone: string | null; organization: string | null } | null;
  };

  type SaleOption = {
    id: string;
    saleNumber: string;
    name: string | null;
    totalAmount: number;
    paidAmount: number;
    currency: string | null;
    exchangeRateToBase: number | null;
    creditNotes: CreditedRow[];
    client: { fullName: string; phone: string | null; organization: string | null } | null;
  };

  const [invoiceOptions, saleOptions]: [InvoiceOption[], SaleOption[]] = await Promise.all([
    db.invoice.findMany({
      where: { ...branchWhere(user), status: { not: "VOID" } },
      orderBy: { issuedAt: "desc" },
      take: 80,
      select: { id: true, invoiceNumber: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT }, job: { select: { jobNumber: true, client: { select: { fullName: true, phone: true, organization: true } } } }, client: { select: { fullName: true, phone: true, organization: true } } },
    }).then((rows: InvoiceOption[]) => rows.filter((invoice) => documentOwed(invoice, baseCurrency).doc.owed > 0)),
    prisma.sale.findMany({
      where: { orgId, ...branchWhere(user), status: { not: "VOID" } },
      orderBy: { createdAt: "desc" },
      take: 80,
      select: { id: true, saleNumber: true, name: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT }, client: { select: { fullName: true, phone: true, organization: true } } },
    }).then((rows: SaleOption[]) => rows.filter((sale) => documentOwed(sale, baseCurrency).doc.owed > 0)),
  ]);
  // Customer first, so the person paying is what you search for and read.
  const paymentSourceGroups: SourceGroup[] = [
    {
      label: "Invoices",
      options: invoiceOptions.map((inv) => {
        const who = clientDisplayName(inv.client ?? inv.job?.client, "No customer");
        return {
          value: `invoice:${inv.id}`,
          label: `${who} — ${inv.invoiceNumber}`,
          hint: `${inv.job?.jobNumber ? inv.job.jobNumber + " · " : ""}due ${formatMoney(documentOwed(inv, baseCurrency).doc.owed, normalizeCurrency(inv.currency, baseCurrency))}`,
          search: [who, inv.client?.phone, inv.job?.client?.phone, inv.invoiceNumber, inv.job?.jobNumber].filter(Boolean).join(" "),
        };
      }),
    },
    {
      label: "Sales",
      options: saleOptions.map((sale) => {
        const who = saleCustomerName(sale, "Walk-in");
        return {
          value: `sale:${sale.id}`,
          label: `${who} — ${sale.saleNumber}`,
          hint: `due ${formatMoney(documentOwed(sale, baseCurrency).doc.owed, normalizeCurrency(sale.currency, baseCurrency))}`,
          search: [who, sale.client?.phone, sale.saleNumber].filter(Boolean).join(" "),
        };
      }),
    },
  ].filter((g) => g.options.length > 0);

  type PaymentRow = (typeof payments)[number];

  function paymentLabel(p: PaymentRow) {
    return p.invoice?.job?.jobNumber
      ? `${sw.staged ? "Job" : "Repair"} ${p.invoice.job.jobNumber}`
      : p.sale?.saleNumber
        ? `Sale ${p.sale.saleNumber}`
        : p.invoice?.invoiceNumber
          ? `Invoice ${p.invoice.invoiceNumber}`
          : "Payment";
  }

  function paymentLinkHref(p: PaymentRow) {
    return p.invoice?.job?.id ? `/jobs/${linkRef(p.invoice.job.jobNumber, p.invoice.job.id)}` : p.sale?.id ? `/pos/${linkRef(p.sale.saleNumber, p.sale.id)}` : null;
  }

  /** The payer's number and email: the job's client, the invoice's, or the sale's. */
  function payerContact(p: PaymentRow) {
    const client = p.invoice?.job?.client ?? p.invoice?.client ?? p.sale?.client ?? null;
    return { phone: client?.phone ?? null, email: client?.email ?? null };
  }

  function payerName(p: PaymentRow) {
    if (p.sale) return saleCustomerName(p.sale, "Walk-in");
    return clientDisplayName(p.invoice?.job?.client ?? p.invoice?.client, "No customer");
  }

  const periodHref = (key: string, query: string) => {
    const sp = new URLSearchParams();
    if (key !== "all") sp.set("period", key);
    if (query) sp.set("q", query);
    if (pageSize !== PAGE_SIZE) sp.set("size", String(pageSize));
    if (branchView.picked) sp.set("branch", branchView.picked);
    const qs = sp.toString();
    return qs ? `/documents/receipts?${qs}` : "/documents/receipts";
  };

  const primaryAction = (phone: boolean) =>
    paymentSourceGroups.length > 0 ? (
      <CreateReceiptDialog
        sourceGroups={paymentSourceGroups}
        baseCurrency={baseCurrency}
        paymentMethods={[...PAYMENT_METHODS]}
        action={createReceiptAction}
        // Two triggers (desktop, phone); only one may open itself from ?new=1.
        initialOpen={phone ? false : createMode}
        triggerClassName={phone
          ? "btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold"
          : "btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold"}
      />
    ) : (
      <Link href="/documents/invoices" className={phone
        ? "btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold"
        : "btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold"}>
        Create Invoice
      </Link>
    );

  // One quiet menu per row; opening the source and the PDF live inside it.
  const rowMenu = (p: PaymentRow) => {
    const linkHref = paymentLinkHref(p);
    const { phone: recipientPhone, email: recipientEmail } = payerContact(p);
    return (
      <RowActionsMenu label="Receipt actions">
        <ContactMenuItems phone={recipientPhone} email={recipientEmail} />
        {recipientPhone || recipientEmail ? <MenuSection label="This receipt" /> : null}
        <div className="py-1 text-left">
          <MenuActionLink href={`/documents/receipts/${linkRef(p.receipts[0]?.receiptNumber, p.id)}`} icon="open">
            Open receipt
          </MenuActionLink>
          {linkHref ? (
            <MenuActionLink href={linkHref} icon="open">
              Open {p.sale ? "sale" : "repair"}
            </MenuActionLink>
          ) : null}
          <DocumentPreviewButton pdfUrl={`/api/payments/${p.id}/receipt`} title="Receipt" />
          <MenuActionLink href={`/api/payments/${p.id}/receipt?download=1`} external icon="receipt" tone="success">
            Download PDF
          </MenuActionLink>
        </div>
        <DocumentShareMenuSection
          hiddenFieldName="paymentId"
          hiddenFieldValue={p.id}
          recipientPhone={recipientPhone}
          recipientEmail={recipientEmail}
          whatsAppAction={shareReceiptWhatsAppAction}
          emailAction={shareReceiptEmailAction}
          emailLabel="Email receipt"
          pdfHref={`/api/payments/${p.id}/receipt`}
        />
        {canVoid ? (
          <MenuActionLink href={editHref(p.id)} icon="edit">
            Edit receipt
          </MenuActionLink>
        ) : null}
        {canVoid ? (
          <MenuDestructiveRow>
            <form action={deleteReceiptAction}>
              <input type="hidden" name="paymentId" value={p.id} />
              <ConfirmSubmitButton message="Delete this receipt/payment? Totals will be recalculated." className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-600 transition hover:bg-red-500/10 hover:text-red-700">Delete receipt</ConfirmSubmitButton>
            </form>
          </MenuDestructiveRow>
        ) : null}
      </RowActionsMenu>
    );
  };

  return (
    <section className="space-y-4">
      <FormErrorBanner message={params.error} />
      {branchView.showPicker ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}
      <StatCards
        columns={can.viewAccountsSummary(user) ? 4 : 2}
        cards={[
          { label: "Receipts", value: receiptsTotal, sub: `this month: ${thisMonthCount}` },
          // Business-wide takings are for managers and finance, not the desk.
          ...(can.viewAccountsSummary(user) ? [
            { label: "Total Amount", value: formatMoney(totalAmountBase, baseCurrency) },
            { label: "This Month", value: formatMoney(thisMonthAmountBase, baseCurrency) },
          ] : []),
          { label: "Cash", value: cashPaymentsCount, sub: "paid in cash" },
        ]}
      />

      <DocListToolbar
        action="/documents/receipts"
        q={q}
        hidden={{ period: period !== "all" ? period : "", size: pageSize !== PAGE_SIZE ? String(pageSize) : "", branch: branchView.picked ?? "" }}
        clearHref={periodHref(period, "")}
        label="Search receipts"
        placeholder="Search receipt #, reference, invoice # or sale #"
        phonePlaceholder="Search receipts"
        navLabel="Filter by period"
        tabs={DOCUMENT_PERIOD_OPTIONS.map((o, i) => ({
          key: o.key,
          label: o.label.charAt(0) + o.label.slice(1).toLowerCase(),
          href: periodHref(o.key, q),
          active: period === o.key,
          count: periodCounts[i],
        }))}
        extra={
          can.exportMoney(user) ? <a
            href={`/api/lists/export?${new URLSearchParams({ type: "payments", ...(q ? { q } : {}), ...(period !== "all" ? { period } : {}), ...(branchView.picked ? { branch: branchView.picked } : {}) }).toString()}`}
            className="px-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
            title="Download the payments in this list as a spreadsheet file"
          >
            Export
          </a> : null
        }
        primary={primaryAction(false)}
        phonePrimary={primaryAction(true)}
      />

      {/* Phone rows: who paid and how much, then what it was for. */}
      <div className="overflow-hidden xl:overflow-clip rounded-xl border border-[var(--line)] bg-[var(--panel)] md:hidden">
        {payments.map((p, i) => {
          const currency = normalizeCurrency(p.currency, baseCurrency);
          return (
            <div key={p.id} className={`relative ${i > 0 ? "border-t border-[var(--line)]" : ""}`}>
              <Link href={`/documents/receipts/${linkRef(p.receipts[0]?.receiptNumber, p.id)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="line-clamp-2 text-[0.9375rem] font-semibold text-[var(--ink)]">{payerName(p)}</p>
                  <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{formatMoney(p.amount, currency)}</p>
                </div>
                <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                  {paymentLabel(p)} · {enumLabel(p.method)} · {formatEATDate(p.receivedAt)}
                </p>
              </Link>
              {/* Outside the row link, so a tap dials instead of opening the receipt. */}
              {payerContact(p).phone ? (
                <div className="-mt-2 px-4 pb-2 pr-14">
                  <PhoneLinks phone={payerContact(p).phone} />
                </div>
              ) : null}
              <div className="absolute right-2 top-1/2 -translate-y-1/2">{rowMenu(p)}</div>
            </div>
          );
        })}
        {payments.length === 0 ? <DocumentEmptyState message="No receipts yet. Record a payment with New receipt." /> : null}
      </div>

      <div className="hidden md:block">
        <DataTable stickyHeader
          rows={payments}
          getRowKey={(p) => p.id}
          empty="No receipts yet. Record a payment with New receipt."
          columns={[
            {
              // Who paid first and bold; the receipt number quiet under it.
              key: "customer",
              header: "Customer",
              className: "min-w-[200px]",
              cell: (p) => (
                <div className="min-w-0">
                  <Link href={`/documents/receipts/${linkRef(p.receipts[0]?.receiptNumber, p.id)}`} className="group/link block min-w-0">
                    <span className="block truncate font-semibold text-[var(--ink)] group-hover/link:underline">{payerName(p)}</span>
                    {p.receipts[0]?.receiptNumber ? (
                      <span className="mono block truncate whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)]">{docNo(p.receipts[0].receiptNumber)}</span>
                    ) : null}
                  </Link>
                  {payerContact(p).phone ? <PhoneLinks phone={payerContact(p).phone} /> : null}
                </div>
              ),
            },
            {
              key: "for",
              header: "For",
              cell: (p) => {
                const label = paymentLabel(p);
                const linkHref = paymentLinkHref(p);
                return linkHref ? (
                  <Link href={linkHref} className="whitespace-nowrap text-[var(--ink)] transition hover:text-[var(--accent)]">
                    {label}
                  </Link>
                ) : (
                  <span className="whitespace-nowrap text-[var(--ink-muted)]">{label}</span>
                );
              },
            },
            {
              key: "method",
              header: "Method",
              className: "whitespace-nowrap text-[var(--ink-muted)]",
              cell: (p) => enumLabel(p.method),
            },
            {
              key: "reference",
              header: "Reference",
              headerClassName: "hidden xl:table-cell",
              className: "hidden text-[var(--ink-muted)] xl:table-cell",
              cell: (p) => p.reference ?? "—",
            },
            {
              key: "date",
              header: "Date",
              className: "whitespace-nowrap text-[var(--ink-muted)]",
              cell: (p) => (
                <>
                  {formatEATDate(p.receivedAt)} <span className="text-[0.75rem]">{formatEATTime(p.receivedAt)}</span>
                </>
              ),
            },
            {
              key: "amount",
              header: "Amount",
              align: "right",
              className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
              cell: (p) => formatMoney(p.amount, normalizeCurrency(p.currency, baseCurrency)),
            },
          ]}
          actions={(p) => rowMenu(p)}
        />
      </div>

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="receipts"
        hrefForPage={receiptsHref}
          pageSize={pageSize}
          hrefForSize={receiptsHrefSize}
      />

      {editPayment ? (
        <EditDialog title="Edit receipt" closeHref={`/documents/receipts${branchQuery(branchView, "?")}`}>
          <form action={updateReceiptAction} className="space-y-3">
            <input type="hidden" name="paymentId" value={editPayment.id} />
            <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Date paid
              <input name="paidOn" type="date" max={eatDateKey()} defaultValue={eatDateKey(new Date(editPayment.receivedAt))} className="mt-1 h-10 w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm outline-none focus:border-[var(--accent)]/50" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Amount
                <input name="amount" required type="number" min="0.01" step="0.01" defaultValue={editPayment.amount} className="mt-1 h-10 w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm outline-none focus:border-[var(--accent)]/50" />
              </label>
              <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Method
                <select aria-label="Method" name="method" defaultValue={editPayment.method} className="mt-1 h-10 w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm outline-none focus:border-[var(--accent)]/50">
                  {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{enumLabel(m)}</option>)}
                </select>
              </label>
            </div>
            <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Reference
              <input aria-label="Reference" name="reference" defaultValue={editPayment.reference ?? ""} placeholder="Optional" className="mt-1 h-10 w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm outline-none focus:border-[var(--accent)]/50" />
            </label>
            <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Note
              <textarea name="note" defaultValue={editPayment.note ?? ""} placeholder="Optional" rows={3} className="mt-1 w-full resize-none rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]/50" />
            </label>
            <SubmitButton bare className="btn-premium h-10 w-full rounded-lg px-3 text-sm font-bold">Save receipt</SubmitButton>
          </form>
        </EditDialog>
      ) : null}
    </section>
  );
}
