/**
 * Spreadsheet downloads of the list pages: GET /api/lists/export?type=...
 *
 * One entry in EXPORTS per list. Each entry says who may download it
 * (`allowed`, the same rule as the page the list lives on, and `module` where
 * the page sits behind one) and builds its rows (`build`). Every query is
 * filtered by the signed-in user's `orgId`, and each list honours the filters
 * its page carries in the address, so the file holds what the screen shows,
 * all pages of it, up to MAX_ROWS.
 *
 * tests/unit/list-exports-guards.test.ts reads this file and fails if an
 * entry has no `allowed` rule or a query without `orgId`.
 */
import { realSuppliers } from "@/lib/inventory/purchase-details";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { NextRequest, NextResponse } from "next/server";
import { DeliveryMethod, OrgModule, PaymentMethod, QuotationStatus, type Prisma } from "@prisma/client";

import { getClientBill } from "@/lib/billing";
import { clientDisplayName } from "@/lib/client-name";
import { csvDate, csvMoney, csvResponse, csvWords, toCsv, type CsvCell, type CsvColumn } from "@/lib/csv";
import { rowToBase } from "@/lib/currency";
import { periodFromParam } from "@/lib/date-ranges";
import { icontains } from "@/lib/db/search";
import { canAccessDocumentsHub } from "@/lib/documents/routes";
import { dateFilterForDocumentPeriod } from "@/lib/documents/period-filters";
import { loadOwedByClient } from "@/lib/finance/aged-receivables";
import { canAccessAccountantFinance, canAccessFinanceHub } from "@/lib/finance/routes";
import { JOB_LIST_FILTER_KEYS, jobListWhere, type JobListFilters } from "@/lib/jobs/list-where";
import { apiModuleDenied, getOrgModules } from "@/lib/module-access";
import { canOpenPage, ownDocumentsOnly } from "@/lib/nav/page-access";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { branchAbout, resolveBranchView } from "@/lib/reports/branch-view";
import { getCurrentUserRoleOptional } from "@/lib/session";
import { zoneOrDefault } from "@/lib/zoned-time";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { hiddenSalaryEntryIds, maskSalaryBankLines } from "@/lib/finance/salary-privacy";

export const dynamic = "force-dynamic";

/** The most rows one file holds. The file says so when it stops here. */
const MAX_ROWS = 10_000;

type SessionUser = NonNullable<Awaited<ReturnType<typeof getCurrentUserRoleOptional>>["user"]>;
type Cells = Record<string, CsvCell>;

type Context = {
  orgId: string;
  user: SessionUser;
  params: URLSearchParams;
  zone: string;
  /** The business's home currency. */
  currency: string;
  /**
   * The branch condition (ADR-012): `{ branchId }` or `{}`. Lists of records
   * that belong to a branch spread it beside orgId; shared lists (clients,
   * suppliers, stock, journal, bank) ignore it.
   */
  branch: { branchId?: string };
};

type Built = {
  /** The list's name: the file name and the first line of the file. */
  name: string;
  /** The filters in words, for the top of the file. */
  filter: string;
  columns: CsvColumn<Cells>[];
  rows: Cells[];
  /** Extra lines for the top of the file (for example the currency of a column). */
  about?: Array<[string, CsvCell]>;
  totals?: Cells;
};

type ListExport = {
  /** The module the list's page sits behind, if any. */
  module?: OrgModule;
  /** Who may download it: the same rule as the list's page. */
  allowed: (user: SessionUser) => boolean;
  /**
   * How the list follows the branch (ADR-012): "records" spreads ctx.branch
   * (limit or picked branch); "jobs" hands the same branch to lib/jobs/list-where,
   * which applies it with the role limit. Unset: a shared list, whole business.
   */
  byBranch?: "records" | "jobs";
  build: (ctx: Context) => Promise<Built>;
};

const text = (params: URLSearchParams, key: string) => (params.get(key) ?? "").trim();
/** Whether a value from the address is one of a stored set of codes. Anything else is ignored, not sent to the database. */
const isOneOf = <T extends string>(codes: Record<string, T>, value: string): value is T => (Object.values(codes) as string[]).includes(value);
const words = (parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join("; ") || "Everything";
const PERIOD_WORDS: Record<string, string> = { this_month: "This month", last_month: "Last month", last_30: "Last 30 days" };
const periodWords = (period: string) => PERIOD_WORDS[period] ?? "";
const CLIENT = { select: { fullName: true, organization: true, phone: true } } as const;
const seesRepairPayables = (user: SessionUser) => can.approveInvoices(user) || can.reviewExternalBills(user);
const seesDocumentsPage = (href: string) => (user: SessionUser) => canAccessDocumentsHub(user.role) && canOpenPage(href, user);

/** Who a sale or invoice document was for. A walk-in sale carries the name typed at the till. */
function documentClient(doc: {
  sale?: { name?: string | null; client: { fullName: string; organization: string | null } | null } | null;
  invoice?: {
    client: { fullName: string; organization: string | null } | null;
    job?: { client: { fullName: string; organization: string | null } | null } | null;
  } | null;
}): string {
  const client = doc.invoice?.client ?? doc.invoice?.job?.client ?? doc.sale?.client ?? null;
  return client ? clientDisplayName(client, "") : (doc.sale?.name ?? "");
}

const EXPORTS: Record<string, ListExport> = {
  // ── Clients ────────────────────────────────────────────────────────────────
  clients: {
    allowed: (user) => can.viewClientInfo(user),
    async build({ orgId, user, params, zone, currency }) {
      const q = text(params, "q");
      const segment = text(params, "segment") || "all";
      const hasJobs = (await getOrgModules(orgId)).has("JOBS");
      const where: Prisma.ClientWhereInput = {
        orgId,
        ...(q
          ? {
              OR: [
                { fullName: icontains(q) },
                { phone: icontains(q) },
                { email: icontains(q) },
                { organization: icontains(q) },
                { address: icontains(q) },
              ],
            }
          : {}),
        ...(segment === "active" || segment === "high" ? { jobs: { some: {} } } : segment === "new" ? { jobs: { none: {} } } : {}),
      };
      // What a client owes is money: only for those who see the money.
      const showOwed = can.viewFinancials(user) && can.viewTotals(user);
      const [found, owed] = await Promise.all([
        prisma.client.findMany({
          where,
          select: {
            id: true, fullName: true, organization: true, phone: true, email: true, address: true,
            accountNumber: true, createdAt: true, _count: { select: { jobs: true } },
          },
          orderBy: { fullName: "asc" },
          take: MAX_ROWS + 1,
        }),
        showOwed ? loadOwedByClient({ orgId, baseCurrency: currency }) : Promise.resolve(new Map<string, number>()),
      ]);
      // "3 or more jobs" cannot be asked of the database; narrowed here, as on the page.
      const clients = segment === "high" ? found.filter((c) => c._count.jobs >= 3) : found;
      return {
        name: "Clients",
        filter: words([
          q && `Search: ${q}`,
          segment === "active" && "With jobs", segment === "new" && "No job yet", segment === "high" && "3 or more jobs",
        ]),
        about: showOwed ? [["Amount owed is in", currency]] : [],
        columns: [
          { key: "name", label: "Name" },
          { key: "organisation", label: "Organisation" },
          { key: "phone", label: "Phone" },
          { key: "email", label: "Email" },
          { key: "address", label: "Address" },
          { key: "accountNumber", label: "Account number" },
          { key: "created", label: "Created" },
          ...(hasJobs ? [{ key: "jobs", label: "Jobs" }] : []),
          ...(showOwed ? [{ key: "owed", label: "Amount owed" }] : []),
        ],
        rows: clients.map((c) => ({
          name: c.fullName,
          organisation: c.organization,
          phone: c.phone,
          email: c.email,
          address: c.address,
          accountNumber: c.accountNumber,
          created: csvDate(c.createdAt, zone),
          jobs: c._count.jobs,
          owed: csvMoney(owed.get(c.id) ?? 0),
        })),
      };
    },
  },

  // ── Jobs ───────────────────────────────────────────────────────────────────
  jobs: {
    module: OrgModule.JOBS,
    // External technicians never receive client details or prices
    // (AGENTS.md). Their job list shows neither, and they get no file.
    allowed: (user) => user.role !== "TECHNICIAN_EXTERNAL",
    byBranch: "jobs",
    async build({ orgId, user, params, zone, currency, branch }) {
      const filters: JobListFilters = {};
      for (const key of JOB_LIST_FILTER_KEYS) {
        const value = params.get(key);
        if (value) filters[key] = value;
      }
      // The branch as checked by the route, not the raw parameter.
      filters.branch = branch.branchId;
      // The same set the Jobs page shows this person: lib/jobs/list-where
      // scopes it to orgId and to their own jobs where their role requires.
      const { where } = await jobListWhere(prisma, {
        orgId,
        zone,
        user: { id: user.id, role: user.role, permissions: user.permissions },
        filters,
        stages: filters.stage ? (await loadOrgTrade(orgId)).stages : null,
      });
      const jobs = await prisma.job.findMany({
        where: { AND: [{ orgId }, where] },
        select: {
          jobNumber: true, receivedAt: true, status: true, completedAt: true,
          brand: true, model: true, clientBill: true, clientPaid: true,
          client: CLIENT,
          device: { select: { brand: true, model: true } },
          assignedTo: { select: { name: true } },
          oneTimeExternalAssignment: { select: { technicianName: true } },
          branch: { select: { name: true } },
        },
        orderBy: { receivedAt: "desc" },
        take: MAX_ROWS + 1,
      });
      return {
        name: "Jobs",
        filter: words([
          filters.q && `Search: ${filters.q}`,
          filters.status && `Status: ${filters.status.split(",").map(csvWords).join(", ")}`,
          filters.mine === "1" && "My jobs",
          filters.overdue === "1" && "Overdue",
          filters.need && `Needs action: ${filters.need}`,
          filters.pricing && `Price: ${filters.pricing === "needs" ? "not set" : "set"}`,
          filters.payout && `Technician payout: ${filters.payout}`,
          filters.deviceType && `Device type: ${csvWords(filters.deviceType)}`,
          filters.repairPath && `Repair: ${csvWords(filters.repairPath)}`,
          filters.assignedToId === "unassigned" && "Not assigned",
          filters.assignedToId && filters.assignedToId !== "unassigned" && "One technician",
          (filters.from || filters.to)
            && `${filters.dateField === "completedAt" ? "Completed" : "Received"} ${filters.from ?? "the start"} to ${filters.to ?? "today"}`,
        ]),
        about: can.viewTotals(user) ? [["Client bill is in", currency]] : [],
        columns: [
          { key: "jobNumber", label: "Job number" },
          { key: "received", label: "Received" },
          { key: "status", label: "Status" },
          { key: "device", label: "Device" },
          { key: "client", label: "Client" },
          { key: "phone", label: "Client phone" },
          { key: "assignedTo", label: "Assigned to" },
          { key: "branch", label: "Branch" },
          ...(can.viewTotals(user) ? [{ key: "bill", label: "Client bill" }] : []),
          { key: "paid", label: "Paid" },
          { key: "completed", label: "Completed" },
        ],
        rows: jobs.map((job) => ({
          jobNumber: job.jobNumber,
          received: csvDate(job.receivedAt, zone),
          status: csvWords(job.status),
          device: shownDeviceName(job.device?.brand ?? job.brand, job.device?.model ?? job.model),
          client: job.client ? clientDisplayName(job.client, "") : "",
          phone: job.client?.phone ?? "",
          assignedTo: job.assignedTo?.name ?? job.oneTimeExternalAssignment?.technicianName ?? "",
          branch: job.branch?.name ?? "",
          bill: csvMoney(getClientBill(job)),
          paid: job.clientPaid ? "Yes" : "No",
          completed: csvDate(job.completedAt, zone),
        })),
      };
    },
  },

  // ── Payments: money received (Documents, Receipts) ─────────────────────────
  payments: {
    allowed: seesDocumentsPage("/documents/receipts"),
    byBranch: "records",
    async build({ orgId, user, params, zone, branch }) {
      const q = text(params, "q");
      const period = text(params, "period") || "all";
      const range = dateFilterForDocumentPeriod(period, new Date(), zone);
      // Sales staff get the receipts they recorded, as on the page.
      const mine = ownDocumentsOnly(user) ? { createdById: user.id } : {};
      const payments = await prisma.payment.findMany({
        where: {
          orgId,
          ...branch,
          ...mine,
          ...(range ? { receivedAt: range } : {}),
          ...(q
            ? {
                OR: [
                  { reference: icontains(q) },
                  { note: icontains(q) },
                  { invoice: { invoiceNumber: icontains(q) } },
                  { sale: { saleNumber: icontains(q) } },
                ],
              }
            : {}),
        },
        orderBy: { receivedAt: "desc" },
        take: MAX_ROWS + 1,
        select: {
          amount: true, currency: true, method: true, kind: true, reference: true, receivedAt: true,
          receipts: { select: { receiptNumber: true }, orderBy: { issuedAt: "desc" }, take: 1 },
          sale: { select: { saleNumber: true, name: true, client: CLIENT } },
          invoice: { select: { invoiceNumber: true, client: CLIENT, job: { select: { client: CLIENT } } } },
          createdBy: { select: { name: true } },
          branch: { select: { name: true } },
        },
      });
      return {
        name: "Payments received",
        filter: words([q && `Search: ${q}`, periodWords(period), ownDocumentsOnly(user) && "Recorded by you"]),
        about: [["Note", "A row of the kind Refund is money paid back, not money received."]],
        columns: [
          { key: "date", label: "Date" },
          { key: "receiptNumber", label: "Receipt number" },
          { key: "client", label: "Client" },
          { key: "paidFor", label: "Paid for" },
          { key: "kind", label: "Kind" },
          { key: "method", label: "Method" },
          { key: "reference", label: "Reference" },
          { key: "amount", label: "Amount" },
          { key: "currency", label: "Currency" },
          { key: "receivedBy", label: "Received by" },
          { key: "branch", label: "Branch" },
        ],
        rows: payments.map((p) => ({
          date: csvDate(p.receivedAt, zone),
          receiptNumber: p.receipts[0]?.receiptNumber ?? "",
          client: documentClient(p),
          paidFor: p.invoice?.invoiceNumber ?? p.sale?.saleNumber ?? "",
          kind: csvWords(p.kind),
          method: csvWords(p.method),
          reference: p.reference,
          amount: csvMoney(p.amount),
          currency: p.currency,
          receivedBy: p.createdBy?.name ?? "",
          branch: p.branch?.name ?? "",
        })),
      };
    },
  },

  // ── Quotations ─────────────────────────────────────────────────────────────
  quotations: {
    allowed: seesDocumentsPage("/documents/quotations"),
    byBranch: "records",
    async build({ orgId, user, params, zone, branch }) {
      const q = text(params, "q");
      const statusRaw = text(params, "status").toUpperCase();
      const status = isOneOf(QuotationStatus, statusRaw) ? statusRaw : "ALL";
      // Sales staff and technicians get the quotations they raised, as on the page.
      const mine = ownDocumentsOnly(user) ? { createdById: user.id } : {};
      const where: Prisma.QuotationWhereInput = { orgId, ...branch, ...mine };
      if (status !== "ALL") where.status = status;
      if (q) {
        where.OR = [
          { quoteNumber: icontains(q) },
          { job: { jobNumber: icontains(q) } },
          { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } },
        ];
      }
      const quotations = await prisma.quotation.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: MAX_ROWS + 1,
        select: {
          quoteNumber: true, issueDate: true, createdAt: true, status: true, totalAmount: true,
          currency: true, validUntil: true, customerName: true,
          client: CLIENT,
          lead: { select: { fullName: true, organization: true } },
          job: { select: { jobNumber: true } },
          createdBy: { select: { name: true } },
        },
      });
      return {
        name: "Quotations",
        filter: words([q && `Search: ${q}`, status !== "ALL" && `Status: ${csvWords(status)}`, ownDocumentsOnly(user) && "Raised by you"]),
        columns: [
          { key: "number", label: "Quotation number" },
          { key: "date", label: "Date" },
          { key: "customer", label: "Client or lead" },
          { key: "job", label: "Job number" },
          { key: "status", label: "Status" },
          { key: "total", label: "Total" },
          { key: "currency", label: "Currency" },
          { key: "validUntil", label: "Valid until" },
          { key: "createdBy", label: "Created by" },
        ],
        rows: quotations.map((row) => ({
          number: row.quoteNumber,
          date: csvDate(row.issueDate ?? row.createdAt, zone),
          customer:
            row.customerName
            || (row.client ? clientDisplayName(row.client, "") : "")
            || (row.lead ? clientDisplayName(row.lead, "") : ""),
          job: row.job?.jobNumber ?? "",
          status: csvWords(row.status),
          total: csvMoney(row.totalAmount),
          currency: row.currency,
          validUntil: csvDate(row.validUntil, zone),
          createdBy: row.createdBy?.name ?? "",
        })),
      };
    },
  },

  // ── Credit notes ───────────────────────────────────────────────────────────
  "credit-notes": {
    module: OrgModule.INVOICING,
    allowed: (user) =>
      canAccessDocumentsHub(user.role) && (can.viewFinancials(user) || ["ADMIN", "OPS", "MANAGER"].includes(user.role)),
    byBranch: "records",
    async build({ orgId, params, zone, branch }) {
      const q = text(params, "q");
      const filter = text(params, "filter") || "all";
      const period = text(params, "period") || "all";
      const range = period === "this_month" || period === "last_month" ? dateFilterForDocumentPeriod(period, new Date(), zone) : undefined;
      const byClient = { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] };
      const notes = await prisma.creditNote.findMany({
        where: {
          orgId,
          ...branch,
          ...(filter === "pending" ? { itemsReceivedBackAt: null } : {}),
          ...(filter === "received" ? { itemsReceivedBackAt: { not: null } } : {}),
          ...(range ? { issuedAt: range } : {}),
          ...(q
            ? {
                OR: [
                  { creditNoteNumber: icontains(q) },
                  { reason: icontains(q) },
                  { sale: { saleNumber: icontains(q) } },
                  { sale: { name: icontains(q) } },
                  { sale: { client: byClient } },
                  { invoice: { invoiceNumber: icontains(q) } },
                  { invoice: { client: byClient } },
                  { invoice: { job: { client: byClient } } },
                ],
              }
            : {}),
        },
        orderBy: { issuedAt: "desc" },
        take: MAX_ROWS + 1,
        select: {
          creditNoteNumber: true, issuedAt: true, totalAmount: true, currency: true, reason: true,
          itemsReceivedBackAt: true,
          sale: { select: { saleNumber: true, name: true, client: CLIENT } },
          invoice: { select: { invoiceNumber: true, client: CLIENT, job: { select: { client: CLIENT } } } },
        },
      });
      return {
        name: "Credit notes",
        filter: words([
          q && `Search: ${q}`, periodWords(period),
          filter === "pending" && "Items not yet returned", filter === "received" && "Items returned",
        ]),
        columns: [
          { key: "number", label: "Credit note number" },
          { key: "date", label: "Date" },
          { key: "client", label: "Client" },
          { key: "source", label: "Invoice or sale" },
          { key: "amount", label: "Amount" },
          { key: "currency", label: "Currency" },
          { key: "reason", label: "Reason" },
          { key: "itemsReturned", label: "Items returned on" },
        ],
        rows: notes.map((note) => ({
          number: note.creditNoteNumber,
          date: csvDate(note.issuedAt, zone),
          client: documentClient(note),
          source: note.invoice?.invoiceNumber ?? note.sale?.saleNumber ?? "",
          amount: csvMoney(note.totalAmount),
          currency: note.currency,
          reason: note.reason,
          itemsReturned: csvDate(note.itemsReceivedBackAt, zone),
        })),
      };
    },
  },

  // ── Refunds ────────────────────────────────────────────────────────────────
  refunds: {
    module: OrgModule.INVOICING,
    allowed: (user) =>
      canAccessDocumentsHub(user.role) && (can.viewFinancials(user) || ["ADMIN", "OPS", "MANAGER", "FINANCE"].includes(user.role)),
    byBranch: "records",
    async build({ orgId, params, zone, branch }) {
      const q = text(params, "q");
      const methodRaw = text(params, "method");
      const method = isOneOf(PaymentMethod, methodRaw) ? methodRaw : "all";
      // "type" names the list in this route, so the page's type filter travels as refundType.
      const type = text(params, "refundType") || "all";
      const period = text(params, "period") || "all";
      const range = period === "this_month" || period === "last_month" ? dateFilterForDocumentPeriod(period, new Date(), zone) : undefined;
      const where: Prisma.RefundWhereInput = { orgId, ...branch };
      if (method !== "all") where.method = method;
      if (type === "invoice") where.invoiceId = { not: null };
      if (type === "sale") where.saleId = { not: null };
      if (range) where.refundedAt = range;
      if (q) {
        const byClient = { is: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } };
        where.OR = [
          { reference: icontains(q) },
          { note: icontains(q) },
          { invoice: { is: { invoiceNumber: icontains(q) } } },
          { invoice: { is: { job: { is: { client: byClient } } } } },
          { sale: { is: { saleNumber: icontains(q) } } },
          { sale: { is: { client: byClient } } },
          { creditNote: { is: { creditNoteNumber: icontains(q) } } },
        ];
      }
      const refunds = await prisma.refund.findMany({
        where,
        orderBy: { refundedAt: "desc" },
        take: MAX_ROWS + 1,
        select: {
          refundNumber: true, refundedAt: true, amount: true, currency: true, method: true, reference: true, note: true,
          sale: { select: { saleNumber: true, name: true, client: CLIENT } },
          invoice: { select: { invoiceNumber: true, client: CLIENT, job: { select: { client: CLIENT } } } },
          creditNote: {
            select: {
              creditNoteNumber: true,
              sale: { select: { saleNumber: true, name: true, client: CLIENT } },
              invoice: { select: { invoiceNumber: true, client: CLIENT, job: { select: { client: CLIENT } } } },
            },
          },
          createdBy: { select: { name: true } },
        },
      });
      return {
        name: "Refunds",
        filter: words([
          q && `Search: ${q}`, periodWords(period),
          method !== "all" && `Method: ${csvWords(method)}`,
          type === "invoice" && "Invoice refunds", type === "sale" && "Sale refunds",
        ]),
        columns: [
          { key: "number", label: "Refund number" },
          { key: "date", label: "Date" },
          { key: "client", label: "Client" },
          { key: "source", label: "Invoice or sale" },
          { key: "creditNote", label: "Credit note" },
          { key: "amount", label: "Amount" },
          { key: "currency", label: "Currency" },
          { key: "method", label: "Method" },
          { key: "reference", label: "Reference" },
          { key: "reason", label: "Reason" },
          { key: "recordedBy", label: "Recorded by" },
        ],
        rows: refunds.map((refund) => ({
          number: refund.refundNumber,
          date: csvDate(refund.refundedAt, zone),
          client: documentClient(refund) || (refund.creditNote ? documentClient(refund.creditNote) : ""),
          source:
            refund.invoice?.invoiceNumber ?? refund.sale?.saleNumber
            ?? refund.creditNote?.invoice?.invoiceNumber ?? refund.creditNote?.sale?.saleNumber ?? "",
          creditNote: refund.creditNote?.creditNoteNumber ?? "",
          amount: csvMoney(refund.amount),
          currency: refund.currency,
          method: csvWords(refund.method),
          reference: refund.reference,
          reason: refund.note,
          recordedBy: refund.createdBy?.name ?? "",
        })),
      };
    },
  },

  // ── Delivery notes ─────────────────────────────────────────────────────────
  "delivery-notes": {
    allowed: seesDocumentsPage("/documents/delivery-notes"),
    byBranch: "records",
    async build({ orgId, params, zone, branch }) {
      const q = text(params, "q");
      const period = text(params, "period") || "all";
      const methodRaw = text(params, "method");
      const method = isOneOf(DeliveryMethod, methodRaw) ? methodRaw : "all";
      const range = dateFilterForDocumentPeriod(period, new Date(), zone);
      const where: Prisma.DeliveryNoteWhereInput = { orgId, ...branch };
      if (method !== "all") where.deliveryMethod = method;
      if (range) where.deliveredAt = range;
      if (q) {
        const byClient = { is: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } };
        where.OR = [
          { deliveryNoteNumber: icontains(q) },
          { invoice: { is: { invoiceNumber: icontains(q) } } },
          { invoice: { is: { client: byClient } } },
          { sale: { is: { saleNumber: icontains(q) } } },
          { sale: { is: { client: byClient } } },
        ];
      }
      const notes = await prisma.deliveryNote.findMany({
        where,
        orderBy: { deliveredAt: "desc" },
        take: MAX_ROWS + 1,
        select: {
          deliveryNoteNumber: true, deliveredAt: true, deliveryMethod: true, deliveredByName: true, receivedByName: true,
          sale: { select: { saleNumber: true, name: true, client: CLIENT } },
          invoice: { select: { invoiceNumber: true, client: CLIENT, job: { select: { client: CLIENT } } } },
        },
      });
      return {
        name: "Delivery notes",
        filter: words([q && `Search: ${q}`, periodWords(period), method !== "all" && `Method: ${csvWords(method)}`]),
        columns: [
          { key: "number", label: "Delivery note number" },
          { key: "date", label: "Date" },
          { key: "client", label: "Client" },
          { key: "source", label: "Invoice or sale" },
          { key: "method", label: "How it went" },
          { key: "deliveredBy", label: "Handed over by" },
          { key: "receivedBy", label: "Received by" },
        ],
        rows: notes.map((note) => ({
          number: note.deliveryNoteNumber,
          date: csvDate(note.deliveredAt, zone),
          client: documentClient(note),
          source: note.invoice?.invoiceNumber ?? note.sale?.saleNumber ?? "",
          method: csvWords(note.deliveryMethod),
          deliveredBy: note.deliveredByName,
          receivedBy: note.receivedByName,
        })),
      };
    },
  },

  // ── Stock movements ────────────────────────────────────────────────────────
  "stock-movements": {
    module: OrgModule.INVENTORY,
    // Unit cost is buying information: the same people as the procurement lists.
    allowed: (user) => can.manageBuying(user),
    async build({ orgId, params, zone, currency }) {
      const period = periodFromParam(params.get("month"), zone);
      const [movements, locations] = await Promise.all([
        prisma.partStockTransaction.findMany({
          where: { orgId, createdAt: { gte: period.start, lte: period.end } },
          orderBy: { createdAt: "desc" },
          take: MAX_ROWS + 1,
          select: {
            createdAt: true, type: true, quantity: true, unitCost: true, reason: true, locationId: true, sourceType: true,
            part: { select: { name: true, sku: true } },
            job: { select: { jobNumber: true } },
            sale: { select: { saleNumber: true } },
            createdBy: { select: { name: true } },
          },
        }),
        prisma.stockLocation.findMany({ where: { orgId }, select: { id: true, name: true } }),
      ]);
      const locationName = new Map(locations.map((l) => [l.id, l.name]));
      const KIND: Record<string, string> = { IN: "In", OUT: "Out", ADJUST: "Adjustment" };
      const SOURCE: Record<string, string> = { GRN: "Goods received", ADJUSTMENT: "Adjustment", TRANSFER: "Transfer", STOCK_COUNT: "Stock count" };
      return {
        name: "Stock movements",
        filter: period.label,
        about: [["Unit cost is in", currency]],
        columns: [
          { key: "date", label: "Date" },
          { key: "item", label: "Item" },
          { key: "sku", label: "SKU" },
          { key: "kind", label: "Movement" },
          { key: "quantity", label: "Quantity" },
          { key: "unitCost", label: "Unit cost" },
          { key: "location", label: "Location" },
          { key: "reference", label: "Reference" },
          { key: "reason", label: "Reason" },
          { key: "by", label: "By" },
        ],
        rows: movements.map((m) => ({
          date: csvDate(m.createdAt, zone),
          item: m.part.name,
          sku: m.part.sku,
          kind: KIND[m.type] ?? csvWords(m.type),
          quantity: m.quantity,
          unitCost: csvMoney(m.unitCost),
          location: m.locationId ? locationName.get(m.locationId) ?? "" : "",
          reference: m.job?.jobNumber ?? m.sale?.saleNumber ?? (m.sourceType ? SOURCE[m.sourceType] ?? csvWords(m.sourceType) : ""),
          reason: m.reason,
          by: m.createdBy?.name ?? "",
        })),
      };
    },
  },

  // ── Suppliers ──────────────────────────────────────────────────────────────
  suppliers: {
    module: OrgModule.INVENTORY,
    allowed: (user) => can.manageBuying(user),
    async build({ orgId, params, currency }) {
      const q = text(params, "q");
      const status = text(params, "status").toLowerCase() || "all";
      const [suppliers, unpaidBills] = await Promise.all([
        prisma.supplier.findMany({
          where: {
            orgId,
            ...realSuppliers,
            ...(status === "active" ? { isActive: true } : status === "inactive" ? { isActive: false } : {}),
            ...(q ? { OR: [{ name: icontains(q) }, { contactName: icontains(q) }, { phone: icontains(q) }] } : {}),
          },
          orderBy: { name: "asc" },
          take: MAX_ROWS + 1,
          select: { id: true, name: true, contactName: true, phone: true, email: true, address: true, isActive: true },
        }),
        // Posted bills not yet paid in full, as Payables counts them.
        prisma.supplierBill.findMany({
          where: { orgId, status: { in: ["POSTED", "PART_PAID"] } },
          select: { supplierId: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true },
        }),
      ]);
      const owed = new Map<string, number>();
      for (const bill of unpaidBills) {
        const balance = rowToBase({ ...bill, amount: Math.max(0, bill.totalAmount - bill.paidAmount) }, currency);
        owed.set(bill.supplierId, (owed.get(bill.supplierId) ?? 0) + balance);
      }
      return {
        name: "Suppliers",
        filter: words([q && `Search: ${q}`, status === "active" && "Active", status === "inactive" && "Not active"]),
        about: [["Amount owed is in", currency]],
        columns: [
          { key: "name", label: "Name" },
          { key: "contact", label: "Contact" },
          { key: "phone", label: "Phone" },
          { key: "email", label: "Email" },
          { key: "address", label: "Address" },
          { key: "active", label: "Active" },
          { key: "owed", label: "Amount owed" },
        ],
        rows: suppliers.map((s) => ({
          name: s.name,
          contact: s.contactName,
          phone: s.phone,
          email: s.email,
          address: s.address,
          active: s.isActive ? "Yes" : "No",
          owed: csvMoney(owed.get(s.id) ?? 0),
        })),
      };
    },
  },

  // ── Technician payouts paid ────────────────────────────────────────────────
  "technician-payouts": {
    module: OrgModule.JOBS,
    // The same people as Payouts and payments (lib/nav/page-guards).
    allowed: seesRepairPayables,
    // A payout has no branch of its own; it follows its job's (finding 86).
    byBranch: "records",
    async build({ orgId, params, zone, currency, branch }) {
      const period = periodFromParam(params.get("month"), zone);
      const payouts = await prisma.technicianPayout.findMany({
        where: { orgId, paidAt: { gte: period.start, lte: period.end }, ...(Object.keys(branch).length ? { job: branch } : {}) },
        orderBy: { paidAt: "desc" },
        take: MAX_ROWS + 1,
        select: {
          paidAt: true, amount: true, method: true, reference: true,
          job: {
            select: {
              jobNumber: true,
              assignedTo: { select: { name: true } },
              oneTimeExternalAssignment: { select: { technicianName: true } },
            },
          },
          recordedBy: { select: { name: true } },
        },
      });
      return {
        name: "Technician payouts paid",
        filter: period.label,
        about: [["Currency", currency]],
        columns: [
          { key: "date", label: "Date" },
          { key: "technician", label: "Technician" },
          { key: "jobNumber", label: "Job number" },
          { key: "amount", label: "Amount" },
          { key: "method", label: "Method" },
          { key: "reference", label: "Reference" },
          { key: "recordedBy", label: "Recorded by" },
        ],
        rows: payouts.map((p) => ({
          date: csvDate(p.paidAt, zone),
          technician: p.job.assignedTo?.name ?? p.job.oneTimeExternalAssignment?.technicianName ?? "",
          jobNumber: p.job.jobNumber,
          amount: csvMoney(p.amount),
          method: csvWords(p.method),
          reference: p.reference,
          recordedBy: p.recordedBy?.name ?? "",
        })),
        totals: { amount: csvMoney(payouts.slice(0, MAX_ROWS).reduce((sum, p) => sum + p.amount, 0)) },
      };
    },
  },

  // ── Journal entries: one row per line ──────────────────────────────────────
  journal: {
    allowed: (user) => canAccessFinanceHub(user) && can.viewFinancials(user) && canAccessAccountantFinance(user),
    async build({ orgId, user, params, zone, currency }) {
      const hiddenIds = await hiddenSalaryEntryIds(user, orgId);
      const now = new Date();
      const year = Number.parseInt(text(params, "year"), 10) || now.getFullYear();
      const monthRaw = Number.parseInt(text(params, "month"), 10);
      const month = monthRaw >= 1 && monthRaw <= 12 ? monthRaw : 0; // 0 = the whole year
      const status = text(params, "status") || "all";
      const q = text(params, "q");
      // The same dates as the Journal page.
      const date =
        month > 0
          ? { gte: new Date(year, month - 1, 1), lte: new Date(year, month, 0, 23, 59, 59) }
          : { gte: new Date(year, 0, 1), lte: new Date(year, 11, 31, 23, 59, 59) };
      const entries = await prisma.journalEntry.findMany({
        where: {
          orgId,
          ...(hiddenIds.length ? { id: { notIn: hiddenIds } } : {}),
          ...(["DRAFT", "POSTED", "VOID"].includes(status) ? { status: status as "DRAFT" | "POSTED" | "VOID" } : {}),
          date,
          ...(q ? { OR: [{ description: icontains(q) }, { reference: icontains(q) }, { entryNumber: icontains(q) }] } : {}),
        },
        orderBy: [{ date: "desc" }, { entryNumber: "desc" }],
        take: MAX_ROWS + 1,
        select: {
          date: true, entryNumber: true, description: true, reference: true, status: true,
          lines: {
            select: { debit: true, credit: true, description: true, account: { select: { code: true, name: true } } },
            orderBy: { debit: "desc" },
          },
        },
      });
      const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      return {
        name: "Journal entries",
        filter: words([
          month > 0 ? `${MONTHS[month - 1]} ${year}` : String(year),
          status !== "all" && `Status: ${csvWords(status)}`,
          q && `Search: ${q}`,
        ]),
        about: [["Currency", currency], ["Layout", "One row for each line of an entry"]],
        columns: [
          { key: "date", label: "Date" },
          { key: "entryNumber", label: "Entry number" },
          { key: "description", label: "Description" },
          { key: "reference", label: "Reference" },
          { key: "account", label: "Account" },
          { key: "lineNote", label: "Line note" },
          { key: "debit", label: "Debit" },
          { key: "credit", label: "Credit" },
          { key: "status", label: "Status" },
        ],
        rows: entries.flatMap((entry) =>
          entry.lines.map((line) => ({
            date: csvDate(entry.date, zone),
            entryNumber: entry.entryNumber,
            description: entry.description,
            reference: entry.reference,
            account: `${line.account.code} ${line.account.name}`,
            lineNote: line.description,
            debit: line.debit ? csvMoney(line.debit) : "",
            credit: line.credit ? csvMoney(line.credit) : "",
            status: csvWords(entry.status),
          })),
        ),
      };
    },
  },

  // ── Bank transactions ──────────────────────────────────────────────────────
  "bank-transactions": {
    allowed: (user) => canAccessFinanceHub(user) && can.viewFinancials(user),
    async build({ orgId, user, params, zone }) {
      const accountId = text(params, "account");
      const q = text(params, "q");
      const txperiod = text(params, "txperiod");
      const range =
        txperiod === "month" ? dateFilterForDocumentPeriod("this_month", new Date(), zone)
        : txperiod === "last" ? dateFilterForDocumentPeriod("last_month", new Date(), zone)
        : undefined;
      const found = await prisma.bankTransaction.findMany({
        where: {
          orgId,
          ...(accountId ? { bankAccountId: accountId } : {}),
          ...(range ? { date: range } : {}),
          ...(q ? { OR: [{ description: icontains(q) }, { reference: icontains(q) }] } : {}),
        },
        orderBy: { date: "desc" },
        take: MAX_ROWS + 1,
        select: {
          date: true, description: true, reference: true, amount: true, currency: true, type: true, reconciledAt: true,
          bankAccount: { select: { name: true, bankName: true } },
        },
      });
      // Masked, and a search that only matched the hidden words finds nothing.
      const transactions = (await maskSalaryBankLines(user, orgId, found)).filter(
        (t) => !q || `${t.description} ${t.reference ?? ""}`.toLowerCase().includes(q.toLowerCase()),
      );
      return {
        name: "Bank transactions",
        filter: words([
          accountId ? (transactions[0] ? `Account: ${transactions[0].bankAccount.name}` : "One account") : "All accounts",
          txperiod === "month" && "This month", txperiod === "last" && "Last month",
          q && `Search: ${q}`,
        ]),
        columns: [
          { key: "date", label: "Date" },
          { key: "account", label: "Account" },
          { key: "description", label: "Description" },
          { key: "reference", label: "Reference" },
          { key: "moneyIn", label: "Money in" },
          { key: "moneyOut", label: "Money out" },
          { key: "currency", label: "Currency" },
          { key: "checked", label: "Checked off on" },
        ],
        rows: transactions.map((t) => ({
          date: csvDate(t.date, zone),
          account: t.bankAccount.name,
          description: t.description,
          reference: t.reference,
          moneyIn: t.type === "CREDIT" ? csvMoney(t.amount) : "",
          moneyOut: t.type === "DEBIT" ? csvMoney(t.amount) : "",
          currency: t.currency,
          checked: csvDate(t.reconciledAt, zone),
        })),
      };
    },
  },
};

/** Lists whose rows carry amounts, so the file could be added up. */
const MONEY_LISTS = new Set(["payments", "quotations", "credit-notes", "refunds", "stock-movements", "suppliers", "technician-payouts", "journal", "bank-transactions"]);

export async function GET(request: NextRequest) {
  // The same read of the signed-in user as every other route: active, own
  // password chosen, right deployment, and permissions including groups.
  const { user } = await getCurrentUserRoleOptional();
  if (!user?.orgId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const orgId = user.orgId;

  const type = request.nextUrl.searchParams.get("type") ?? "";
  const list = Object.prototype.hasOwnProperty.call(EXPORTS, type) ? EXPORTS[type] : null;
  if (!list) {
    return NextResponse.json({ error: "Invalid export type" }, { status: 400 });
  }
  if (list.module) {
    const moduleDenied = await apiModuleDenied(orgId, list.module);
    if (moduleDenied) return moduleDenied;
  }
  if (!can.exportData(user) || (MONEY_LISTS.has(type) && !can.exportMoney(user)) || !list.allowed(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { name: true, baseCurrency: true, timezone: true },
  });
  if (!org) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const zone = zoneOrDefault(org.timezone);
  // ADR-012: the person's branch if they are limited to one, else the branch
  // picked with ?branch=<id> (checked against this business's branches).
  const branchView = await resolveBranchView(orgId, user, request.nextUrl.searchParams.get("branch"));
  // The jobs list applies the branch itself (lib/jobs/list-where), from this.
  const branch = list.byBranch ? branchView.where : {};
  const branchLine = list.byBranch ? branchAbout(branchView) : [];

  const built = await list.build({ orgId, user, params: request.nextUrl.searchParams, zone, currency: org.baseCurrency, branch });

  // Each query asks for one row more than the cap, to know whether it stopped short.
  const capped = built.rows.length > MAX_ROWS;
  const rows = capped ? built.rows.slice(0, MAX_ROWS) : built.rows;
  const madeAt = new Date();
  const csv = toCsv(rows, built.columns, {
    about: [
      ["Business", org.name],
      ...branchLine,
      ["List", built.name],
      ["Showing", built.filter],
      ...(built.about ?? []),
      ...(capped
        ? [["Rows", `The first ${MAX_ROWS.toLocaleString("en")} only. Narrow the list to get the rest.`] as [string, CsvCell]]
        : []),
      ["Made on", `${csvDate(madeAt, zone)} (${zone})`],
    ],
    totals: capped ? undefined : built.totals,
  });
  return csvResponse(csv, `${built.name.toLowerCase()}-${csvDate(madeAt, zone)}.csv`);
}
