import { VOID_SALE_MONEY_LOCKED, saleIsVoid } from "@/lib/commercial/void-sale";
import { linkRef, shortId } from "@/lib/routing/short-ref";
import { refundDisplayNumber, refundIdStartFromSearch } from "@/lib/commercial/legacy-references";
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { type PaymentMethod } from "@prisma/client";
import { Prisma } from "@prisma/client";

import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { resolveBranchView } from "@/lib/reports/branch-view";
import { recordOnUserBranch } from "../branch-access";
import { requireModule, OrgModule, assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { RefundSourceFields } from "./RefundSourceFields";
import { RowActionsMenu, MenuActionButton, MenuActionLink, MenuDestructiveRow, MenuSection, MenuSharePdfButton } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { DocumentPreviewButton } from "@/components/documents/DocumentPreviewButton";
import { shareRefundDocument } from "@/lib/notifications/share-document";
import { issueRefund, refundLimitMessage, RefundOverLimit, type RefundSource } from "@/lib/commercial/refunds";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { reverseJournalEntry } from "@/lib/accounting/post";
import { syncInvoicePaymentState, syncSalePaymentState } from "@/lib/commercial/payment-sync";
import { PAYMENT_METHODS, formatPaymentMethodLabel, parsePaymentMethod } from "@/lib/constants/payment-methods";
import { formatEATDate } from "@/lib/date-eat";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { listHref, periodFilter } from "@/lib/documents/list-query";
import { type SourceGroup } from "@/components/documents/DocumentSourcePicker";
import { creditNoteParent } from "@/lib/commercial/credit-note-parent";
import { refundableOnCreditNotes } from "@/lib/commercial/refundable";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {parsePage, paginationView, pageHrefBuilder, PAGE_SIZE, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Disclosure, DisclosureButton, DisclosureDialog } from "@/components/shared/Disclosure";
import { clientDisplayName, saleCustomerName } from "@/lib/client-name";

import { flash } from "@/lib/flash";
import { icontains } from "@/lib/db/search";
import { docNo } from "@/lib/document-number-display";
import { readFailed } from "@/lib/read-failed";
export const dynamic = "force-dynamic";

export default async function RefundsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; method?: string; type?: string; period?: string; page?: string; size?: string; error?: string; branch?: string }>;
}) {
  await requireModule(OrgModule.INVOICING);
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  if (!can.viewFinancials(user) && !["ADMIN", "OPS", "MANAGER", "FINANCE"].includes(user.role)) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const q = (params.q ?? "").trim();
  const methodFilter = params.method ?? "all";
  const typeFilter = params.type ?? "all";
  const periodFilter_ = params.period ?? "all";
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  // ADR-012: someone who sees every branch may narrow the list to one, as on
  // the Jobs list. Only a view filter: actions and the refund form's sources
  // keep the person's own limit.
  const branchView = await resolveBranchView(orgId, user, params.branch);
  const listQuery = { q, type: typeFilter, method: methodFilter, period: periodFilter_, branch: branchView.picked ?? "" };
  const now2 = new Date();
  const thisMonthStart = new Date(now2.getFullYear(), now2.getMonth(), 1);
  const lastMonthStart = new Date(now2.getFullYear(), now2.getMonth() - 1, 1);
  const lastMonthEnd = new Date(now2.getFullYear(), now2.getMonth(), 0, 23, 59, 59);

  // ── Server actions ───────────────────────────────────────────────────────────

  async function createRefundAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!["ADMIN", "OPS", "MANAGER", "FINANCE"].includes(user.role)) return;
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });

    const sourceKey = String(formData.get("sourceKey") ?? "").trim();
    const amountRaw = Number(String(formData.get("amount") ?? "").trim());
    const methodRaw = String(formData.get("method") ?? "CASH").trim();
    const reference = String(formData.get("reference") ?? "").trim();
    const note = String(formData.get("note") ?? "").trim();

    const [sourceType, sourceId] = sourceKey.split(":", 2);
    if (!sourceId || !["invoice", "sale", "creditNote"].includes(sourceType)) return;
    // Staff limited to a branch refund that branch's documents only (ADR-012).
    if (!(await recordOnUserBranch(user, orgId, sourceType as "invoice" | "sale" | "creditNote", sourceId))) return;
    if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
      redirect(`/documents/refunds?error=${encodeURIComponent("Enter a refund amount greater than zero.")}`);
    }

    const method = parsePaymentMethod(methodRaw, "CASH");

    const rawRate = String(formData.get("exchangeRateToBase") ?? "").replace(/,/g, "").trim();
    // Limit, duplicate check, paid-state sync and ledger entry: lib/commercial/refunds.ts.
    const result = await prisma.$transaction((tx) =>
      issueRefund(tx, {
        orgId,
        userId: user.id,
        baseCurrency: org.baseCurrency,
        source: { type: sourceType as RefundSource["type"], id: sourceId },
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
    if (result.status === "RACED") redirect(`/documents/refunds?error=${encodeURIComponent(result.message)}`);
    if (result.status === "RATE_REQUIRED") {
      redirect(`/documents/refunds?error=${encodeURIComponent(`Enter the exchange rate for this ${result.currency} refund.`)}`);
    }
    if (result.status === "OVER_LIMIT") redirect(`/documents/refunds?error=${encodeURIComponent(refundLimitMessage(result))}`);
    if (result.status === "DUPLICATE") {
      revalidatePath("/documents/refunds");
      redirect(flash("/documents/refunds", "Refund created"));
    }
    const refund = { id: result.refundId };
    const currency = result.currency;
    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "Refund",
      entityId: refund.id,
      action: "REFUND_CREATED",
      summary: `Refund ${formatMoney(amountRaw, currency)} against ${sourceType} ${sourceId}`,
    });
    revalidatePath("/documents/refunds");
    redirect(flash("/documents/refunds", "Refund created"));
  }

  async function deleteRefundAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (user.role !== "ADMIN") return;

    const refundId = String(formData.get("refundId") ?? "").trim();
    if (!refundId) return;

    const refund = await prisma.refund.findFirst({ where: { id: refundId, orgId, ...branchWhere(user) }, select: { id: true, amount: true, currency: true, invoiceId: true, saleId: true } });
    if (!refund) return;
    if (await saleIsVoid(prisma, orgId, refund.saleId)) {
      redirect(`/documents/refunds?error=${encodeURIComponent(VOID_SALE_MONEY_LOCKED)}`);
    }

    await prisma.$transaction(async (tx) => {
      await tx.refund.deleteMany({ where: { id: refundId, orgId } });
      // Reverse the refund's ledger post ("refund:<id>") and reopen the source's
      // paid state — deleting the refund undoes both the cash-out and the reduction.
      // Handle a sale source too, mirroring the create path (was invoice-only, so a
      // deleted sale refund left sale.paidAmount understated).
      await reverseJournalEntry(tx, { orgId, userId: user.id, originalReference: `refund:${refundId}`, description: "Reversal — refund deleted" });
      if (refund.invoiceId) {
        await syncInvoicePaymentState(tx, { orgId, invoiceId: refund.invoiceId, baseCurrency: org.baseCurrency, actorUserId: user.id });
      } else if (refund.saleId) {
        await syncSalePaymentState(tx, { orgId, saleId: refund.saleId });
      }
    });
    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "Refund",
      entityId: refundId,
      action: "REFUND_DELETED",
      summary: `Refund deleted (${formatMoney(refund.amount, refund.currency)})`,
      before: { amount: refund.amount, currency: refund.currency },
    });
    revalidatePath("/documents/refunds");
  }

  async function shareRefundWhatsAppAction(formData: FormData) {
    "use server";
    const { user, orgId, org: sendOrg } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: sendOrg.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(user) || ["ADMIN", "OPS", "MANAGER", "FINANCE"].includes(user.role))) return;

    const refundId = String(formData.get("refundId") ?? "").trim();
    if (!refundId) return;
    if (!(await recordOnUserBranch(user, orgId, "refund", refundId))) return;
    await shareRefundDocument({ orgId, refundId, channel: "whatsapp" });
    revalidatePath("/documents/refunds");
  }

  async function shareRefundEmailAction(formData: FormData) {
    "use server";
    const { user, orgId, org: sendOrg } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: sendOrg.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(user) || ["ADMIN", "OPS", "MANAGER", "FINANCE"].includes(user.role))) return;

    const refundId = String(formData.get("refundId") ?? "").trim();
    if (!refundId) return;
    if (!(await recordOnUserBranch(user, orgId, "refund", refundId))) return;
    await shareRefundDocument({ orgId, refundId, channel: "email" });
    revalidatePath("/documents/refunds");
  }

  // ── Data fetching ────────────────────────────────────────────────────────────

  const baseWhere: Prisma.RefundWhereInput = { orgId, ...branchView.where };
  if (methodFilter !== "all") baseWhere.method = methodFilter as PaymentMethod;
  if (typeFilter === "invoice") baseWhere.invoiceId = { not: null };
  if (typeFilter === "sale") baseWhere.saleId = { not: null };
  // Period + text search run in SQL (not in-memory over the first 100 rows), so
  // large orgs don't silently lose older refunds and pagination reflects the true
  // filtered total. SQLite LIKE is ASCII-case-insensitive, matching the old lowercased filter.
  if (periodFilter_ === "this_month") baseWhere.refundedAt = { gte: thisMonthStart };
  else if (periodFilter_ === "last_month") baseWhere.refundedAt = { gte: lastMonthStart, lte: lastMonthEnd };
  if (q) {
    // A refund printed before 2026-12-07 says "REF-" and the start of its id.
    const legacyIdStart = refundIdStartFromSearch(q);
    baseWhere.OR = [
      { refundNumber: icontains(q) },
      ...(legacyIdStart ? [{ id: { startsWith: legacyIdStart } }] : []),
      { reference: icontains(q) },
      { note: icontains(q) },
      { invoice: { is: { invoiceNumber: icontains(q) } } },
      { invoice: { is: { job: { is: { client: { is: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } } } } } } },
      { sale: { is: { saleNumber: icontains(q) } } },
      { sale: { is: { client: { is: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } } } } },
      { creditNote: { is: { creditNoteNumber: icontains(q) } } },
    ];
  }

  const refundListSelect = {
    id: true,
    refundNumber: true,
    amount: true,
    currency: true,
    method: true,
    reference: true,
    note: true,
    refundedAt: true,
    createdAt: true,
    invoiceId: true,
    saleId: true,
    creditNoteId: true,
    invoice: { select: { invoiceNumber: true, client: { select: { fullName: true, phone: true, email: true, organization: true } }, job: { select: { id: true, client: { select: { fullName: true, phone: true, email: true, organization: true } } } } } },
    sale: { select: { saleNumber: true, name: true, client: { select: { fullName: true, phone: true, email: true, organization: true } } } },
    creditNote: {
      select: {
        creditNoteNumber: true,
        sale: { select: { saleNumber: true, name: true, client: { select: { fullName: true, phone: true, email: true, organization: true } } } },
        invoice: {
          select: {
            client: { select: { fullName: true, phone: true, email: true, organization: true } },
            job: { select: { client: { select: { fullName: true, phone: true, email: true, organization: true } } } },
          },
        },
      },
    },
    createdBy: { select: { name: true } },
  } satisfies Prisma.RefundSelect;

  const [refundCount, kpiData, invoiceRefundTotal, saleRefundTotal, invoiceRefundSources, saleRefundSources, creditNoteRefundSources] = await Promise.all([
    prisma.refund.count({ where: baseWhere }).catch(readFailed("(app)/documents/refunds/page.tsx", 0)),
    prisma.refund.aggregate({
      where: { orgId, ...branchView.where },
      _count: { id: true },
      _sum: { amount: true },
    }).catch(() => ({ _count: { id: 0 }, _sum: { amount: null } })),
    prisma.refund.aggregate({
      where: { orgId, ...branchView.where, invoiceId: { not: null } },
      _sum: { amount: true },
    }).catch(() => ({ _sum: { amount: null } })),
    prisma.refund.aggregate({
      where: { orgId, ...branchView.where, saleId: { not: null } },
      _sum: { amount: true },
    }).catch(() => ({ _sum: { amount: null } })),
    prisma.invoice.findMany({
      where: { orgId, ...branchWhere(user), status: { not: "VOID" }, paidAmount: { gt: 0 } },
      orderBy: { issuedAt: "desc" },
      take: 80,
      select: {
        id: true,
        invoiceNumber: true,
        paidAmount: true,
        currency: true,
        client: { select: { fullName: true, phone: true, organization: true } },
        job: { select: { jobNumber: true, client: { select: { fullName: true, phone: true, organization: true } } } },
        refunds: { select: { amount: true } },
      },
    }).catch(readFailed("(app)/documents/refunds/page.tsx", [])),
    prisma.sale.findMany({
      where: { orgId, ...branchWhere(user), status: { not: "VOID" }, paidAmount: { gt: 0 } },
      orderBy: { createdAt: "desc" },
      take: 80,
      select: {
        id: true,
        saleNumber: true,
        name: true,
        paidAmount: true,
        currency: true,
        client: { select: { fullName: true, phone: true, organization: true } },
        refunds: { select: { amount: true } },
      },
    }).catch(readFailed("(app)/documents/refunds/page.tsx", [])),
    prisma.creditNote.findMany({
      where: { orgId, ...branchWhere(user) },
      orderBy: { issuedAt: "desc" },
      take: 80,
      select: {
        id: true,
        creditNoteNumber: true,
        totalAmount: true,
        currency: true,
        exchangeRateToBase: true,
        invoiceId: true,
        saleId: true,
        sale: { select: { saleNumber: true, name: true, client: { select: { fullName: true, phone: true, organization: true } } } },
        invoice: {
          select: {
            invoiceNumber: true,
            client: { select: { fullName: true, phone: true, organization: true } },
            job: { select: { jobNumber: true, client: { select: { fullName: true, phone: true, organization: true } } } },
          },
        },
        refunds: { select: { amount: true } },
      },
    }).catch(readFailed("(app)/documents/refunds/page.tsx", [])),
  ]);

  // KPIs come from whole-dataset aggregates above; the list is paginated in SQL
  // against the filtered total so no rows are dropped beyond an arbitrary cap.
  const pageView = paginationView(page, refundCount, pageSize);
  const pageRows = await prisma.refund.findMany({
    where: baseWhere,
    orderBy: { refundedAt: "desc" },
    skip: pageView.skip,
    take: pageView.take,
    select: refundListSelect,
  }).catch(() => [] as never[]);
  const refundsHrefFilters = {
    q,
    method: methodFilter !== "all" ? methodFilter : "",
    type: typeFilter !== "all" ? typeFilter : "",
    period: periodFilter_ !== "all" ? periodFilter_ : "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
    branch: branchView.picked ?? "",
  };
  const refundsHref = pageHrefBuilder("/documents/refunds", refundsHrefFilters);
  const refundsHrefSize = sizeHrefBuilder("/documents/refunds", refundsHrefFilters);

  const currency = org.baseCurrency;
  const totalRefunds = kpiData._count.id ?? 0;
  const totalAmount = kpiData._sum.amount ?? 0;
  const invoiceAmount = invoiceRefundTotal._sum.amount ?? 0;
  const saleAmount = saleRefundTotal._sum.amount ?? 0;
  const refundableInvoices = invoiceRefundSources
    .map((invoice) => ({
      ...invoice,
      refundableAmount: Math.max(0, invoice.paidAmount - invoice.refunds.reduce((sum, refund) => sum + refund.amount, 0)),
    }))
    .filter((invoice) => invoice.refundableAmount > 0);
  const refundableSales = saleRefundSources
    .map((sale) => ({
      ...sale,
      refundableAmount: Math.max(0, sale.paidAmount - sale.refunds.reduce((sum, refund) => sum + refund.amount, 0)),
    }))
    .filter((sale) => sale.refundableAmount > 0);
  // A credit note offers only the cash it may really hand back: one that wrote
  // off an unpaid invoice brought no money in, so it is not offered.
  const refundableByNote = await refundableOnCreditNotes({ orgId, baseCurrency: org.baseCurrency, creditNotes: creditNoteRefundSources });
  const refundableCreditNotes = creditNoteRefundSources
    .map((creditNote) => ({
      ...creditNote,
      refundableAmount: refundableByNote.get(creditNote.id) ?? 0,
    }))
    .filter((creditNote) => creditNote.refundableAmount > 0);
  const hasRefundSources = refundableInvoices.length > 0 || refundableSales.length > 0 || refundableCreditNotes.length > 0;

  // Customer first — a job-linked invoice was labelled with its job number, so
  // searching for the person who is owed money found nothing.
  const refundSourceGroups: SourceGroup[] = [
    {
      label: "Invoices",
      options: refundableInvoices.map((invoice) => {
        const who = clientDisplayName(invoice.client ?? invoice.job?.client, "No customer");
        return {
          value: `invoice:${invoice.id}`,
          label: `${who} — ${invoice.invoiceNumber}`,
          hint: `${invoice.job?.jobNumber ? invoice.job.jobNumber + " · " : ""}refundable ${formatMoney(invoice.refundableAmount, invoice.currency)}`,
          search: [who, invoice.client?.phone, invoice.job?.client?.phone, invoice.invoiceNumber, invoice.job?.jobNumber].filter(Boolean).join(" "),
        };
      }),
    },
    {
      label: "Sales",
      options: refundableSales.map((sale) => {
        const who = saleCustomerName(sale, "Walk-in");
        return {
          value: `sale:${sale.id}`,
          label: `${who} — ${sale.saleNumber}`,
          hint: `refundable ${formatMoney(sale.refundableAmount, sale.currency)}`,
          search: [who, sale.client?.phone, sale.saleNumber].filter(Boolean).join(" "),
        };
      }),
    },
    {
      label: "Credit notes",
      options: refundableCreditNotes.map((cn) => {
        const parent = creditNoteParent(cn);
        return {
          value: `creditNote:${cn.id}`,
          label: `${parent.clientName} — ${cn.creditNoteNumber}`,
          hint: `${parent.reference ? parent.reference + " · " : ""}refundable ${formatMoney(cn.refundableAmount, cn.currency)}`,
          search: [parent.clientName, cn.creditNoteNumber, parent.reference].filter(Boolean).join(" "),
        };
      }),
    },
  ].filter((g) => g.options.length > 0);
  const refundSourceCurrency: Record<string, string> = Object.fromEntries([
    ...refundableInvoices.map((d) => [`invoice:${d.id}`, normalizeCurrency(d.currency, currency)]),
    ...refundableSales.map((d) => [`sale:${d.id}`, normalizeCurrency(d.currency, currency)]),
    ...refundableCreditNotes.map((d) => [`creditNote:${d.id}`, normalizeCurrency(d.currency, currency)]),
  ]);

  type RefundRow = (typeof pageRows)[number];

  const refundDerived = (r: RefundRow) => {
    const refundCurrency = normalizeCurrency(r.currency, currency);
    const sourceLabel = r.invoice
      ? r.invoice.invoiceNumber
      : r.sale
      ? r.sale.saleNumber
      : r.creditNote
      ? r.creditNote.creditNoteNumber
      : "—";
    // Both halves of this were wrong. /sales/<id> is not a route — a POS sale
    // lives at /pos/<id> — so the Source link on every sale-backed refund
    // 404'd. And /documents/invoices?id=<id> pointed the invoice case at the
    // list with a parameter the list does not read, so it opened an unfiltered
    // index instead of the invoice. Both now link to the record itself.
    const sourceHref = r.invoiceId
      ? `/documents/invoices/${r.invoiceId}`
      : r.saleId
      ? `/pos/${r.saleId}`
      : null;
    // A POS sale with no client row is labelled by the name the till typed, so
    // a walk-in refund is not an anonymous "—".
    const saleName = r.sale?.name ?? r.creditNote?.sale?.name ?? null;
    const clientName = clientDisplayName(
      r.invoice?.job?.client ??
        r.invoice?.client ??
        r.sale?.client ??
        r.creditNote?.sale?.client ??
        r.creditNote?.invoice?.client ??
        r.creditNote?.invoice?.job?.client,
      saleName?.trim() || "—",
    );
    const recipientPhone =
      r.invoice?.job?.client?.phone ??
      r.invoice?.client?.phone ??
      r.sale?.client?.phone ??
      r.creditNote?.sale?.client?.phone ??
      r.creditNote?.invoice?.client?.phone ??
      r.creditNote?.invoice?.job?.client?.phone ??
      null;
    const recipientEmail =
      r.invoice?.job?.client?.email ??
      r.invoice?.client?.email ??
      r.sale?.client?.email ??
      r.creditNote?.sale?.client?.email ??
      r.creditNote?.invoice?.client?.email ??
      r.creditNote?.invoice?.job?.client?.email ??
      null;
    return { refundCurrency, sourceLabel, sourceHref, clientName, recipientPhone, recipientEmail };
  };

  /** Shared overflow menu — used by both the mobile cards and the desktop table rows. */
  const refundActionsMenu = (r: RefundRow) => {
    const { sourceLabel, recipientPhone, recipientEmail } = refundDerived(r);
    return (
      <RowActionsMenu label={`Refund actions for ${sourceLabel}`}>
        <ContactMenuItems phone={recipientPhone} email={recipientEmail} />
        {recipientPhone || recipientEmail ? <MenuSection label="This refund" /> : null}
        <div className="py-1 text-left">
          <MenuActionLink href={`/documents/refunds/${linkRef(r.refundNumber, shortId(r.id))}`} icon="open">
            Open refund
          </MenuActionLink>
          <DocumentPreviewButton pdfUrl={`/api/refunds/${r.id}`} title={`Refund · ${sourceLabel}`} />
          <MenuActionLink href={`/api/refunds/${r.id}?download=1`} external icon="receipt" tone="accent">
            Download PDF
          </MenuActionLink>
        </div>
        <MenuSection label="Share" />
        {recipientPhone ? (
          <form action={shareRefundWhatsAppAction}>
            <input type="hidden" name="refundId" value={r.id} />
            <MenuActionButton icon="whatsapp" tone="success">Send by WhatsApp</MenuActionButton>
          </form>
        ) : (
          <span className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-[var(--ink-muted)]">WhatsApp unavailable</span>
        )}
        {recipientEmail ? (
          <form action={shareRefundEmailAction}>
            <input type="hidden" name="refundId" value={r.id} />
            <MenuActionButton icon="open">Send by email</MenuActionButton>
          </form>
        ) : (
          <span className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-[var(--ink-muted)]">Email unavailable</span>
        )}
        <MenuSharePdfButton href={`/api/refunds/${r.id}`} />
        {user.role === "ADMIN" ? (
          <MenuDestructiveRow>
            <form action={deleteRefundAction}>
              <input type="hidden" name="refundId" value={r.id} />
              <ConfirmSubmitButton
                message="Delete this refund? This cannot be undone."
                confirmLabel="Delete"
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-600 transition hover:bg-red-500/10 hover:text-red-700"
              >Delete refund</ConfirmSubmitButton>
            </form>
          </MenuDestructiveRow>
        ) : null}
      </RowActionsMenu>
    );
  };

  return (
    <Disclosure>
    <div className="space-y-4">
      {params.error ? (
        <p className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-red-600">
          {params.error}
        </p>
      ) : null}
      {/* Header + KPIs */}
      <PageHeader
        actions={
          ["ADMIN", "OPS", "MANAGER", "FINANCE"].includes(user.role) ? (
            <DisclosureButton
              label="New refund"
              className="btn-premium rounded-lg px-3 py-1.5 text-[0.75rem] font-semibold"
            />
          ) : undefined
        }
        kpis={[
          { label: "Total Refunds", value: totalRefunds, sub: "all time" },
          { label: "Total Refunded", value: formatMoney(totalAmount, currency), sub: "amount returned" },
          { label: "Invoice Refunds", value: formatMoney(invoiceAmount, currency), sub: "from invoices" },
          { label: "Sale Refunds", value: formatMoney(saleAmount, currency), sub: "from sales" },
        ]}
      />

      {branchView.showPicker ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}

      {["ADMIN", "OPS", "MANAGER", "FINANCE"].includes(user.role) && (
        <DisclosureDialog title="New refund">
          {hasRefundSources ? (
          <form action={createRefundAction} className="flex flex-col gap-3 p-4">
            <RefundSourceFields groups={refundSourceGroups} currencyBySource={refundSourceCurrency} baseCurrency={currency} />
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-semibold text-[var(--ink-muted)]">
                Method
                <select name="method" className="mt-1 h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm font-normal text-[var(--ink)] outline-none focus:border-[var(--accent)]/50">
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-[var(--ink-muted)]">
                Reference
                <input name="reference" placeholder="Optional" className="mt-1 h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm font-normal text-[var(--ink)] outline-none focus:border-[var(--accent)]/50" />
              </label>
            </div>
            <label className="block text-xs font-semibold text-[var(--ink-muted)]">
              Note
              <input name="note" placeholder="Optional" className="mt-1 h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm font-normal text-[var(--ink)] outline-none focus:border-[var(--accent)]/50" />
            </label>
            <ConfirmSubmitButton
              message="Issue this refund? Money leaves the business and this cannot be undone."
              confirmLabel="Issue refund"
              className="btn-premium h-10 w-full rounded-lg px-3 text-sm font-bold"
            >
              Issue refund
            </ConfirmSubmitButton>
          </form>
          ) : (
            <p className="p-4 text-[0.8125rem] text-[var(--ink-muted)]">Nothing refundable right now.</p>
          )}
        </DisclosureDialog>
      )}

      {/* Filters: period chips + search + type/method */}
      <DocListToolbar
        action="/documents/refunds"
        q={q}
        hidden={{ type: typeFilter !== "all" ? typeFilter : "", method: methodFilter !== "all" ? methodFilter : "", period: periodFilter_ !== "all" ? periodFilter_ : "", branch: branchView.picked ?? "" }}
        clearHref={listHref("/documents/refunds", listQuery, { q: "" })}
        label="Search refunds"
        placeholder="Search refund #, invoice, sale, client, reference…"
        phonePlaceholder="Search refunds"
        navLabel="Refund of"
        tabs={[
          { key: "all", label: "All" },
          { key: "invoice", label: "Invoices" },
          { key: "sale", label: "Sales" },
        ].map((t) => ({ ...t, href: listHref("/documents/refunds", listQuery, { type: t.key }), active: typeFilter === t.key }))}
        filters={[
          {
            label: "Method",
            active: methodFilter,
            options: [
              { key: "all", label: "Any method", href: listHref("/documents/refunds", listQuery, { method: "all" }) },
              ...PAYMENT_METHODS.map((m) => ({ key: m, label: formatPaymentMethodLabel(m), href: listHref("/documents/refunds", listQuery, { method: m }) })),
            ],
          },
          periodFilter("/documents/refunds", listQuery, periodFilter_),
        ]}
        extra={
          <a
            href={`/api/lists/export?${new URLSearchParams({ type: "refunds", method: methodFilter, ...(typeFilter !== "all" ? { refundType: typeFilter } : {}), ...(q ? { q } : {}), ...(periodFilter_ !== "all" ? { period: periodFilter_ } : {}), ...(branchView.picked ? { branch: branchView.picked } : {}) }).toString()}`}
            className="px-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            Export
          </a>
        }
      />

      {/* Table */}
      <DataTable stickyHeader
        rows={pageRows}
        getRowKey={(r) => r.id}
        empty="No refunds found"
        renderMobileCard={(r) => {
          const { refundCurrency, sourceLabel, sourceHref, clientName, recipientPhone } = refundDerived(r);
          return (
            <div className="px-4 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {sourceHref ? (
                    <Link href={sourceHref} className="mono text-xs font-semibold text-[var(--accent)] hover:underline">{sourceLabel}</Link>
                  ) : (
                    <span className="mono text-xs font-semibold text-[var(--ink)]">{sourceLabel}</span>
                  )}
                  <StatusBadge tone={r.invoiceId ? "info" : "violet"}>{r.invoiceId ? "Invoice" : "Sale"}</StatusBadge>
                </div>
                <StatusBadge tone="neutral" className="shrink-0">{r.method.replace(/_/g, " ")}</StatusBadge>
              </div>
              <Link href={`/documents/refunds/${linkRef(r.refundNumber, shortId(r.id))}`} className="mono mt-1 block truncate text-[0.75rem] font-semibold text-[var(--accent)] hover:underline">
                {refundDisplayNumber(r)}
              </Link>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.8125rem]">
                <span className="font-medium text-[var(--ink)]">{clientName}</span>
                <span className="font-bold tabular-nums text-[var(--ink)]">{formatMoney(r.amount, refundCurrency)}</span>
                <span className="text-[var(--ink-muted)]">{formatEATDate(r.refundedAt)}</span>
              </div>
              {recipientPhone ? <PhoneLinks phone={recipientPhone} /> : null}
              {(r.reference || r.note) && (
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-[var(--ink-muted)]">
                  {r.reference && <span>Ref: <span className="mono">{r.reference}</span></span>}
                  {r.note && <span className="line-clamp-1">{r.note}</span>}
                </div>
              )}
              <div className="mt-1 flex items-center justify-between text-[0.8125rem] text-[var(--ink-muted)]">
                <span>By: {r.createdBy?.name ?? "—"}</span>
                {refundActionsMenu(r)}
              </div>
            </div>
          );
        }}
        columns={[
          {
            key: "number",
            header: "Refund #",
            className: "whitespace-nowrap",
            cell: (r) => (
              <Link href={`/documents/refunds/${linkRef(r.refundNumber, shortId(r.id))}`} className="mono font-semibold text-[var(--accent)] hover:underline">
                {refundDisplayNumber(r)}
              </Link>
            ),
          },
          {
            key: "date",
            header: "Date",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (r) => formatEATDate(r.refundedAt),
          },
          {
            key: "source",
            header: "Source",
            className: "whitespace-nowrap",
            cell: (r) => {
              const { sourceLabel, sourceHref } = refundDerived(r);
              return (
                <div className="flex flex-col gap-0.5">
                  {sourceHref ? (
                    <Link href={sourceHref} className="mono font-semibold text-[var(--accent)] hover:underline">
                      {sourceLabel}
                    </Link>
                  ) : (
                    <span className="mono font-semibold">{sourceLabel}</span>
                  )}
                  {r.creditNote && (
                    <span className="text-[0.75rem] text-[var(--ink-muted)]">
                      CN: {docNo(r.creditNote.creditNoteNumber)}
                    </span>
                  )}
                  <StatusBadge tone={r.invoiceId ? "info" : "violet"} className="w-fit">
                    {r.invoiceId ? "Invoice" : "Sale"}
                  </StatusBadge>
                </div>
              );
            },
          },
          {
            key: "client",
            header: "Client",
            className: "font-medium text-[var(--ink)]",
            cell: (r) => {
              const { clientName, recipientPhone } = refundDerived(r);
              return (
                <>
                  <p>{clientName}</p>
                  {recipientPhone ? <PhoneLinks phone={recipientPhone} /> : null}
                </>
              );
            },
          },
          {
            key: "method",
            header: "Method",
            cell: (r) => <StatusBadge tone="neutral">{r.method.replace(/_/g, " ")}</StatusBadge>,
          },
          {
            key: "amount",
            header: "Amount",
            align: "right",
            className: "whitespace-nowrap font-bold tabular-nums text-[var(--ink)]",
            cell: (r) => formatMoney(r.amount, refundDerived(r).refundCurrency),
          },
          {
            key: "reference",
            header: "Reference",
            className: "mono text-[var(--ink-muted)]",
            cell: (r) => r.reference || "—",
          },
          {
            key: "note",
            header: "Note",
            className: "max-w-[160px] truncate text-[var(--ink-muted)]",
            cell: (r) => r.note || "—",
          },
          {
            key: "issuedBy",
            header: "Issued By",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (r) => r.createdBy?.name ?? "—",
          },
        ]}
        actions={(r) => (
          <>
            {refundActionsMenu(r)}
          </>
        )}
      />

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="refunds"
        hrefForPage={refundsHref}
          pageSize={pageSize}
          hrefForSize={refundsHrefSize}
      />
    </div>
    </Disclosure>
  );
}
