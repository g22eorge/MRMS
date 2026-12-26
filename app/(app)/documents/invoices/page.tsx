import { costsFor } from "@/lib/inventory/cost-privacy";
import { canFollow } from "@/lib/nav/page-guards";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { invoiceDueDate, paymentTermsDaysFor } from "@/lib/finance/invoice-due";
import { tidyClientNames } from "@/lib/names/tidy";
import { linkRef } from "@/lib/routing/short-ref";
import { loadSalesPeople, resolveSalesPersonId } from "@/lib/sales/sales-person";
import { monthRange } from "@/lib/date-ranges";
import { printedCustomerName } from "@/lib/documents/printed-customer";
import Link from "next/link";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { getCurrentUserRole } from "@/lib/session";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import type { InvoiceStatus, InvoiceType } from "@prisma/client";
import { Prisma } from "@prisma/client";

import {
  formatMoney,
  normalizeCurrency,
  parseSupportedCurrencies,
  readCurrencyAndRate,
  roundMoney,
} from "@/lib/currency";
import { creditAllowedSummary, creditLimitMessage, overCreditLimit } from "@/lib/commercial/credit-limit";
import { findLineBelowMinimum } from "@/lib/commercial/price-floor";
import { JobStatus } from "@/lib/job-status";
import { NeedsRateNote } from "@/components/shared/NeedsRateNote";
import { can } from "@/lib/permissions";
import { ownDocumentsOnly } from "@/lib/nav/page-access";
import { countOverdueInvoiceRemindersForBucket } from "@/lib/commercial/invoice-reminders";
import { CASH_IN_PAYMENT } from "@/lib/finance/payment-kinds";
import { recordAudit } from "@/lib/audit/record";
import { DocumentLimitReached, claimDocument } from "@/lib/plan-limits";
import { PlanLimitLine } from "@/components/dashboard/PlanLimitLine";
import { prisma, toClientSafe } from "@/lib/prisma";
import { orgDb } from "@/lib/db";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { RowActionsMenu, MenuSection, MenuActionLink, MenuActionButton } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { computeVat } from "@/lib/commercial/vat";
import { nextAvailableInvoiceNumber } from "@/lib/commercial/document-workflow";
import { formatEATDate } from "@/lib/date-eat";
import { shareInvoiceDocument } from "@/lib/notifications/share-document";
import {
  InvoiceOverdueReminderBulkButton,
  InvoiceOverdueReminderButton,
} from "@/components/documents/InvoiceOverdueReminderForms";
import { reminderState } from "@/lib/notifications/reminder-state";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { BulkSelectionProvider } from "./BulkSelectionProvider";
import { BulkActionBar } from "./BulkActionBar";
import { RowCheckbox } from "./RowCheckbox";
import { InvoicePreviewProvider } from "./InvoicePreviewProvider";
import { PreviewButton } from "./PreviewButton";
import { InvoiceCreateDialog } from "./InvoiceCreateDialog";
import { InvoiceNewButton } from "./InvoiceNewButton";
import { DocListToolbar } from "./DocListToolbar";
import {parsePage, paginationView, pageHrefBuilder, PAGE_SIZE, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { assertOrgCanMutate } from "@/lib/org-write";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule, getOrgModules } from "@/lib/module-access";
import { purchasePageFor } from "./[id]/match-rule";
import { branchWhere } from "@/lib/branches/scope";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { recordOnUserBranch } from "../branch-access";
import { branchForNewRecord } from "@/lib/branches/scope";
import { clientDisplayName } from "@/lib/client-name";

import { plural } from "@/lib/plural";
import { flash } from "@/lib/flash";
import { icontains } from "@/lib/db/search";
import { StockRefused } from "@/lib/inventory/stock";
import { writeInvoiceLinesTakingStock } from "@/lib/commercial/invoice-stock";
import { findLineWithoutSource, invoiceTypeFor, lineWithoutSourceMessage } from "@/lib/commercial/invoice-type";
import { docNo } from "@/lib/document-number-display";
import { readFailed } from "@/lib/read-failed";

export const dynamic = "force-dynamic";

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; status?: string; q?: string; aging?: string; create?: string; collect?: string; pay?: string; error?: string; reminded?: string; remindedBulk?: string; reminderSkipped?: string; reminderFailed?: string; reminderError?: string; voidSkipped?: string; page?: string; size?: string; revenue?: string; paid?: string; branch?: string; }>;
}) {
  const { user } = await getCurrentUserRole();
  if (!user.orgId) redirect("/dashboard");
  const db = orgDb(user.orgId);
  const canCreateInvoice = can.createInvoices(user);
  const canManageInvoicePayments = "ADMIN" === user.role || "OPS" === user.role || can.approveInvoices(user);
  const canOverrideDiscount = can.overrideDiscount(user);
  if (!(canCreateInvoice || canManageInvoicePayments)) {
    redirect("/dashboard");
  }

  // Org base currency for the Collect Revenue section totals
  const orgRow = user.orgId
    ? await prisma.organization.findUnique({ where: { id: user.orgId }, select: { baseCurrency: true, supportedCurrencies: true, timezone: true } }).catch(readFailed("(app)/documents/invoices/page.tsx", null))
    : null;

  // Whether the automatic ladder is actually chasing these invoices.
  const reminderStatus = reminderState(
    user.orgId
      ? await prisma.paymentReminderSettings
          .findUnique({ where: { orgId: user.orgId }, select: { enabled: true, dryRun: true } })
          .catch(readFailed("(app)/documents/invoices/page.tsx", null))
      : null,
  );
  const orgCurrency = normalizeCurrency(orgRow?.baseCurrency, "UGX");
  const orgCurrencies = parseSupportedCurrencies(orgRow?.supportedCurrencies, orgCurrency);

  const params = await searchParams;
  // ADR-012: someone who sees every branch may narrow the list to one, as on
  // the Jobs list. Only a view filter: actions keep the person's own limit.
  const branchView = await resolveBranchView(user.orgId, user, params.branch);
  const typeFilter = params.type ?? "all";
  const statusFilter = params.status ?? "all";
  const agingFilter = params.aging ?? "all";
  const q = (params.q ?? "").trim();
  // "revenue=2026-09": the invoices behind that month's bar on the dashboard's
  // revenue chart. The bar is money received (lib/finance/staff-revenue.ts),
  // so the list is the invoices a payment was received on that month.
  // ("paid" is the parameter's first name.)
  const paidMatch = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(params.revenue ?? params.paid ?? "");
  const paidMonth = paidMatch
    ? { year: Number(paidMatch[1]), month: Number(paidMatch[2]), ...monthRange(Number(paidMatch[1]), Number(paidMatch[2]), orgRow?.timezone ?? undefined) }
    : null;
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const errorParam = params.error ?? "";
  const remindedParam = params.reminded ?? "";
  const remindedBulkParam = params.remindedBulk ?? "";
  const reminderSkippedParam = params.reminderSkipped ?? "";
  const voidSkippedParam = params.voidSkipped ?? "";
  const reminderFailedParam = params.reminderFailed ?? "";
  const reminderErrorParam = params.reminderError ?? "";

  // ── Server actions ───────────────────────────────────────────────────────────

  async function createStandaloneInvoiceAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const db = orgDb(orgId);
    if (!can.createInvoices(user)) redirect("/dashboard");

    const clientId = String(formData.get("clientId") ?? "").trim();
    const requestedNewClient = {
      ...tidyClientNames({
        fullName: sanitizeText(String(formData.get("newClientFullName") ?? "")),
        organization: sanitizeOptionalText(String(formData.get("newClientOrganization") ?? "")),
      }),
      phone: sanitizeText(String(formData.get("newClientPhone") ?? "")),
      email: sanitizeOptionalText(String(formData.get("newClientEmail") ?? "")),
      address: sanitizeOptionalText(String(formData.get("newClientAddress") ?? "")),
    };
    const hasNewClient = Boolean(requestedNewClient.fullName || requestedNewClient.phone);
    const subject = String(formData.get("subject") ?? "").trim();
    // An invoice in another currency needs its rate, and only a currency the
    // business has switched on (Settings, Currencies) is taken.
    const money = readCurrencyAndRate({
      currency: formData.get("currency"),
      exchangeRate: formData.get("exchangeRate"),
      baseCurrency: org.baseCurrency,
    });
    if (money.error) redirect(`/documents/invoices?error=${encodeURIComponent(money.error)}`);
    if (!(org.supportedCurrencies as readonly string[]).includes(money.currency)) {
      redirect(`/documents/invoices?error=${encodeURIComponent(`${money.currency} is not switched on. Add it under Settings, Currencies.`)}`);
    }
    const currency = money.currency;
    // Home currency units for 1 of the invoice's own; 1 for a home invoice.
    const rateToHome = money.exchangeRateToBase ?? 1;
    const issueDateRaw = String(formData.get("issueDate") ?? "").trim();
    const dueDateRaw = String(formData.get("dueDate") ?? "").trim();
    const notes = String(formData.get("notes") ?? "").trim();
    const taxApplicable = String(formData.get("taxApplicable") ?? "") === "1";
    const requestedTaxRate = Number(String(formData.get("taxRate") ?? "0").trim());
    const taxRate = taxApplicable ? Math.min(Math.max(Number.isFinite(requestedTaxRate) ? requestedTaxRate : 0, 0), 100) : 0;
    const taxLabel = sanitizeText(String(formData.get("taxLabel") ?? "Tax")).slice(0, 32) || "Tax";

    let rawItems: Array<{ partId?: string | null; isService?: boolean; description?: string; quantity?: number; unitPrice?: number; discount?: number; serials?: string[] }> = [];
    try {
      const parsed = JSON.parse(String(formData.get("items") ?? "[]"));
      if (Array.isArray(parsed)) rawItems = parsed;
    } catch {
      rawItems = [];
    }

    // A business that keeps no stock is not asked where its goods come from.
    const unsourced = (await getOrgModules(orgId)).has("INVENTORY") ? findLineWithoutSource(rawItems) : undefined;
    if (unsourced) redirect(`/documents/invoices?error=${encodeURIComponent(lineWithoutSourceMessage(sanitizeText(String(unsourced.description))))}`);

    const items = rawItems.map((item) => {
      const partId = item.partId ? String(item.partId).trim() : null;
      const description = sanitizeText(String(item.description ?? ""));
      const quantity = Number(item.quantity);
      const unitPrice = Number(item.unitPrice);
      const requestedDiscount = Number(item.discount);
      const discountPercent = can.overrideDiscount(user)
        ? Math.min(Math.max(Number.isFinite(requestedDiscount) ? requestedDiscount : 0, 0), 100)
        : 0;
      const gross = quantity * unitPrice;
      const discountAmount = gross * (discountPercent / 100);
      const lineTotal = gross - discountAmount;
      return { partId, description, quantity, unitPrice, discountAmount, lineTotal, serials: Array.isArray(item.serials) ? item.serials.map(String) : [] };
    });

    if ((!clientId && !hasNewClient) || !items.length) {
      redirect("/documents/invoices?error=missing-fields");
    }
    if (hasNewClient && (requestedNewClient.fullName.length < 2 || requestedNewClient.phone.length < 3)) {
      redirect("/documents/invoices?error=missing-fields");
    }
    if (items.some((item) => !item.description || !Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isFinite(item.unitPrice) || item.unitPrice < 0)) {
      redirect("/documents/invoices?error=missing-fields");
    }

    let resolvedClientId = clientId || null;
    // A "new" client whose phone is already kept is that client, with their prices and limit.
    const knownClient = resolvedClientId || hasNewClient
      ? await db.client.findFirst({ where: resolvedClientId ? { id: resolvedClientId } : { phone: requestedNewClient.phone }, select: { id: true, wholesale: true } })
      : null;
    if (resolvedClientId && !knownClient) redirect("/documents/invoices?error=client-not-found");

    const partIds = [...new Set(items.map((item) => item.partId).filter((partId): partId is string => Boolean(partId)))];
    const taxByPart = new Map<string, { taxable: boolean; taxRate: number | null; saleUomFactor: number | null; unitCost: number | null }>();
    if (partIds.length) {
      const validParts = await prisma.part.findMany({ where: { id: { in: partIds }, orgId, isActive: true }, select: { id: true, name: true, taxable: true, taxRate: true, saleUomFactor: true, unitCost: true, sellingPrice: true, wholesalePrice: true, wholesaleMinQty: true, qtyOnHand: true } });
      if (validParts.length !== partIds.length) redirect("/documents/invoices?error=missing-fields");
      for (const part of validParts) taxByPart.set(part.id, { taxable: part.taxable, taxRate: part.taxRate, saleUomFactor: part.saleUomFactor, unitCost: part.unitCost });

      // Stock availability. The POS refuses to oversell; without this the same
      // product could be invoiced past zero and drive qtyOnHand negative, since
      // the loop below decrements unconditionally. Quantities are summed per
      // product first, so two lines of the same item cannot slip through.
      const stockById = new Map(validParts.map((part) => [part.id, part]));
      const wantedByPart = new Map<string, number>();
      for (const item of items) {
        if (!item.partId) continue;
        const factor = stockById.get(item.partId)?.saleUomFactor ?? 1;
        wantedByPart.set(item.partId, (wantedByPart.get(item.partId) ?? 0) + item.quantity * (factor || 1));
      }
      for (const [partId, wanted] of wantedByPart) {
        const part = stockById.get(partId);
        if (part && part.qtyOnHand - wanted < 0) {
          redirect(`/documents/invoices?error=${encodeURIComponent(`Not enough stock for ${part.name} — only ${part.qtyOnHand} on hand.`)}`);
        }
      }

      // A product's selling price is its minimum: an invoice line may be
      // negotiated up, never below the floor. Same rule as the POS till,
      // enforced here so it holds regardless of what the form sent.
      // The minimum is kept in the home currency; a line in another currency
      // is compared at the invoice's rate (lib/commercial/price-floor.ts).
      const belowFloor = findLineBelowMinimum(items, validParts, { rateToHome, wholesaleClient: knownClient?.wholesale });
      if (belowFloor) {
        redirect(`/documents/invoices?error=${encodeURIComponent(`${belowFloor.part.name} cannot be invoiced below its minimum of ${formatMoney(belowFloor.part.sellingPrice, org.baseCurrency)}.`)}`);
      }
    }

    const invoiceType = invoiceTypeFor({ sellsStock: partIds.length > 0 });
    const dueDate = dueDateRaw ? new Date(dueDateRaw) : null;
    const issuedAt = issueDateRaw ? new Date(issueDateRaw) : new Date();
    const subtotal = roundMoney(items.reduce((sum, item) => sum + item.lineTotal, 0), currency);
    // Per-product tax: each line taxed at its product's rate (exempt lines at 0),
    // falling back to the invoice's chosen rate. The chosen rate stays the master
    // on/off — when it's 0, nothing is taxed.
    //
    // Per-line taxes stay UNROUNDED and only the sum is rounded, matching POS and
    // quotations (computeLinesVat). Rounding each line first and then adding them
    // priced the same basket differently depending on which screen created it —
    // four UGX 25 lines at 18% came to 20 through this form but 18 through the
    // till, because each 4.5 rounded up to 5.
    const lineTaxes = items.map((item) => {
      const part = item.partId ? taxByPart.get(item.partId) : undefined;
      const taxable = part ? part.taxable : true;
      const rate = taxable ? (part?.taxRate ?? taxRate) : 0;
      return computeVat(item.lineTotal, { applicable: taxRate > 0, ratePercent: rate, inclusive: false }).vatAmount;
    });
    const taxAmount = roundMoney(lineTaxes.reduce((sum, tax) => sum + tax, 0), currency);
    const totalAmount = roundMoney(subtotal + taxAmount, currency);
    const invoiceSubject = sanitizeText(subject || items[0]?.description || "Invoice");

    // What the client may owe (ADR-015): an administrator can let it through.
    const overLimit = await overCreditLimit({ orgId, baseCurrency: org.baseCurrency, clientId: knownClient?.id, adding: totalAmount * rateToHome });
    if (overLimit && !(user.role === "ADMIN" && String(formData.get("allowOverCredit") ?? "") === "1")) {
      redirect(`/documents/invoices?error=${encodeURIComponent(creditLimitMessage(overLimit, org.baseCurrency))}`);
    }

    const invoice = await prisma.$transaction(async (tx) => {
      if (hasNewClient) {
        const existingClient = await tx.client.findFirst({
          where: { phone: requestedNewClient.phone, orgId },
          select: { id: true, email: true, organization: true, address: true },
        });
        if (existingClient) {
          resolvedClientId = existingClient.id;
          const fillMissing: { email?: string | null; organization?: string | null; address?: string | null } = {};
          if (!existingClient.email && requestedNewClient.email) fillMissing.email = requestedNewClient.email;
          if (!existingClient.organization && requestedNewClient.organization) fillMissing.organization = requestedNewClient.organization;
          if (!existingClient.address && requestedNewClient.address) fillMissing.address = requestedNewClient.address;
          if (Object.keys(fillMissing).length) await tx.client.update({ where: { id: existingClient.id }, data: fillMissing });
        } else {
          const createdClient = await tx.client.create({
            data: {
              orgId,
              fullName: requestedNewClient.fullName,
              phone: requestedNewClient.phone,
              email: requestedNewClient.email,
              organization: requestedNewClient.organization,
              address: requestedNewClient.address,
            },
            select: { id: true },
          });
          resolvedClientId = createdClient.id;
        }
      }
      if (!resolvedClientId) throw new Error("client-not-found");
      // Duplicate-submit guard: if an identical invoice for this client + total was
      // created seconds ago (a double-click on a slow server), reuse it instead of
      // creating another. Writes are serialised, so the 2nd submit sees the 1st.
      const recentDup = await tx.invoice.findFirst({
        where: { orgId, clientId: resolvedClientId, totalAmount, createdAt: { gte: new Date(Date.now() - 10_000) } },
        select: { id: true, invoiceNumber: true },
        orderBy: { createdAt: "desc" },
      });
      if (recentDup) return { id: recentDup.id, invoiceNumber: recentDup.invoiceNumber };
      await claimDocument(tx, orgId);
      const invoiceNumber = await nextAvailableInvoiceNumber(tx, orgId);
      const branchId = await branchForNewRecord(tx, orgId, user);
      const salesPersonId = await resolveSalesPersonId(tx, orgId, formData.get("salesPersonId"), user.id);
      const created = await tx.invoice.create({
        data: {
          orgId,
          branchId,
          clientId: resolvedClientId,
          createdById: user.id,
          salesPersonId,
          invoiceType,
          subject: invoiceSubject,
          invoiceNumber,
          currency,
          exchangeRateToBase: money.exchangeRateToBase,
          status: "ISSUED" as InvoiceStatus,
          totalAmount,
          issuedAt,
          dueDate,
          notes: notes ? sanitizeText(notes) : null,
        },
      });

      // A goods invoice: its part lines leave the shelf. The lines, their
      // unit and cost snapshots and what each took are written together
      // (lib/commercial/invoice-stock.ts). The stock module refuses to go
      // below zero; that sends the message back to the form and rolls the
      // invoice back.
      await writeInvoiceLinesTakingStock(tx, {
        orgId,
        invoiceId: created.id,
        invoiceNumber,
        userId: user.id,
        lines: items.map((item, index) => ({
          partId: item.partId,
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discountAmount: item.discountAmount,
          taxAmount: lineTaxes[index],
          lineTotal: item.lineTotal,
          serials: item.serials,
        })),
      }).catch((error) => {
        if (error instanceof StockRefused) redirect(`/documents/invoices?error=${encodeURIComponent(error.message)}`);
        throw error;
      });

      // In the same transaction: the plan's documents are counted from this.
      await recordAudit({
        orgId,
        actorUserId: user.id,
        entityType: "Invoice",
        entityId: created.id,
        action: "INVOICE_CREATED",
        summary: `${created.invoiceNumber} created: ${invoiceSubject}${taxAmount > 0 ? ` with ${taxLabel} ${taxRate}%` : ""}`,
      }, tx);

      if (overLimit) {
        await recordAudit({
          orgId, actorUserId: user.id, entityType: "Invoice", entityId: created.id, action: "CREDIT_LIMIT_ALLOWED",
          summary: creditAllowedSummary(overLimit, org.baseCurrency, `Invoice ${created.invoiceNumber}`),
        }, tx);
      }

      return { id: created.id, invoiceNumber: created.invoiceNumber };
    }).catch((error) => {
      if (error instanceof DocumentLimitReached) redirect(`/documents/invoices?error=${encodeURIComponent(error.message)}`);
      throw error;
    });
    revalidatePath("/documents/invoices");
    redirect(flash(`/documents/invoices/${linkRef(invoice.invoiceNumber, invoice.id)}?pay=1`, "Standalone invoice created"));
  }

  // Row-menu Send — works for standalone AND job-linked invoices, logs to the
  // outbox. Replaces the old form POSTs to /api/invoices/[id]/send /whatsapp,
  // which were never real routes (they 404'd).
  async function sendInvoiceRowShareAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    // Sending an invoice is how the org gets paid, so it follows the payment rule.
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });
    if (!(can.viewFinancials(user) || ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role))) return;
    const invoiceId = String(formData.get("invoiceId") ?? "").trim();
    const channel = String(formData.get("channel") ?? "") === "email" ? "email" : "whatsapp";
    if (!invoiceId) return;
    if (!(await recordOnUserBranch(user, orgId, "invoice", invoiceId))) return;
    await shareInvoiceDocument({ orgId, invoiceId, channel });
    revalidatePath("/documents/invoices");
  }

  // ── Data fetching ────────────────────────────────────────────────────────────

  // Sales staff see the invoices they raised; see lib/nav/page-guards.
  // Staff limited to a branch see that branch's invoices (ADR-012); anyone
  // else sees every branch or the one they picked.
  const where: Prisma.InvoiceWhereInput = { ...branchView.where, ...(ownDocumentsOnly(user) ? { createdById: user.id } : {}) };
  if (typeFilter !== "all") where.invoiceType = typeFilter as InvoiceType;
  // "OVERDUE" is a chip, not a stored status (invoices are DRAFT, ISSUED,
  // PAID or VOID): it narrows to issued ones here and to past-due below.
  if (statusFilter === "OVERDUE") where.status = "ISSUED" as InvoiceStatus;
  else if (statusFilter !== "all") where.status = statusFilter as InvoiceStatus;
  if (paidMonth) {
    const inMonth = { gte: paidMonth.start, lte: paidMonth.end };
    where.AND = [{ payments: { some: { ...CASH_IN_PAYMENT, receivedAt: inMonth } } }];
  }
  // Search in the DB, not in-memory over the top-150, so older invoices are findable.
  if (q) {
    where.OR = [
      { invoiceNumber: icontains(q) },
      { subject: icontains(q) },
      { job: { jobNumber: icontains(q) } },
      { job: { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } } },
      { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } },
    ];
  }

  type InvoiceRow = {
    id: string;
    invoiceNumber: string;
    invoiceType: string;
    subject: string | null;
    customerName: string | null;
    issuedAt: Date;
    dueDate: Date | null;
    currency: string | null;
    exchangeRateToBase: number | null;
    totalAmount: number;
    paidAmount: number;
    creditNotes: Array<{ totalAmount: number; currency: string; exchangeRateToBase: number | null }>;
    status: string;
    notes: string | null;
    job: { id: string; jobNumber: string; status: JobStatus; client: { fullName: string; organization: string | null; phone: string; email: string | null } } | null;
    client: { id: string; fullName: string; organization: string | null; phone: string; email: string | null } | null;
    payments: Array<{ id: string }>;
    deliveryNotes: Array<{ id: string }>;
  };

  let invoices: InvoiceRow[] = [];

  const invoiceSelect = {
    id: true,
    invoiceNumber: true,
    customerName: true,
    invoiceType: true,
    subject: true,
    issuedAt: true,
    dueDate: true,
    currency: true,
    exchangeRateToBase: true,
    totalAmount: true,
    paidAmount: true,
    creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
    status: true,
    notes: true,
    job: {
      select: {
        id: true,
        jobNumber: true,
        status: true,
        client: { select: { fullName: true, organization: true, phone: true, email: true } },
      },
    },
    client: { select: { id: true, fullName: true, organization: true, phone: true, email: true } },
    payments: { select: { id: true }, take: 1 },
    deliveryNotes: { select: { id: true }, take: 1 },
  } satisfies Prisma.InvoiceSelect;
  // Tab counts and owed figures ignore the status tab, as the tabs do.
  const countWhere: Prisma.InvoiceWhereInput = { ...where };
  delete countWhere.status;
  // The list shows the newest 150. Owed and overdue are read from every issued
  // invoice instead: an older unpaid invoice fell outside the 150, so this
  // page said 11 overdue while the dashboard, which counts them all, said 16.
  // Issued invoices are the unpaid ones, so this stays a short list.
  const [raw, issuedRaw, collectedSum] = await Promise.all([
    db.invoice.findMany({ where, orderBy: { issuedAt: "desc" }, take: 150, select: invoiceSelect }),
    db.invoice.findMany({ where: { ...countWhere, status: "ISSUED" as InvoiceStatus }, orderBy: { issuedAt: "desc" }, select: invoiceSelect }),
    db.invoice.aggregate({ where: { AND: [where, { status: { not: "VOID" as InvoiceStatus } }] }, _sum: { paidAmount: true } }),
  ]);
  invoices = raw.map((inv) => ({ ...inv, invoiceType: inv.invoiceType ?? "REPAIR" }));
  const issuedInvoices: InvoiceRow[] = issuedRaw.map((inv) => ({ ...inv, invoiceType: inv.invoiceType ?? "REPAIR" }));
  // A missing table is not an empty list: the schema reaches the database only
  // through prisma migrate deploy, so failing here means the deployment is
  // broken and the page's error boundary should say so.

  const now = new Date();
  const paymentTermsDays = await paymentTermsDaysFor(user.orgId);
  const tradeOrg = user.orgId ? (await loadScreenWords(user.orgId).catch(() => null))?.staged ?? false : false;
  // Compute aging for each outstanding invoice
  const ageOf = (inv: InvoiceRow) => {
    // After credit notes (lib/commercial/amount-owed).
    const owed = documentOwed(inv, orgCurrency);
    // Per-row cells show the invoice's own currency; the KPI sums base.
    const balance = owed.doc.owed;
    const balanceBase = owed.base.owed;
    const isVoid = inv.status === "VOID";
    // Void wins over paid, and a zero-total document is not "paid". isPaid was
    // read before isVoid everywhere below, so a voided invoice with no balance
    // left — one that had been paid before it was voided — showed as "Paid",
    // with a green "Cleared" badge and "Fully paid — no void" where its own row
    // menu should say "Voided". A draft with no lines yet has a zero balance for
    // the same arithmetic reason and was labelled paid on the same line.
    const isPaid = !isVoid && inv.totalAmount > 0 && (balance <= 0 || inv.status === "PAID");
    // A job finished or closed with nothing to charge gets a settled zero
    // invoice (ADR-006): it is neither paid money nor owed.
    const isNoCharge = !isVoid && inv.status === "PAID" && inv.totalAmount <= 0;
    // Owed means issued and not yet settled. A draft is not owed: the customer
    // has not been sent it. This is the dashboard's receivables rule, so the
    // Outstanding figure and the aging buckets here agree with it.
    const isOwed = !isPaid && !isNoCharge && !isVoid && inv.status !== "DRAFT";
    let daysOverdue = 0;
    if (isOwed) {
      daysOverdue = Math.floor((now.getTime() - invoiceDueDate(inv, paymentTermsDays).getTime()) / 86400000);
    }
    // Overdue: issued, still owed, a full day past its due date, by the one
    // rule every page uses (lib/finance/invoice-due.ts, AK2a).
    const isOverdue = inv.status === "ISSUED" && !isPaid && !isVoid && daysOverdue >= 1;
    // Settled by a credit note rather than money (a trade job cancelled with
    // its bill cleared): it reads Credited, so nobody takes it for money in.
    const isCreditedOff = tradeOrg && isPaid && owed.credited > 0 && owed.netPaid < inv.totalAmount;
    return { ...inv, balance, balanceBase, isPaid, isVoid, isOwed, daysOverdue, isOverdue, isCreditedOff, isNoCharge };
  };
  const withAging = invoices.map(ageOf);
  // Every issued invoice under the current status tab (none under Paid, Draft
  // or Void): what the owed figures, the aging views and the Overdue tab read.
  const owedScope = statusFilter === "all" || statusFilter === "ISSUED" || statusFilter === "OVERDUE";
  const issuedAging = issuedInvoices.map(ageOf);

  // Tab counts for the current search/type, whatever status tab is open.
  // Overdue is the isOverdue rule above, due date or days to pay, on every
  // issued invoice. It counted only invoices with a due date typed in, so it
  // said 6 where the list below it showed 11.
  const statusCounts = await db.invoice.groupBy({ by: ["status"], where: countWhere, _count: { _all: true } });
  const countByStatus = new Map(statusCounts.map((r) => [r.status as string, r._count._all]));
  const tabCounts: Record<string, number> = {
    all: statusCounts.reduce((s, r) => s + r._count._all, 0),
    ISSUED: countByStatus.get("ISSUED") ?? 0,
    // A bill cleared by a credit note is not money in: the Paid tab leaves it out.
    PAID: Math.max(0, (countByStatus.get("PAID") ?? 0) - withAging.filter((i) => i.isCreditedOff || i.isNoCharge).length),
    OVERDUE: issuedAging.filter((i) => i.isOverdue).length,
  };

  // Apply aging filter
  const filtered = (() => {
    // Text search is applied in the DB query above (where.OR); only aging is JS.
    // An aging view, the Issued tab and the Overdue tab read every issued
    // invoice; the other views read the newest 150.
    const owedView = agingFilter !== "all" || statusFilter === "OVERDUE" || statusFilter === "ISSUED";
    const rows = owedView ? (owedScope ? issuedAging : []) : withAging;
    const base = statusFilter === "OVERDUE"
      ? rows.filter((i) => i.isOverdue)
      : statusFilter === "PAID"
        ? rows.filter((i) => !i.isCreditedOff && !i.isNoCharge)
        : rows;
    // Every invoice past its due date and still owed: what the dashboard's
    // "Overdue invoices" row counts and opens.
    if (agingFilter === "overdue") return base.filter((i) => i.isOverdue);
    if (agingFilter === "current") return base.filter((i) => i.isOwed && i.daysOverdue <= 0);
    if (agingFilter === "1-30") return base.filter((i) => i.isOwed && i.daysOverdue >= 1 && i.daysOverdue <= 30);
    if (agingFilter === "31-60") return base.filter((i) => i.isOwed && i.daysOverdue >= 31 && i.daysOverdue <= 60);
    if (agingFilter === "61+") return base.filter((i) => i.isOwed && i.daysOverdue >= 61);
    return base;
  })();

  // KPIs/aging/summaries stay computed from the full `filtered` array; only the
  // rendered list rows are paginated.
  const pageView = paginationView(page, filtered.length, pageSize);
  const pageRows = filtered.slice(pageView.skip, pageView.skip + pageView.take);
  const invoicesHrefFilters = {
    type: typeFilter !== "all" ? typeFilter : "",
    status: statusFilter !== "all" ? statusFilter : "",
    aging: agingFilter !== "all" ? agingFilter : "",
    q,
    size: pageSize !== PAGE_SIZE ? pageSize : "",
    branch: branchView.picked ?? "",
  };
  const invoicesHref = pageHrefBuilder("/documents/invoices", invoicesHrefFilters);
  const invoicesHrefSize = sizeHrefBuilder("/documents/invoices", invoicesHrefFilters);

  const modules = await getOrgModules(user.orgId);
  const [clients, invoiceParts, invoiceTaxRates, branding] = await Promise.all([
    db.client
      .findMany({
        where: {},
        orderBy: { fullName: "asc" },
        take: 300,
        select: { id: true, fullName: true, phone: true, email: true, organization: true, address: true, wholesale: true },
      })
      .catch(readFailed("(app)/documents/invoices/page.tsx", [])),
    prisma.part.findMany({
      where: { orgId: user.orgId, isActive: true },
      orderBy: { name: "asc" },
      // All of them: one left out could not be sold on an invoice.
      select: { id: true, sku: true, name: true, unitCost: true, sellingPrice: true, wholesalePrice: true, wholesaleMinQty: true, trackSerials: true, saleUomFactor: true, taxable: true, taxRate: true, qtyOnHand: true },
    }).then(costsFor(user)).catch(readFailed("(app)/documents/invoices/page.tsx", [])),
    prisma.taxRate.findMany({
      where: { orgId: user.orgId, isActive: true, appliesToSales: true },
      orderBy: [{ isDefault: "desc" }, { code: "asc" }],
      select: { id: true, name: true, code: true, rate: true, isDefault: true },
    }).catch(readFailed("(app)/documents/invoices/page.tsx", [])),
    getDocumentBrandingSettings(user.orgId).catch(() => ({
      vatDefaultApplicable: false,
      vatRatePercent: 18,
      vatLabel: "VAT",
    })),
  ]);
  const defaultInvoiceTaxRate = invoiceTaxRates.find((rate) => rate.isDefault) ?? null;
  const salesPeople = canCreateInvoice ? await loadSalesPeople(prisma, user.orgId, user) : [];

  const leads = await db.lead
    .findMany({
      where: { orgId: user.orgId, ...branchWhere(user), status: { notIn: ["LOST", "STALE"] } },
      orderBy: { updatedAt: "desc" },
      take: 150,
      select: { id: true, fullName: true, phone: true, email: true, organization: true, interest: true },
    })
    .catch(readFailed("(app)/documents/invoices/page.tsx", []));

  const jobs = await db.job
    .findMany({
      where: { orgId: user.orgId, ...branchWhere(user), status: { notIn: ["CLOSED"] } },
      orderBy: { updatedAt: "desc" },
      take: 150,
      select: {
        id: true,
        jobNumber: true,
        brand: true,
        model: true,
        client: { select: { fullName: true, phone: true, address: true, organization: true } },
      },
    })
    .catch(readFailed("(app)/documents/invoices/page.tsx", []));

  // ── Aging analysis ────────────────────────────────────────────────────────
  const outstanding = owedScope ? issuedAging.filter((i) => i.isOwed) : withAging.filter((i) => i.isOwed);

  const totalCollected = collectedSum._sum.paidAmount ?? 0;
  // In base currency, as the KPI is labelled: summing each invoice's own-currency
  // balance mixed currencies.
  const totalOutstanding = outstanding.reduce((s, i) => s + i.balanceBase, 0);

  const reminderReturnQuery = new URLSearchParams();
  if (typeFilter !== "all") reminderReturnQuery.set("type", typeFilter);
  if (statusFilter !== "all") reminderReturnQuery.set("status", statusFilter);
  if (agingFilter !== "all") reminderReturnQuery.set("aging", agingFilter);
  if (q) reminderReturnQuery.set("q", q);
  if (branchView.picked) reminderReturnQuery.set("branch", branchView.picked);
  const reminderReturnTo = `/documents/invoices${reminderReturnQuery.toString() ? `?${reminderReturnQuery.toString()}` : ""}`;
  const reminderContext = {
    returnTo: reminderReturnTo,
    aging: agingFilter !== "all" ? agingFilter : undefined,
    branch: branchView.picked ?? undefined,
  };
  const bulkAgingBucket =
    agingFilter === "1-30" || agingFilter === "31-60" || agingFilter === "61+"
      ? agingFilter
      : null;
  const overdueInView = filtered.filter((i) => i.isOverdue);
  // The bucket button's number is what its action reaches: the same query,
  // branch, own-documents rule and cap (lib/commercial/invoice-reminders).
  const bulkReminderCount = bulkAgingBucket && canManageInvoicePayments
    ? await countOverdueInvoiceRemindersForBucket({
        orgId: user.orgId,
        bucket: bulkAgingBucket,
        branchId: branchView.where.branchId ?? null,
        createdById: ownDocumentsOnly(user) ? user.id : null,
      })
    : 0;


  return (
    <InvoicePreviewProvider>
    <section className="space-y-4">
      {paidMonth && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[0.8125rem]">
          <p className="font-semibold text-[var(--ink)]">
            Invoices behind the revenue for {new Date(Date.UTC(paidMonth.year, paidMonth.month - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}
          </p>
          <p className="text-[var(--ink-muted)]">Not listed here: till sales, refunds and older repairs paid without an invoice.</p>
          <Link href={`/documents/invoices${branchQuery(branchView, "?")}`} className="ml-auto font-semibold text-[var(--accent)] underline underline-offset-2">Show all invoices</Link>
        </div>
      )}

      {/* Said here because this is the page where someone looks at overdue
          invoices and decides whether the automatic ladder has them covered. */}
      {reminderStatus.looksOnButSendsNothing && (
        <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <p className="text-[0.8125rem] font-semibold text-amber-500">{reminderStatus.headline}</p>
          <p className="mt-1 text-[0.8125rem] text-[var(--ink-muted)]">
            Chase these by hand until preview is off.{" "}
            {canFollow("/settings/notifications", user) ? (
              <a href="/settings/notifications" className="font-semibold text-[var(--accent)] underline underline-offset-2">
                Reminder settings
              </a>
            ) : "Ask an administrator to check the reminder settings."}
          </p>
        </div>
      )}

      {user.orgId && can.createInvoices(user) ? <PlanLimitLine orgId={user.orgId} kind="documents" seePlans={user.role === "ADMIN"} /> : null}

      {errorParam && (
        <div className="flex items-center gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-red-500" aria-hidden>
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="8" x2="12" y2="12"/>
            <line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <p className="text-[0.8125rem] font-medium text-red-700">
            {/* Known codes get friendly text; anything else is already a
                human-readable message from the server (e.g. a price floor),
                so show it rather than burying it under "Something went wrong". */}
            {errorParam === "missing-fields"
              ? "Please fill in all required fields."
              : errorParam === "client-not-found"
                ? "Client not found."
                : errorParam.includes(" ")
                  ? errorParam
                  : "Something went wrong."}
          </p>
        </div>
      )}
      {remindedParam === "1" && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5">
          <p className="text-[0.8125rem] font-medium text-emerald-700">Payment reminder queued via outbox.</p>
        </div>
      )}
      {remindedBulkParam && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5">
          <p className="text-[0.8125rem] font-medium text-emerald-700">
            Reminders queued for {remindedBulkParam} invoice{Number(remindedBulkParam) === 1 ? "" : "s"}.
            {reminderSkippedParam ? ` Skipped ${reminderSkippedParam}.` : ""}
            {reminderFailedParam && Number(reminderFailedParam) > 0 ? ` Failed ${reminderFailedParam}.` : ""}
          </p>
        </div>
      )}
      {reminderErrorParam && (
        <div className="flex items-center gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5">
          <p className="text-[0.8125rem] font-medium text-red-700">
            {reminderErrorParam === "forbidden" ? "You do not have permission to send invoice reminders." : decodeURIComponent(reminderErrorParam)}
          </p>
        </div>
      )}
      {voidSkippedParam && Number(voidSkippedParam) > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5">
          <p className="text-[0.8125rem] font-medium text-amber-700">
            Skipped {voidSkippedParam} invoice{Number(voidSkippedParam) === 1 ? "" : "s"} with payments recorded. Refund the payments first, then void.
          </p>
        </div>
      )}

      {branchView.showPicker ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}

      <StatCards
        cards={[
          // Roles without the accounts summary see counts, not business-wide money.
          can.viewAccountsSummary(user)
            ? { label: "Outstanding", value: formatMoney(totalOutstanding, orgCurrency), sub: "owed to you", tone: totalOutstanding > 0 ? "warn" : "neutral" }
            // The same count as the Unpaid tab beside it.
            : { label: "Unpaid", value: tabCounts.ISSUED, sub: "open invoices", tone: tabCounts.ISSUED > 0 ? "warn" : "neutral" },
          { label: "Overdue", value: overdueInView.length, sub: "past due", tone: overdueInView.length > 0 ? "crit" : "neutral" },
          ...(can.viewAccountsSummary(user)
            ? [{ label: "Collected", value: formatMoney(totalCollected, orgCurrency), sub: "paid to date", tone: "good" as const }]
            : []),
        ]}
      />

      {(() => {
        const keep: Record<string, string> = {
          type: typeFilter !== "all" ? typeFilter : "",
          aging: agingFilter !== "all" ? agingFilter : "",
          size: pageSize !== PAGE_SIZE ? String(pageSize) : "",
          revenue: paidMonth ? `${paidMonth.year}-${String(paidMonth.month).padStart(2, "0")}` : "",
          branch: branchView.picked ?? "",
        };
        const href = (status: string, query: string) => {
          const p = new URLSearchParams(Object.entries(keep).filter(([, v]) => v));
          if (query) p.set("q", query);
          if (status !== "all") p.set("status", status);
          const qs = p.toString();
          return qs ? `/documents/invoices?${qs}` : "/documents/invoices";
        };
        const TABS = [
          { key: "all", label: "All" },
          { key: "ISSUED", label: "Unpaid" },
          { key: "PAID", label: "Paid" },
          { key: "OVERDUE", label: "Overdue" },
        ];
        return (
          <DocListToolbar
            action="/documents/invoices"
            q={q}
            hidden={{ ...keep, status: statusFilter !== "all" ? statusFilter : "" }}
            clearHref={href(statusFilter, "")}
            label="Search invoices"
            placeholder="Search invoice #, customer or job #"
            phonePlaceholder="Search invoices"
            tabs={TABS.map((t) => ({
              ...t,
              href: href(t.key, q),
              active: statusFilter === t.key,
              count: tabCounts[t.key] ?? 0,
              danger: t.key === "OVERDUE",
            }))}
            extra={can.approveInvoices(user) && can.exportMoney(user) ? (
              <a href={`/api/reports/export?type=invoices${branchQuery(branchView)}`} className="px-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]" title="Download this month's invoices as a spreadsheet file">Export</a>
            ) : undefined}
            primary={canCreateInvoice ? <InvoiceNewButton className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold" /> : null}
            phonePrimary={canCreateInvoice ? <InvoiceNewButton className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold" /> : null}
          />
        );
      })()}

      {/* The other half of the restored feature. bulkAgingBucket and
          overdueInView are computed above and existed only to drive this, so
          both were dead alongside it. Shown only when an aging filter is
          active, which is what makes "all in this bucket" a defined set. */}
      {bulkAgingBucket && bulkReminderCount > 0 && canManageInvoicePayments ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3">
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            {plural(bulkReminderCount, "overdue invoice")} in the{" "}
            <span className="font-semibold text-[var(--ink)]">{bulkAgingBucket === "61+" ? "61+ days" : `${bulkAgingBucket} days`}</span> bucket
          </p>
          <InvoiceOverdueReminderBulkButton aging={bulkAgingBucket} count={bulkReminderCount} context={reminderContext} />
        </div>
      ) : null}

      <div>
        {filtered.length > 0 ? (
          <BulkSelectionProvider pageIds={filtered.map((r) => r.id)}>
            <BulkActionBar />
            {(() => {
              // Keyed by the label shown, which is what it is looked up by. It
              // was keyed by status code ("PAID", "ISSUED"), so no label ever
              // matched and every badge, Overdue included, fell back to grey.
              const INV_STATUS_TONES: Record<string, BadgeTone> = {
                Paid: "success",
                Credited: "neutral",
                "No charge": "neutral",
                Overdue: "danger",
                Outstanding: "warning",
                Void: "neutral",
                Draft: "neutral",
              };

              // pageRows, not filtered: the paginated slice was computed on
              // line 452 and then never used, so every page rendered the whole
              // result set while the footer counted a page of it. On a book of
              // any size the list ignored both the page and the chosen size.
              const rows = pageRows.map((inv) => {
                const clientName = printedCustomerName(inv.customerName, clientDisplayName(inv.job?.client ?? inv.client, "—"));
                const invoiceCurrency = normalizeCurrency(inv.currency ?? orgCurrency, "UGX");
                const isOverdue = inv.isOverdue;
                const statusLabel = inv.isNoCharge
                  ? "No charge"
                  : inv.isCreditedOff
                  ? "Credited"
                  : inv.isPaid
                  ? "Paid"
                  : inv.status === "VOID"
                  ? "Void"
                  : inv.status === "DRAFT"
                  ? "Draft"
                  : isOverdue
                  ? "Overdue"
                  : "Outstanding";
                const customer = inv.job?.client ?? inv.client;
                return {
                  id: inv.id,
                  invoiceNumber: inv.invoiceNumber,
                  client: clientName,
                  phone: customer?.phone ?? null,
                  email: customer?.email ?? null,
                  // Carried onto the row because the actions menu below branches
                  // on them. They were read there while this object never
                  // produced them, so both guards saw `undefined`: every row —
                  // paid and voided included — offered "Collect Payment" and
                  // "View to Void". The row was cast to `any`, so nothing
                  // complained. The server refuses both, so this misled the
                  // reader rather than corrupting anything.
                  isPaid: inv.isPaid,
                  isVoid: inv.isVoid,
                  isOverdue,
                  canRemind: inv.status === "ISSUED" && inv.isOwed && inv.balance > 0,
                  statusLabel,
                  owed: !inv.isPaid && inv.status !== "VOID" && inv.balance > 0 ? formatMoney(inv.balance, invoiceCurrency) : null,
                  statusBadge: <StatusBadge tone={toneFor(INV_STATUS_TONES, statusLabel)}>{statusLabel}</StatusBadge>,
                  amount: formatMoney(inv.totalAmount, invoiceCurrency),
                  rateNote: <NeedsRateNote row={inv} baseCurrency={orgCurrency} />,
                  issued: inv.issuedAt ? formatEATDate(inv.issuedAt) : "—",
                  due: inv.dueDate ? formatEATDate(inv.dueDate) : "—",
                  // One badge per row: the status column already says Paid.
                  balance: inv.isPaid
                    ? <span className="text-[var(--ink-muted)]">—</span>
                    : inv.status === "VOID"
                    ? <span className="text-[var(--ink-muted)]">—</span>
                    : <span className={`whitespace-nowrap font-semibold tabular-nums ${isOverdue ? "text-red-600 dark:text-red-400" : "text-[var(--ink)]"}`}>{formatMoney(inv.balance, invoiceCurrency)}</span>,
                };
              });

              type InvoiceRow = (typeof rows)[number];

              // Typed, not `any`: the missing-field bug above was invisible
              // precisely because this parameter accepted anything. With the row
              // type inferred from `rows`, reading a field that is not there is
              // a compile error rather than a silently falsy branch.
              const actions = (row: InvoiceRow) => (
                <RowActionsMenu label={`Invoice ${row.invoiceNumber}`}>
                  <ContactMenuItems phone={row.phone} email={row.email} />
                  {row.phone || row.email ? <MenuSection label="This invoice" /> : null}
                  <MenuActionLink href={`/documents/invoices/${linkRef(row.invoiceNumber, row.id)}`} icon="open">Open</MenuActionLink>
                  <PreviewButton invoiceId={row.id} />
                  <MenuActionLink href={`/documents/invoices/${linkRef(row.invoiceNumber, row.id)}?edit=1`} icon="save">Edit</MenuActionLink>
                  <MenuActionLink href={`/api/invoices/${row.id}/pdf?download=1`} external icon="download">Download PDF</MenuActionLink>
{!row.isPaid && !row.isVoid ? (
                  <MenuActionLink href={`/documents/invoices/${linkRef(row.invoiceNumber, row.id)}?pay=1`} icon="payment" tone="success">
                    Collect Payment
                  </MenuActionLink>
                ) : null}

                  <MenuSection label="Send" />
                  <form action={sendInvoiceRowShareAction}>
                    <input type="hidden" name="invoiceId" value={row.id} />
                    <input type="hidden" name="channel" value="email" />
                    <MenuActionButton icon="open">Send by email</MenuActionButton>
                  </form>
                  <form action={sendInvoiceRowShareAction}>
                    <input type="hidden" name="invoiceId" value={row.id} />
                    <input type="hidden" name="channel" value="whatsapp" />
                    <MenuActionButton icon="whatsapp" tone="success">Send by WhatsApp</MenuActionButton>
                  </form>
                  {/* Restored. The overdue reminder shipped in "one-click overdue
                      reminders via outbox", and the later rewrite of this page
                      dropped the JSX while leaving the imports, the server
                      actions and reminderContext in place — so a finished,
                      org-guarded feature became unreachable and nothing said so.
                      The AI insights page tells the reader their invoices are
                      overdue; this is the control that acts on it. */}
                  {/* Not only the late ones: a client can be reminded before the due
                      date too, and that message says when it is due. */}
                  {row.canRemind && canManageInvoicePayments ? (
                    <InvoiceOverdueReminderButton invoiceId={row.id} context={reminderContext} compact />
                  ) : null}
                  <MenuSection label="Danger zone" />
                  {row.isPaid ? (
                    <span className="px-3 py-1.5 text-[0.8125rem] text-[var(--ink-muted)]">Fully paid — no void</span>
                  ) : row.isVoid ? (
                    <span className="px-3 py-1.5 text-[0.8125rem] text-[var(--ink-muted)]">Voided</span>
) : (
                  <MenuActionLink href={`/documents/invoices/${linkRef(row.invoiceNumber, row.id)}`} icon="delete" tone="danger">
                    View to Void
                  </MenuActionLink>
                )}
                </RowActionsMenu>
              );

              return (
                <DataTable stickyHeader
                  rows={rows}
                  getRowKey={(r) => r.id}
                  empty="No invoices found."
                  columns={[
                    { key: "select", header: "", className: "w-8", cell: (row: InvoiceRow) => <RowCheckbox invoiceId={row.id} /> },
                    // Customer first and bold; the invoice number quiet under it.
                    { key: "client", header: "Customer", className: "min-w-[220px]", cell: (row: InvoiceRow) => (
                      <div className="min-w-0">
                        <Link href={`/documents/invoices/${linkRef(row.invoiceNumber, row.id)}`} className="block min-w-0 group/link">
                          <span className="block truncate font-semibold text-[var(--ink)] group-hover/link:underline">{row.client}</span>
                          <span className="mono block truncate whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)]">{docNo(row.invoiceNumber)}</span>
                        </Link>
                        {row.phone ? <PhoneLinks phone={row.phone} /> : null}
                      </div>
                    )},
                    { key: "status", header: "Status", className: "w-[100px]", cell: (row: InvoiceRow) => row.statusBadge },
                    { key: "amount", header: "Amount", align: "right", className: "w-[110px]", cell: (row: InvoiceRow) => <span className="tabular-nums whitespace-nowrap">{row.amount}{row.rateNote}</span> },
                    { key: "issued", header: "Issued", className: "w-[100px]", cell: (row: InvoiceRow) => <span className="whitespace-nowrap">{row.issued}</span> },
                    { key: "due", header: "Due", className: "w-[100px]", cell: (row: InvoiceRow) => <span className="whitespace-nowrap">{row.due}</span> },
                    { key: "balance", header: "Balance", align: "right", className: "w-[120px]", cell: (row: InvoiceRow) => row.balance },
                  ]}
                  actions={actions}
                  // Phone row: who and how much first, then what is still owed.
                  // Selecting several invoices is a desktop task, so no checkbox.
                  renderMobileCard={(row: InvoiceRow) => (
                    <div className="relative">
                      <Link href={`/documents/invoices/${linkRef(row.invoiceNumber, row.id)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="line-clamp-2 text-[0.9375rem] font-semibold text-[var(--ink)]">{row.client}</p>
                          <p className="shrink-0 text-right text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{row.amount}{row.rateNote}</p>
                        </div>
                        <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[0.75rem]">
                          <p className="text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                            {docNo(row.invoiceNumber)} · {row.due !== "—" ? `due ${row.due}` : row.issued}
                          </p>
                          <p className={`shrink-0 font-semibold ${
                            row.statusLabel === "Paid" ? "text-emerald-400"
                              : row.statusLabel === "Overdue" ? "text-red-400"
                              : row.statusLabel === "Void" || row.statusLabel === "Draft" ? "text-[var(--ink-muted)]"
                              : "text-amber-400"
                          }`}>
                            {row.statusLabel === "Paid" ? "Paid"
                              : row.owed ? `${row.owed} ${row.statusLabel === "Overdue" ? "overdue" : "owed"}`
                              : row.statusLabel}
                          </p>
                        </div>
                      </Link>
                      {/* Outside the row link, so a tap dials instead of opening the invoice. */}
                      {row.phone ? (
                        <div className="-mt-2 px-4 pb-2 pr-14">
                          <PhoneLinks phone={row.phone} />
                        </div>
                      ) : null}
                      <div className="absolute right-2 top-1/2 -translate-y-1/2">{actions(row)}</div>
                    </div>
                  )}
                />
              );
            })()}
          </BulkSelectionProvider>
        ) : (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-8 text-center text-[0.8125rem] text-[var(--ink-muted)]">
            No invoices found. Click <strong>New invoice</strong> to create one.
          </div>
        )}

        <TablePagination
          page={pageView.page}
          totalPages={pageView.totalPages}
          rangeStart={pageView.rangeStart}
          rangeEnd={pageView.rangeEnd}
          total={pageView.total}
          unit="invoices"
          hrefForPage={invoicesHref}
          pageSize={pageSize}
          hrefForSize={invoicesHrefSize}
        />
      </div>

</section>
<InvoiceCreateDialog
  currency={orgCurrency}
  currencies={orgCurrencies}
  canOverrideDiscount={canOverrideDiscount}
  clients={toClientSafe(clients)}
  leads={toClientSafe(leads)}
  jobs={toClientSafe(jobs)}
  parts={toClientSafe(invoiceParts)}
  taxRates={toClientSafe(invoiceTaxRates)}
  defaultTaxApplicable={branding.vatDefaultApplicable ?? false}
  defaultTaxRate={defaultInvoiceTaxRate?.rate ?? branding.vatRatePercent ?? 0}
  defaultTaxLabel={defaultInvoiceTaxRate?.code ?? branding.vatLabel ?? "Tax"}
  action={createStandaloneInvoiceAction}
  purchaseHref={purchasePageFor(user, modules)}
  tracksStock={modules.has("INVENTORY")}
  canAddItems={can.manageInventory(user)}
  canAllowCredit={user.role === "ADMIN"}
  salesPeople={salesPeople}
  defaultSalesPersonId={user.id}
 />
</InvoicePreviewProvider>
  );
}
