import { linkRef } from "@/lib/routing/short-ref";
import { endOfMonthIn, startOfMonthIn } from "@/lib/date-ranges";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { formatMoney } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { prisma, toClientSafe } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { resolveBranchView } from "@/lib/reports/branch-view";
import { recordOnUserBranch } from "../branch-access";
import { requireModule, OrgModule, assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { RowActionsMenu, MenuActionButton, MenuActionLink, MenuDestructiveRow, MenuSection, MenuSharePdfButton } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { DocumentPreviewButton } from "@/components/documents/DocumentPreviewButton";
import { issueRefund, refundLimitMessage, RefundOverLimit } from "@/lib/commercial/refunds";
import { creditNoteRefusalMessage, issueCreditNote, receiveReturnedItems } from "@/lib/commercial/credit-notes";
import { refundableOnCreditNotes } from "@/lib/commercial/refundable";
import { creditNoteParent } from "@/lib/commercial/credit-note-parent";
import { parseCreditNoteSourceKey } from "@/lib/commercial/credit-note-source";
import { syncInvoicePaymentState, syncSalePaymentState } from "@/lib/commercial/payment-sync";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { shareCreditNoteDocument } from "@/lib/notifications/share-document";
import { notifyCreditNoteIssued, notifyRefundIssued } from "@/lib/notifications";
import { CreateCreditNoteDialog } from "./CreateCreditNoteDialog";
import { PAYMENT_METHODS, formatPaymentMethodLabel, parsePaymentMethod } from "@/lib/constants/payment-methods";
import { formatEATMediumDate, eatDateKey } from "@/lib/date-eat";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { listHref, periodFilter } from "@/lib/documents/list-query";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";

import { clientDisplayName } from "@/lib/client-name";
import { flash, flashError } from "@/lib/flash";
import { icontains } from "@/lib/db/search";
import { docNo } from "@/lib/document-number-display";
import { readFailed } from "@/lib/read-failed";
export const dynamic = "force-dynamic";

/** Units of one parent line being returned; the whole line when the form names no quantity. */
function returnQuantity(formData: FormData, lineId: string): number | null {
  const raw = formData.get(`quantity:${lineId}`);
  if (raw === null || String(raw).trim() === "") return null;
  const quantity = Number(String(raw).trim());
  return Number.isFinite(quantity) ? Math.max(0, quantity) : null;
}

export default async function CreditNotesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filter?: string; period?: string; page?: string; size?: string; error?: string; source?: string; branch?: string }>;
}) {
  await requireModule(OrgModule.INVOICING);
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  if (!can.viewFinancials(user) && !["ADMIN", "OPS", "MANAGER"].includes(user.role)) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const q = (params.q ?? "").trim();
  const filter = params.filter ?? "all";
  const periodFilter_ = params.period ?? "all";
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  // ADR-012: someone who sees every branch may narrow the list to one, as on
  // the Jobs list. Only a view filter: actions and the new-credit-note sources
  // keep the person's own limit.
  const branchView = await resolveBranchView(orgId, user, params.branch);
  const listQuery = { q, filter, period: periodFilter_, branch: branchView.picked ?? "" };
  const errorMessage = (params.error ?? "").trim();
  const nowCN = new Date();
  const tz = org.timezone;
  const cnThisMonthStart = startOfMonthIn(nowCN, tz);
  const cnLastMonthStart = startOfMonthIn(nowCN, tz, -1);
  const cnLastMonthEnd = endOfMonthIn(nowCN, tz, -1);

  // ── Server actions ───────────────────────────────────────────────────────────

  async function markItemsReceivedAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    // Restoring stock moves inventory: inventory grant required, not just
    // financial visibility.
    if (!can.manageInventory(user)) return;
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });

    const creditNoteId = String(formData.get("creditNoteId") ?? "").trim();
    const note = String(formData.get("note") ?? "").trim();
    if (!creditNoteId) return;
    if (!(await recordOnUserBranch(user, orgId, "creditNote", creditNoteId))) return;

    // Claimed before any stock moves, so a double submit restocks once:
    // lib/commercial/credit-notes.ts.
    const received = await prisma.$transaction((tx) => receiveReturnedItems(tx, { orgId, userId: user.id, creditNoteId, note }));
    if (received.status !== "RECEIVED") return;
    const cn = { creditNoteNumber: received.creditNoteNumber };
    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "CreditNote",
      entityId: creditNoteId,
      action: "CREDIT_NOTE_ITEMS_RECEIVED",
      summary: `Returned items marked received for credit note ${cn.creditNoteNumber}`,
    });
    revalidatePath("/documents/credit-notes");
    redirect(flash("/documents/credit-notes", "Items received updated"));
  }

  async function issueRefundFromCreditNoteAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!["ADMIN", "OPS", "MANAGER"].includes(user.role)) return;
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });

    const creditNoteId = String(formData.get("creditNoteId") ?? "").trim();
    const amountRaw = Number(String(formData.get("amount") ?? "").trim());
    const methodRaw = String(formData.get("method") ?? "CASH").trim();
    const reference = String(formData.get("reference") ?? "").trim();
    const note = String(formData.get("note") ?? "").trim();
    if (!creditNoteId) return;
    if (!(await recordOnUserBranch(user, orgId, "creditNote", creditNoteId))) return;
    if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
      redirect(`/documents/credit-notes?error=${encodeURIComponent("Enter a refund amount greater than zero.")}`);
    }

    const method = parsePaymentMethod(methodRaw, "CASH");
    const rawRate = String(formData.get("exchangeRateToBase") ?? "").replace(/,/g, "").trim();
    // Both ceilings (the credit note, and what the customer actually paid),
    // the duplicate check and the ledger entry: lib/commercial/refunds.ts.
    const result = await prisma.$transaction((tx) =>
      issueRefund(tx, {
        orgId,
        userId: user.id,
        baseCurrency: org.baseCurrency,
        source: { type: "creditNote", id: creditNoteId },
        amount: amountRaw,
        exchangeRateToBase: rawRate ? Number(rawRate) : null,
        method,
        reference,
        note,
      }),
    ).catch((error) => {
      if (error instanceof RefundOverLimit) return { status: "RACED" as const, message: error.message };
      throw error;
    });
    if (result.status === "NOT_FOUND") return;
    if (result.status === "RACED") redirect(`/documents/credit-notes?error=${encodeURIComponent(result.message)}`);
    if (result.status === "RATE_REQUIRED") {
      redirect(`/documents/credit-notes?error=${encodeURIComponent(`Enter the exchange rate for this ${result.currency} refund.`)}`);
    }
    if (result.status === "OVER_LIMIT") redirect(`/documents/credit-notes?error=${encodeURIComponent(refundLimitMessage(result))}`);
    if (result.status === "DUPLICATE") {
      revalidatePath("/documents/credit-notes");
      redirect(flash("/documents/credit-notes", "Refund from credit note issued"));
    }
    const refund = { id: result.refundId };
    const cn = { currency: result.currency, creditNoteNumber: result.creditNoteNumber ?? "" };
    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "Refund",
      entityId: refund.id,
      action: "REFUND_CREATED",
      summary: `Refund ${formatMoney(amountRaw, cn.currency)} from credit note ${cn.creditNoteNumber}`,
    });
    notifyRefundIssued({
      orgId,
      creditNoteNumber: cn.creditNoteNumber,
      clientName: `CN ${cn.creditNoteNumber}`,
      amount: amountRaw,
      actorName: user.name ?? user.email ?? "Unknown",
    }).catch(() => {});
    revalidatePath("/documents/credit-notes");
    revalidatePath("/documents/refunds");
    redirect(flash("/documents/credit-notes", "Refund from credit note issued"));
  }

  async function shareCreditNoteWhatsAppAction(formData: FormData) {
    "use server";
    const { user, orgId, org: sendOrg } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: sendOrg.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(user) || ["ADMIN", "OPS", "MANAGER"].includes(user.role))) return;

    const creditNoteId = String(formData.get("creditNoteId") ?? "").trim();
    if (!creditNoteId) return;
    if (!(await recordOnUserBranch(user, orgId, "creditNote", creditNoteId))) return;
    await shareCreditNoteDocument({ orgId, creditNoteId, channel: "whatsapp" });
    revalidatePath("/documents/credit-notes");
    redirect(flash("/documents/credit-notes", "Saved"));
  }

  async function shareCreditNoteEmailAction(formData: FormData) {
    "use server";
    const { user, orgId, org: sendOrg } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: sendOrg.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(user) || ["ADMIN", "OPS", "MANAGER"].includes(user.role))) return;

    const creditNoteId = String(formData.get("creditNoteId") ?? "").trim();
    if (!creditNoteId) return;
    if (!(await recordOnUserBranch(user, orgId, "creditNote", creditNoteId))) return;
    await shareCreditNoteDocument({ orgId, creditNoteId, channel: "email" });
    revalidatePath("/documents/credit-notes");
    redirect(flash("/documents/credit-notes", "Saved"));
  }

  async function createCreditNoteAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!["ADMIN", "OPS", "MANAGER"].includes(user.role)) return;
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    // The picker posts "sale:<id>" or "invoice:<id>". The bare saleId form is
    // still accepted so an older cached page keeps working.
    const rawSource = String(formData.get("sourceKey") ?? "").trim() || `sale:${String(formData.get("saleId") ?? "").trim()}`;
    const source = parseCreditNoteSourceKey(rawSource);
    const reason = String(formData.get("reason") ?? "").trim();
    const itemIds = formData.getAll("itemId").map((value) => String(value)).filter(Boolean);
    if (!source) return;
    if (!(await recordOnUserBranch(user, orgId, source.kind, source.id))) return;
    if (!reason) {
      redirect(`/documents/credit-notes?error=${encodeURIComponent("Give a reason for the return — it appears on the credit note.")}`);
    }
    if (!itemIds.length) {
      redirect(`/documents/credit-notes?error=${encodeURIComponent("Pick at least one item to return.")}`);
    }

    // Valuation, the cumulative cap, numbering and the parent's paid state:
    // lib/commercial/credit-notes.ts.
    const issued = await prisma.$transaction((tx) =>
      issueCreditNote(tx, {
        orgId,
        userId: user.id,
        baseCurrency: org.baseCurrency,
        source,
        reason,
        returns: itemIds.map((lineId) => ({ lineId, quantity: returnQuantity(formData, lineId) })),
      }),
    );
    if (issued.status === "DUPLICATE") {
      revalidatePath("/documents/credit-notes");
      redirect(flash("/documents/credit-notes", "Credit note created"));
    }
    if (issued.status !== "ISSUED") {
      redirect(`/documents/credit-notes?error=${encodeURIComponent(creditNoteRefusalMessage(issued, formatMoney))}`);
    }
    const { creditNoteId, creditNoteNumber, totalAmount } = issued;
    const parent = { reference: issued.parentReference };
    const parentCurrency = issued.currency;
    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "CreditNote",
      entityId: creditNoteId,
      action: "CREDIT_NOTE_CREATED",
      summary: `Credit note ${creditNoteNumber} for ${parent.reference} (${formatMoney(totalAmount, parentCurrency)})`,
    });
    notifyCreditNoteIssued({
      orgId,
      creditNoteNumber,
      clientName: parent.reference,
      amount: totalAmount,
      actorName: user.name ?? user.email ?? "Unknown",
    }).catch(() => {});
    revalidatePath("/documents/credit-notes");
    redirect(flash("/documents/credit-notes", "Credit note created"));
  }

  // One-click "Return & refund now": the common case where a customer brings an
  // item back, you put it on the shelf, and you hand the money over — previously
  // three separate submits (create CN → mark received → issue refund). This runs
  // all three in a single transaction: create the credit note, restock the
  // returned items, and issue the FULL refund. The granular actions above stay
  // for partial/staged returns (return now, refund later, etc.).
  async function returnAndRefundAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!["ADMIN", "OPS", "MANAGER"].includes(user.role)) return;
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });

    const rawSource = String(formData.get("sourceKey") ?? "").trim() || `sale:${String(formData.get("saleId") ?? "").trim()}`;
    const source = parseCreditNoteSourceKey(rawSource);
    const reason = String(formData.get("reason") ?? "").trim();
    const itemIds = formData.getAll("itemId").map((value) => String(value)).filter(Boolean);
    const methodRaw = String(formData.get("method") ?? "CASH").trim();
    const reference = String(formData.get("reference") ?? "").trim();
    if (!source) return;
    if (!(await recordOnUserBranch(user, orgId, source.kind, source.id))) return;
    if (!reason) {
      redirect(`/documents/credit-notes?error=${encodeURIComponent("Give a reason for the return — it appears on the credit note.")}`);
    }
    if (!itemIds.length) {
      redirect(`/documents/credit-notes?error=${encodeURIComponent("Pick at least one item to return.")}`);
    }

    const method = parsePaymentMethod(methodRaw, "CASH");
    const rawRate = String(formData.get("exchangeRateToBase") ?? "").replace(/,/g, "").trim();

    let creditNoteNumber = "";
    let creditNoteId = "";
    let refundId = "";
    let refundedAmount = 0;
    let totalAmount = 0;
    let parentCurrency = org.baseCurrency;
    let parent = { reference: "" };
    // Thrown to roll the credit note back when the refund cannot be issued.
    class ReturnRefused extends Error {}
    await prisma.$transaction(async (tx) => {
      // The credit note, with the items straight back on the shelf
      // (lib/commercial/credit-notes.ts).
      const issued = await issueCreditNote(tx, {
        orgId,
        userId: user.id,
        baseCurrency: org.baseCurrency,
        source,
        reason,
        returns: itemIds.map((lineId) => ({ lineId, quantity: returnQuantity(formData, lineId) })),
        receivedBack: true,
      });
      if (issued.status === "DUPLICATE") throw new ReturnRefused("");
      if (issued.status !== "ISSUED") throw new ReturnRefused(creditNoteRefusalMessage(issued, formatMoney));
      ({ creditNoteId, creditNoteNumber, totalAmount } = issued);
      parentCurrency = issued.currency;
      parent = { reference: issued.parentReference };
      const exchangeRateToBase = rawRate ? Number(rawRate) : null;

      // Pay back the credited value, up to what may go back (issue #21): on
      // a part-paid document the credit first settles what is still owed, and
      // only the rest is cash. The credit note stands either way.
      const refunded = await issueRefund(tx, {
        orgId,
        userId: user.id,
        baseCurrency: org.baseCurrency,
        source: { type: "creditNote", id: creditNoteId },
        amount: totalAmount,
        exchangeRateToBase,
        method,
        reference,
        capToRefundable: true,
      });
      if (refunded.status === "ISSUED") {
        refundId = refunded.refundId;
        refundedAmount = refunded.amount;
      } else if (refunded.status === "OVER_LIMIT") {
        // Nothing to pay back; the credit note stands and has already
        // updated the parent's paid state.
      } else if (refunded.status === "RATE_REQUIRED") {
        throw new ReturnRefused(`Enter the exchange rate for this ${refunded.currency} refund.`);
      } else {
        throw new ReturnRefused("The refund for this return could not be issued. Reload and try again.");
      }
    }).catch((error) => {
      if (!(error instanceof ReturnRefused)) throw error;
      if (!error.message) {
        revalidatePath("/documents/credit-notes");
        redirect("/documents/credit-notes");
      }
      redirect(`/documents/credit-notes?error=${encodeURIComponent(error.message)}`);
    });

    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "CreditNote", entityId: creditNoteId, action: "CREDIT_NOTE_CREATED", summary: `Credit note ${creditNoteNumber} for ${parent.reference} — returned & refunded (${formatMoney(totalAmount, parentCurrency)})` });
    if (refundId) {
      await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "Refund", entityId: refundId, action: "REFUND_CREATED", summary: `Refund ${formatMoney(refundedAmount, parentCurrency)} from credit note ${creditNoteNumber}` });
    }
    notifyCreditNoteIssued({ orgId, creditNoteNumber, clientName: parent.reference, amount: totalAmount, actorName: user.name ?? user.email ?? "Unknown" }).catch(() => {});
    if (refundId) {
      notifyRefundIssued({ orgId, creditNoteNumber, clientName: `CN ${creditNoteNumber}`, amount: refundedAmount, actorName: user.name ?? user.email ?? "Unknown" }).catch(() => {});
    }
    revalidatePath("/documents/credit-notes");
    revalidatePath("/documents/refunds");
    redirect(flash(
      "/documents/credit-notes",
      !refundId
        ? "Credit note saved. Nothing was refunded: the credit settles what was still owed"
        : refundedAmount + 0.005 < totalAmount
          ? `Credit note saved. ${formatMoney(refundedAmount, parentCurrency)} refunded; the rest settles what was still owed`
          : "Saved",
    ));
  }

  async function updateCreditNoteDateAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(user) || ["ADMIN", "OPS"].includes(user.role))) redirect("/dashboard");
    const id = String(formData.get("creditNoteId") ?? "").trim();
    const issueDateRaw = String(formData.get("issueDate") ?? "").trim();
    if (!id || !issueDateRaw) return;
    await prisma.creditNote.updateMany({ where: { id, orgId, ...branchWhere(user) }, data: { issuedAt: new Date(issueDateRaw) } });
    revalidatePath("/documents/credit-notes");
    redirect(flash("/documents/credit-notes", "Credit note date updated"));
  }

  async function deleteCreditNoteAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (user.role !== "ADMIN") return;

    const id = String(formData.get("id") ?? "").trim();
    if (!id) return;

    const cn = await prisma.creditNote.findFirst({
      where: { id, orgId, ...branchWhere(user) },
      select: { id: true, creditNoteNumber: true, totalAmount: true, currency: true, saleId: true, invoiceId: true, itemsReceivedBackAt: true, sale: { select: { status: true } }, refunds: { select: { id: true } } },
    });
    if (!cn || cn.refunds.length > 0) return;
    // Its goods are back in stock and their cost is off the books, or it is
    // what voided a sale: deleting it would leave both behind (finding 49).
    if (cn.itemsReceivedBackAt || cn.sale?.status === "VOID") {
      redirect(flashError("/documents/credit-notes", `${cn.creditNoteNumber} has its goods back in stock${cn.sale?.status === "VOID" ? " and voided a sale" : ""}, so it stays.`));
    }

    // The parent's paid/returned state counts this credit, so it is recomputed
    // in the same transaction rather than left settled by a credit that is gone.
    const baseCurrency = (await prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } }))?.baseCurrency ?? "UGX";
    await prisma.$transaction(async (tx) => {
      await tx.creditNote.delete({ where: { id } });
      if (cn.saleId) await syncSalePaymentState(tx, { orgId, saleId: cn.saleId });
      else if (cn.invoiceId) await syncInvoicePaymentState(tx, { orgId, invoiceId: cn.invoiceId, baseCurrency, actorUserId: user.id });
    });
    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "CreditNote",
      entityId: id,
      action: "CREDIT_NOTE_DELETED",
      summary: `Credit note ${cn.creditNoteNumber} deleted (${formatMoney(cn.totalAmount, cn.currency)})`,
      before: { creditNoteNumber: cn.creditNoteNumber, totalAmount: cn.totalAmount },
    });
    revalidatePath("/documents/credit-notes");
    redirect(flash("/documents/credit-notes", "Credit note deleted"));
  }

  // ── Data ─────────────────────────────────────────────────────────────────────

  const creditNotesWhere = {
    orgId,
    ...branchView.where,
    ...(filter === "pending" ? { itemsReceivedBackAt: null } : {}),
    ...(filter === "received" ? { itemsReceivedBackAt: { not: null } } : {}),
    ...(periodFilter_ === "this_month" ? { issuedAt: { gte: cnThisMonthStart } } : {}),
    ...(periodFilter_ === "last_month" ? { issuedAt: { gte: cnLastMonthStart, lte: cnLastMonthEnd } } : {}),
    ...(q
      ? {
          // Search by who as well as by number, across both kinds of parent —
          // people look for "Omega", not for INV-EIS-05/2025/0008.
          OR: [
            { creditNoteNumber: icontains(q) },
            { reason: icontains(q) },
            { sale: { saleNumber: icontains(q) } },
            // A walk-in sale is found by the name the till typed on it.
            { sale: { name: icontains(q) } },
            { sale: { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } } },
            { invoice: { invoiceNumber: icontains(q) } },
            { invoice: { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } } },
            { invoice: { job: { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } } } },
          ],
        }
      : {}),
  };

  const [creditNotesTotal, totalValueResult, pendingReturnResult, creditNotes, newestSales, newestInvoices] = await Promise.all([
    prisma.creditNote.count({ where: creditNotesWhere }).catch(readFailed("(app)/documents/credit-notes/page.tsx", 0)),
    // Whole-dataset KPIs (value/pending/refunded) via aggregate — no contact rows loaded.
    prisma.creditNote.aggregate({
      where: creditNotesWhere,
      _sum: { totalAmount: true },
    }).catch(() => ({ _sum: { totalAmount: null } })),
    prisma.creditNote.count({
      where: { ...creditNotesWhere, itemsReceivedBackAt: null },
    }).catch(readFailed("(app)/documents/credit-notes/page.tsx", 0)),
    prisma.creditNote.findMany({
      where: creditNotesWhere,
      include: {
        sale: { select: { saleNumber: true, name: true, client: { select: { fullName: true, phone: true, email: true, organization: true } } } },
        invoice: {
          select: {
            invoiceNumber: true,
            client: { select: { fullName: true, phone: true, email: true, organization: true } },
            job: { select: { jobNumber: true, client: { select: { fullName: true, phone: true, email: true, organization: true } } } },
          },
        },
        items: { select: { description: true, quantity: true, unitPrice: true, lineTotal: true } },
        refunds: { select: { amount: true, method: true, refundedAt: true } },
        itemsReceivedBackBy: { select: { name: true } },
      },
      orderBy: { issuedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }).catch(readFailed("(app)/documents/credit-notes/page.tsx", [])),
    prisma.sale.findMany({
      // OPEN included: goods sold on credit get returned too, and the credit
      // note is what reduces the balance still owed. Refunds are separately
      // capped by cash actually received, so nothing is paid out that was
      // never taken in.
      where: { orgId, ...branchWhere(user), status: { in: ["OPEN", "PAID", "PARTIALLY_RETURNED"] } },
      select: {
        id: true,
        saleNumber: true,
        name: true,
        totalAmount: true,
        currency: true,
        client: { select: { fullName: true, phone: true, organization: true } },
        items: { select: { id: true, description: true, quantity: true, unitPrice: true, lineTotal: true }, orderBy: { createdAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }).catch(readFailed("(app)/documents/credit-notes/page.tsx", [])),
    // Invoices are creditable too — a repair or service that has to be given
    // back. Settlement is not the test: a customer on 30-day terms who returns
    // goods needs the balance credited before the due date, which is exactly
    // when the invoice is unpaid.
    prisma.invoice.findMany({
      where: { orgId, ...branchWhere(user), status: { not: "VOID" } },
      select: {
        id: true,
        invoiceNumber: true,
        totalAmount: true,
        currency: true,
        client: { select: { fullName: true, phone: true, organization: true } },
        job: { select: { jobNumber: true, client: { select: { fullName: true, phone: true, organization: true } } } },
        lines: { select: { id: true, description: true, quantity: true, unitPrice: true, lineTotal: true }, orderBy: { createdAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }).catch(readFailed("(app)/documents/credit-notes/page.tsx", [])),
  ]);

  // Opened from an invoice or sale ("Issue credit note"): the lists above hold
  // only the 50 newest, so an older document is added or the dialog cannot
  // start on it.
  const eligibleSales = [...newestSales];
  const eligibleInvoices = [...newestInvoices];
  const presetSource = parseCreditNoteSourceKey(params.source ?? "");
  if (presetSource?.kind === "invoice" && !eligibleInvoices.some((i) => i.id === presetSource.id)) {
    const inv = await prisma.invoice.findFirst({
      where: { id: presetSource.id, orgId, ...branchWhere(user), status: { not: "VOID" } },
      select: {
        id: true,
        invoiceNumber: true,
        totalAmount: true,
        currency: true,
        client: { select: { fullName: true, phone: true, organization: true } },
        job: { select: { jobNumber: true, client: { select: { fullName: true, phone: true, organization: true } } } },
        lines: { select: { id: true, description: true, quantity: true, unitPrice: true, lineTotal: true }, orderBy: { createdAt: "asc" } },
      },
    }).catch(readFailed("(app)/documents/credit-notes/page.tsx", null));
    if (inv) eligibleInvoices.unshift(inv);
  }
  if (presetSource?.kind === "sale" && !eligibleSales.some((x) => x.id === presetSource.id)) {
    const sale = await prisma.sale.findFirst({
      where: { id: presetSource.id, orgId, ...branchWhere(user), status: { in: ["OPEN", "PAID", "PARTIALLY_RETURNED"] } },
      select: {
        id: true,
        saleNumber: true,
        name: true,
        totalAmount: true,
        currency: true,
        client: { select: { fullName: true, phone: true, organization: true } },
        items: { select: { id: true, description: true, quantity: true, unitPrice: true, lineTotal: true }, orderBy: { createdAt: "asc" } },
      },
    }).catch(readFailed("(app)/documents/credit-notes/page.tsx", null));
    if (sale) eligibleSales.unshift(sale);
  }

  // Cash each credit note may still hand back: a write-off of an unpaid
  // invoice brought no money in, so it offers no refund.
  const refundableByNote = await refundableOnCreditNotes({ orgId, baseCurrency: org.baseCurrency, creditNotes });
  const totalValue = Number(totalValueResult._sum.totalAmount ?? 0);
  const pendingReturn = pendingReturnResult;
  const currency = org.baseCurrency;
  const pageView = paginationView(page, creditNotesTotal, pageSize);
  const creditNotesHrefFilters = {
    q,
    filter: filter !== "all" ? filter : "",
    period: periodFilter_ !== "all" ? periodFilter_ : "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
    branch: branchView.picked ?? "",
  };
  const creditNotesHref = pageHrefBuilder("/documents/credit-notes", creditNotesHrefFilters);
  const creditNotesHrefSize = sizeHrefBuilder("/documents/credit-notes", creditNotesHrefFilters);

  const fmt = (d: Date | string | null) =>
    d ? formatEATMediumDate(d) : "—";

  type CreditNoteRow = (typeof creditNotes)[number];

  const creditNoteDerived = (cn: CreditNoteRow) => {
    const refundedTotal = cn.refunds.reduce((s, r) => s + r.amount, 0);
    const outstanding = refundableByNote.get(cn.id) ?? 0;
    const parent = creditNoteParent(cn);
    const recipientPhone = parent.client?.phone ?? null;
    const recipientEmail = parent.client?.email ?? null;
    return { refundedTotal, outstanding, recipientPhone, recipientEmail };
  };

  /** Shared overflow menu — used by both the mobile cards and the desktop table rows. */
  const creditNoteActionsMenu = (cn: CreditNoteRow) => {
    const { outstanding, recipientPhone, recipientEmail } = creditNoteDerived(cn);
    return (
      <RowActionsMenu label={`Credit note actions for ${cn.creditNoteNumber}`}>
        <ContactMenuItems phone={recipientPhone} email={recipientEmail} />
        {recipientPhone || recipientEmail ? <MenuSection label="This credit note" /> : null}
        <div className="py-1 text-left">
          <MenuActionLink href={`/documents/credit-notes/${linkRef(cn.creditNoteNumber, cn.id)}`} icon="open">
            Open credit note
          </MenuActionLink>
          <DocumentPreviewButton pdfUrl={`/api/credit-notes/${cn.id}`} title={`Credit note ${cn.creditNoteNumber}`} />
          <MenuActionLink href={`/api/credit-notes/${cn.id}?download=1`} external icon="quote" tone="accent">
            Download PDF
          </MenuActionLink>
        </div>
        <MenuSection label="Share" />
        {recipientPhone ? (
          <form action={shareCreditNoteWhatsAppAction}>
            <input type="hidden" name="creditNoteId" value={cn.id} />
            <MenuActionButton icon="whatsapp" tone="success">Send by WhatsApp</MenuActionButton>
          </form>
        ) : (
          <span className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-[var(--ink-muted)]">WhatsApp unavailable</span>
        )}
        {recipientEmail ? (
          <form action={shareCreditNoteEmailAction}>
            <input type="hidden" name="creditNoteId" value={cn.id} />
            <MenuActionButton icon="open">Send by email</MenuActionButton>
          </form>
        ) : (
          <span className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-[var(--ink-muted)]">Email unavailable</span>
        )}
        <MenuSharePdfButton href={`/api/credit-notes/${cn.id}`} />
        {!cn.itemsReceivedBackAt && can.manageInventory(user) ? (
          <>
            <MenuSection label="Inventory Return" />
            <form action={markItemsReceivedAction} className="p-3">
              <input type="hidden" name="creditNoteId" value={cn.id} />
              <MenuActionButton icon="save" tone="success">Mark items received</MenuActionButton>
            </form>
          </>
        ) : null}
        {outstanding > 0 ? (
          <>
            <MenuSection label="Refund" />
            <div className="w-64 p-3">
              <form action={issueRefundFromCreditNoteAction} className="space-y-2">
                <input type="hidden" name="creditNoteId" value={cn.id} />
                <div>
                  <label htmlFor="f-amount" className="mb-0.5 block text-[0.75rem] font-semibold text-[var(--ink-muted)]">Amount</label>
                  <input id="f-amount" name="amount" type="number" step="0.01" max={outstanding} defaultValue={outstanding} className="w-full rounded border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-sm text-[var(--ink)]" />
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">Max: {formatMoney(outstanding, cn.currency)}</p>
                </div>
                <div>
                  <label htmlFor="f-method" className="mb-0.5 block text-[0.75rem] font-semibold text-[var(--ink-muted)]">Method</label>
                  <select aria-label="Method" id="f-method" name="method" className="w-full rounded border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-sm text-[var(--ink)]">
                    {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>)}
                  </select>
                </div>
                <input aria-label="Reference" name="reference" placeholder="Reference (optional)" className="w-full rounded border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-sm text-[var(--ink)]" />
                <SubmitButton bare pendingLabel="Issuing…" className="w-full rounded bg-[var(--accent)]/20 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/30 disabled:opacity-60">Issue Refund</SubmitButton>
              </form>
            </div>
          </>
        ) : null}
        <MenuSection label="Edit Credit Note" />
        <form action={updateCreditNoteDateAction} className="p-3">
          <input type="hidden" name="creditNoteId" value={cn.id} />
          <label className="block text-[0.625rem] font-bold text-[var(--ink-muted)]">Issue date
            <input name="issueDate" type="date" defaultValue={eatDateKey(new Date(cn.issuedAt))} className="mt-0.5 w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1.5 outline-none focus:border-[var(--accent)]/50" />
          </label>
          <div className="mt-2"><MenuActionButton icon="save" tone="accent" className="bg-[var(--accent)]/8">Save issue date</MenuActionButton></div>
        </form>
        {user.role === "ADMIN" && cn.refunds.length === 0 ? (
          <MenuDestructiveRow>
            <form action={deleteCreditNoteAction}>
              <input type="hidden" name="id" value={cn.id} />
              <ConfirmSubmitButton
                message={`Delete credit note ${cn.creditNoteNumber}? This cannot be undone.`}
                confirmLabel="Delete"
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-600 transition hover:bg-red-500/10 hover:text-red-700"
              >Delete Credit Note</ConfirmSubmitButton>
            </form>
          </MenuDestructiveRow>
        ) : null}
      </RowActionsMenu>
    );
  };

  return (
    <div className="space-y-4">
      {errorMessage && (
        <p
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400"
        >
          {errorMessage}
        </p>
      )}

      {/* Header + KPIs */}
      <PageHeader
        actions={
          <>
            {pendingReturn > 0 && (
              <StatusBadge tone="warning">{pendingReturn} awaiting return</StatusBadge>
            )}
            {["ADMIN", "OPS", "MANAGER"].includes(user.role) && (
              <CreateCreditNoteDialog
                // Opened from an invoice or sale: start on that document.
                initialSourceKey={params.source ?? null}
                // Plain data only: the rows carry Decimal and extension symbols that
                // React refuses to hand to a client component.
                eligibleSources={toClientSafe([
                  ...eligibleSales.map((sale) => ({
                    key: `sale:${sale.id}`,
                    kind: "sale" as const,
                    reference: sale.saleNumber,
                    name: sale.name,
                    totalAmount: sale.totalAmount,
                    currency: sale.currency,
                    client: sale.client,
                    items: sale.items,
                  })),
                  ...eligibleInvoices.map((inv) => ({
                    key: `invoice:${inv.id}`,
                    kind: "invoice" as const,
                    reference: inv.invoiceNumber,
                    totalAmount: inv.totalAmount,
                    currency: inv.currency,
                    // A repair invoice usually carries the customer on its job.
                    client: inv.client ?? inv.job?.client ?? null,
                    items: inv.lines,
                  })),
                ])}
                action={createCreditNoteAction}
                returnAndRefundAction={returnAndRefundAction}
                baseCurrency={org.baseCurrency}
                paymentMethods={PAYMENT_METHODS.map((m) => ({ value: m, label: formatPaymentMethodLabel(m) }))}
              />
            )}
          </>
        }
        kpis={[
          { label: "Total", value: creditNotesTotal, sub: "credit notes" },
          { label: "Total Value", value: formatMoney(totalValue, currency), sub: "issued" },
          { label: "Pending Return", value: pendingReturn, sub: "items not received back", valueClass: pendingReturn > 0 ? "text-amber-600" : undefined },
          { label: "Settled", value: creditNotesTotal - pendingReturn, sub: "items returned", valueClass: "text-emerald-600" },
        ]}
      />

      {branchView.showPicker ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}

      {/* Filters: period chips + return-state chips + search */}
      <DocListToolbar
        action="/documents/credit-notes"
        q={q}
        hidden={{ filter: filter !== "all" ? filter : "", period: periodFilter_ !== "all" ? periodFilter_ : "", branch: branchView.picked ?? "" }}
        clearHref={listHref("/documents/credit-notes", listQuery, { q: "" })}
        label="Search credit notes"
        placeholder="Search customer, credit note, sale or invoice…"
        phonePlaceholder="Search credit notes"
        navLabel="Items"
        tabs={[
          { key: "all", label: "All", count: creditNotesTotal },
          { key: "pending", label: "Awaiting return", count: pendingReturn },
          { key: "received", label: "Items received", count: creditNotesTotal - pendingReturn },
        ].map((t) => ({ ...t, href: listHref("/documents/credit-notes", listQuery, { filter: t.key }), active: filter === t.key }))}
        filters={[periodFilter("/documents/credit-notes", listQuery, periodFilter_)]}
        extra={
          <a
            href={`/api/lists/export?${new URLSearchParams({ type: "credit-notes", filter, ...(q ? { q } : {}), ...(periodFilter_ !== "all" ? { period: periodFilter_ } : {}), ...(branchView.picked ? { branch: branchView.picked } : {}) }).toString()}`}
            className="px-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            Export
          </a>
        }
      />

      {/* Table */}
      <DataTable stickyHeader
        rows={creditNotes}
        getRowKey={(cn) => cn.id}
        empty={q || filter !== "all" ? "No credit notes match the filter." : "No credit notes yet. Create one from a paid sale or invoice."}
        renderMobileCard={(cn) => {
          const { refundedTotal, recipientPhone } = creditNoteDerived(cn);
          const parent = creditNoteParent(cn);
          return (
            <div className="px-4 py-3">
              <div className="flex items-start justify-between gap-2">
                <p className="mono text-xs font-semibold text-[var(--ink)]">{docNo(cn.creditNoteNumber)}</p>
                {cn.itemsReceivedBackAt ? (
                  <StatusBadge tone="success" className="shrink-0">Received</StatusBadge>
                ) : (
                  <StatusBadge tone="warning" className="shrink-0">Pending Return</StatusBadge>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[var(--ink-muted)]">
                {parent.reference && (
                  <span>
                    {parent.kind === "invoice" ? "Invoice" : "Sale"}:{" "}
                    <span className="mono text-[var(--accent)]">{parent.reference}</span>
                  </span>
                )}
                <span>Client: <span className="text-[var(--ink)]">{parent.clientName}</span></span>
              </div>
              {recipientPhone ? <PhoneLinks phone={recipientPhone} /> : null}
              <p className="mt-1 line-clamp-2 text-[var(--ink-muted)]">{cn.reason}</p>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span className="font-semibold tabular-nums text-[var(--ink)]">{formatMoney(cn.totalAmount, cn.currency)}</span>
                {refundedTotal > 0 && <span className="text-emerald-700">Refunded: <span className="tabular-nums">{formatMoney(refundedTotal, cn.currency)}</span></span>}
                <span className="text-[var(--ink-muted)]">Issued {fmt(cn.issuedAt)}</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <a href={`/api/credit-notes/${cn.id}`} target="_blank" rel="noreferrer" className="rounded border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2 py-0.5 text-[0.8125rem] font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/20">PDF</a>
                {creditNoteActionsMenu(cn)}
              </div>
            </div>
          );
        }}
        columns={[
          {
            key: "number",
            header: "Credit Note #",
            className: "mono font-semibold text-[var(--ink)]",
            cell: (cn) => docNo(cn.creditNoteNumber),
          },
          {
            key: "sale",
            header: "Source",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (cn) => creditNoteParent(cn).reference || "—",
          },
          {
            key: "client",
            header: "Client",
            className: "text-[var(--ink)]",
            cell: (cn) => {
              const p = creditNoteParent(cn);
              return (
                <>
                  {p.client ? <p>{clientDisplayName(p.client)}</p> : <p className="text-[var(--ink-muted)]">{p.clientName}</p>}
                  {p.client?.phone ? <PhoneLinks phone={p.client.phone} /> : null}
                </>
              );
            },
          },
          {
            key: "reason",
            header: "Reason",
            className: "max-w-[180px] text-[var(--ink-muted)]",
            cell: (cn) => <span title={cn.reason || undefined} className="block truncate">{cn.reason}</span>,
          },
          {
            key: "value",
            header: "Value",
            align: "right",
            className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
            cell: (cn) => formatMoney(cn.totalAmount, cn.currency),
          },
          {
            key: "refunded",
            header: "Refunded",
            align: "right",
            className: "whitespace-nowrap tabular-nums text-emerald-700",
            cell: (cn) => {
              const { refundedTotal } = creditNoteDerived(cn);
              return refundedTotal > 0 ? formatMoney(refundedTotal, cn.currency) : "—";
            },
          },
          {
            key: "return",
            header: "Items Return",
            cell: (cn) =>
              cn.itemsReceivedBackAt ? (
                <StatusBadge tone="success">Received {fmt(cn.itemsReceivedBackAt)}</StatusBadge>
              ) : (
                <StatusBadge tone="warning">Pending</StatusBadge>
              ),
          },
          {
            key: "issued",
            header: "Issued",
            className: "text-[var(--ink-muted)]",
            cell: (cn) => fmt(cn.issuedAt),
          },
        ]}
        actions={(cn) => (
          <>
            {creditNoteActionsMenu(cn)}
          </>
        )}
      />

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="credit notes"
        hrefForPage={creditNotesHref}
          pageSize={pageSize}
          hrefForSize={creditNotesHrefSize}
      />
    </div>
  );
}
