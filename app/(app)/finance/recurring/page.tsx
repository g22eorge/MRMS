import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { InvoiceStatus, InvoiceType } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchForNewRecord } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { assertOrgCanMutate } from "@/lib/org-write";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { nextDocumentNumber } from "@/lib/commercial/document-workflow";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { RowActionsMenu, MenuActionButton, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { StatCards } from "@/components/ui/StatCards";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";

import { clientDisplayName } from "@/lib/client-name";
import { findRecentDuplicate } from "@/lib/dedup";
import { CreateRecurringTemplateDialog, type RecurringFormState } from "./CreateRecurringTemplateDialog";
export const dynamic = "force-dynamic";

const FREQUENCIES = ["WEEKLY", "MONTHLY", "QUARTERLY", "ANNUAL"] as const;
type Frequency = (typeof FREQUENCIES)[number];

const FREQ_LABELS: Record<Frequency, string> = {
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  ANNUAL: "Yearly",
};

const INVOICE_TYPES = ["SERVICE", "MERCHANDISE", "CONTRACT", "OTHER"] as const;

const TYPE_LABELS: Record<string, string> = {
  SERVICE: "Service",
  MERCHANDISE: "Merchandise",
  CONTRACT: "Contract",
  OTHER: "Other",
};

const fmt = (d: Date | null) =>
  d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "—";

function nextDueDateFromFrequency(from: Date, freq: Frequency): Date {
  const d = new Date(from);
  switch (freq) {
    case "WEEKLY":    d.setDate(d.getDate() + 7); break;
    case "MONTHLY":   d.setMonth(d.getMonth() + 1); break;
    case "QUARTERLY": d.setMonth(d.getMonth() + 3); break;
    case "ANNUAL":    d.setFullYear(d.getFullYear() + 1); break;
  }
  return d;
}

export default async function RecurringInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; size?: string; error?: string; status?: string }>;
}) {
  const sp = await searchParams;
  const q = sp.q?.toLowerCase().trim() ?? "";
  const page = parsePage(sp.page);
  const pageSize = parsePageSize(sp.size);
  const { user, orgId, org } = await requireOrgSession();
  if (!can.viewFinancials(user)) redirect("/dashboard");
  const now = new Date();
  const statusFilter = ["active", "paused", "due"].includes(sp.status ?? "") ? (sp.status as string) : "all";

  // Everything the search matches; the tabs narrow it further.
  const searchWhere = {
    orgId,
    ...(q
      ? {
          OR: [
            { subject: { contains: q, mode: "insensitive" as const } },
            { client: { fullName: { contains: q, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };
  const where = {
    ...searchWhere,
    ...(statusFilter === "active" ? { isActive: true }
      : statusFilter === "paused" ? { isActive: false }
      : statusFilter === "due" ? { isActive: true, nextDueAt: { lte: now } }
      : {}),
  };

  const [total, clients] = await Promise.all([
    prisma.recurringInvoice.count({ where }).catch(() => 0),
    prisma.client.findMany({
      where: { orgId },
      select: { id: true, fullName: true, organization: true },
      orderBy: { fullName: "asc" },
    }).catch(() => [] as { id: string; fullName: string; organization: string | null }[]),
  ]);

  const pageView = paginationView(page, total, pageSize);

  const [pageRows] = await Promise.all([
    prisma.recurringInvoice.findMany({
      where,
      include: {
        client: { select: { id: true, fullName: true, organization: true } },
        items: true,
        createdBy: { select: { name: true } },
      },
      orderBy: [{ isActive: "desc" }, { nextDueAt: "asc" }],
      skip: pageView.skip,
      take: pageView.take,
    }),
  ]);

  const currency = org.baseCurrency ?? "UGX";

  const activeCount = await prisma.recurringInvoice.count({
    where: { orgId, isActive: true },
  }).catch(() => 0);
  const dueNow = await prisma.recurringInvoice.count({
    where: { orgId, isActive: true, nextDueAt: { lte: now } },
  }).catch(() => 0);
  // For the counts on the tabs: the same search as the list.
  const [allMatching, activeMatching, dueMatching] = statusFilter === "all" && !q
    ? [total, activeCount, dueNow]
    : await Promise.all([
        prisma.recurringInvoice.count({ where: searchWhere }).catch(() => 0),
        prisma.recurringInvoice.count({ where: { ...searchWhere, isActive: true } }).catch(() => 0),
        prisma.recurringInvoice.count({ where: { ...searchWhere, isActive: true, nextDueAt: { lte: now } } }).catch(() => 0),
      ]);

  async function createRecurringAction(_prev: RecurringFormState, formData: FormData): Promise<RecurringFormState> {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    if (!can.viewFinancials(user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const clientId = String(formData.get("clientId") ?? "").trim();
    const subject = String(formData.get("subject") ?? "").trim();
    const freqRaw = String(formData.get("frequency") ?? "MONTHLY").trim();
    const invoiceTypeRaw = String(formData.get("invoiceType") ?? "SERVICE").trim();
    const cur = String(formData.get("currency") ?? org.baseCurrency ?? "UGX").trim();
    const autoIssue = formData.get("autoIssue") === "on";
    const notes = String(formData.get("notes") ?? "").trim() || null;
    const startDateRaw = String(formData.get("startDate") ?? "").trim();

    if (!clientId || !subject) {
      return { error: "Pick a client and give the recurring invoice a subject." };
    }

    const frequency = (FREQUENCIES as readonly string[]).includes(freqRaw) ? (freqRaw as Frequency) : "MONTHLY";
    const invoiceType = (INVOICE_TYPES as readonly string[]).includes(invoiceTypeRaw)
      ? (invoiceTypeRaw as InvoiceType)
      : "SERVICE" as InvoiceType;
    const nextDueAt = startDateRaw ? new Date(startDateRaw) : new Date();

    const descriptions = formData.getAll("itemDescription").map((v) => String(v).trim()).filter(Boolean);
    const quantities = formData.getAll("itemQty").map((v) => Number(String(v)));
    const unitPrices = formData.getAll("itemPrice").map((v) => Number(String(v)));
    const discounts = formData.getAll("itemDiscount").map((v) => Number(String(v)) || 0);

    if (descriptions.length === 0) {
      return { error: "Add at least one line to the recurring invoice." };
    }

    const items = descriptions.map((desc, i) => {
      const qty = Number.isFinite(quantities[i]) && quantities[i] > 0 ? quantities[i] : 1;
      const price = Number.isFinite(unitPrices[i]) ? unitPrices[i] : 0;
      const discount = Number.isFinite(discounts[i]) ? discounts[i] : 0;
      return { description: desc, quantity: qty, unitPrice: price, discountAmount: discount, lineTotal: qty * price - discount };
    });

    const rec = await prisma.recurringInvoice.create({
      data: {
        orgId,
        clientId,
        subject,
        frequency,
        invoiceType,
        currency: cur,
        autoIssue,
        notes,
        nextDueAt,
        createdById: user.id,
        items: { create: items },
      },
    });

    await writeSystemAuditEvent({
      orgId,
      entityType: "RecurringInvoice",
      entityId: rec.id,
      action: "RECURRING_INVOICE_CREATED",
      summary: `${subject} — ${frequency} — client ${clientId}`,
      actorUserId: user.id,
    });

    revalidatePath("/finance/recurring");
    return null;
  }

  async function toggleRecurringAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    if (!can.viewFinancials(user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const recurringId = String(formData.get("recurringId") ?? "").trim();
    if (!recurringId) return;

    const rec = await prisma.recurringInvoice.findFirst({ where: { id: recurringId, orgId } });
    if (!rec) return;

    await prisma.recurringInvoice.update({ where: { id: recurringId }, data: { isActive: !rec.isActive } });
    revalidatePath("/finance/recurring");
  }

  async function issueNowAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    if (!can.viewFinancials(user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const recurringId = String(formData.get("recurringId") ?? "").trim();
    if (!recurringId) return;

    const rec = await prisma.recurringInvoice.findFirst({
      where: { id: recurringId, orgId },
      include: { items: true },
    });
    if (!rec) return;

    const totalAmount = rec.items.reduce((s, item) => s + item.lineTotal, 0);
    const frequency = (FREQUENCIES as readonly string[]).includes(rec.frequency)
      ? (rec.frequency as Frequency)
      : "MONTHLY";
    const nextDue = nextDueDateFromFrequency(new Date(), frequency);

    await prisma.$transaction(async (tx) => {
      // Generating the same recurring invoice twice bills the client twice and
      // burns a document number. Inside the transaction so a racing second
      // request sees the first one's row.
      const dup = await findRecentDuplicate(tx.invoice, {
        orgId, clientId: rec.clientId, totalAmount, subject: rec.subject,
      });
      if (dup) return;

      const invoiceNumber = await nextDocumentNumber(tx, "INV", "invoice", orgId);
      const branchId = await branchForNewRecord(tx, orgId, user);
      const invoice = await tx.invoice.create({
        data: {
          orgId,
          branchId,
          clientId: rec.clientId,
          // Belongs to whoever set the recurring invoice up, whoever generates it.
          createdById: rec.createdById,
          invoiceType: rec.invoiceType,
          subject: rec.subject,
          invoiceNumber,
          currency: rec.currency,
          status: "ISSUED" as InvoiceStatus,
          totalAmount,
          notes: rec.notes ?? undefined,
          lines: {
            create: rec.items.map((item) => ({
              orgId,
              description: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discountAmount: item.discountAmount,
              lineTotal: item.lineTotal,
            })),
          },
        },
      });

      await tx.recurringInvoice.update({
        where: { id: recurringId },
        data: { lastIssuedAt: new Date(), nextDueAt: nextDue },
      });

      await writeSystemAuditEvent({
        orgId,
        entityType: "Invoice",
        entityId: invoice.id,
        action: "RECURRING_INVOICE_ISSUED",
        summary: `Issued ${invoiceNumber} from recurring template — ${rec.subject}`,
        actorUserId: user.id,
      });
    });

    revalidatePath("/finance/recurring");
    revalidatePath("/documents/invoices");
  }

  async function deleteRecurringAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    if (!["ADMIN", "MANAGER"].includes(user.role)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const recurringId = String(formData.get("recurringId") ?? "").trim();
    if (!recurringId) return;

    const rec = await prisma.recurringInvoice.findFirst({ where: { id: recurringId, orgId }, select: { subject: true } });
    if (!rec) return;

    await prisma.recurringInvoice.delete({ where: { id: recurringId } });

    await writeSystemAuditEvent({
      orgId,
      entityType: "RecurringInvoice",
      entityId: recurringId,
      action: "RECURRING_INVOICE_DELETED",
      summary: `Deleted recurring template — ${rec.subject}`,
      actorUserId: user.id,
    });

    revalidatePath("/finance/recurring");
  }

  const recurringHrefFilters = { q: sp.q?.trim() ?? "",
    status: statusFilter !== "all" ? statusFilter : "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  const recurringHref = pageHrefBuilder("/finance/recurring", recurringHrefFilters);
  const recurringHrefSize = sizeHrefBuilder("/finance/recurring", recurringHrefFilters);

  // Named so the same actions menu renders in the desktop table AND mobile card.
  const renderRecurringActions = (rec: (typeof pageRows)[number]) => (
    <RowActionsMenu label={`Actions for ${rec.subject}`}>
      <form action={issueNowAction}>
        <input type="hidden" name="recurringId" value={rec.id} />
        <MenuActionButton icon="invoice" tone="accent">Raise the invoice now</MenuActionButton>
      </form>
      <form action={toggleRecurringAction}>
        <input type="hidden" name="recurringId" value={rec.id} />
        <MenuActionButton icon={rec.isActive ? "close" : "save"}>{rec.isActive ? "Pause" : "Resume"}</MenuActionButton>
      </form>
      <MenuDestructiveRow>
        <form action={deleteRecurringAction}>
          <input type="hidden" name="recurringId" value={rec.id} />
          <ConfirmSubmitButton
            message={`Delete the recurring invoice "${rec.subject}"? Invoices it has already raised are kept.`}
            className="w-full px-3 py-1.5 text-left text-sm text-red-600 hover:bg-red-500/10 dark:text-red-400"
          >
            Delete
          </ConfirmSubmitButton>
        </form>
      </MenuDestructiveRow>
    </RowActionsMenu>
  );

  type Rec = (typeof pageRows)[number];
  const searchText = sp.q?.trim() ?? "";
  const listHref = (status: string, query: string) => {
    const p = new URLSearchParams();
    if (status !== "all") p.set("status", status);
    if (query) p.set("q", query);
    if (pageSize !== PAGE_SIZE) p.set("size", String(pageSize));
    const qs = p.toString();
    return qs ? `/finance/recurring?${qs}` : "/finance/recurring";
  };
  const tabCounts: Record<string, number> = {
    all: allMatching,
    active: activeMatching,
    paused: Math.max(0, allMatching - activeMatching),
    due: dueMatching,
  };
  const isDue = (rec: Rec) => rec.isActive && rec.nextDueAt <= now;
  const amountOf = (rec: Rec) => `${rec.currency} ${rec.items.reduce((s, i) => s + i.lineTotal, 0).toLocaleString()}`;
  const repeats = (rec: Rec) => FREQ_LABELS[rec.frequency as Frequency] ?? rec.frequency;
  const statusBadges = (rec: Rec) => (
    <span className="inline-flex shrink-0 items-center gap-1">
      <StatusBadge tone={rec.isActive ? "success" : "neutral"}>{rec.isActive ? "Active" : "Paused"}</StatusBadge>
      {isDue(rec) ? <StatusBadge tone="warning">Due now</StatusBadge> : null}
    </span>
  );
  const dialog = (triggerClassName: string) => (
    <CreateRecurringTemplateDialog
      action={createRecurringAction}
      clients={clients.map((c) => ({ id: c.id, name: clientDisplayName(c) }))}
      frequencies={[...FREQUENCIES]}
      freqLabels={FREQ_LABELS}
      invoiceTypes={[...INVOICE_TYPES]}
      typeLabels={TYPE_LABELS}
      currency={currency}
      triggerClassName={triggerClassName}
    />
  );

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      <FormErrorBanner message={sp.error} />

      <StatCards
        cards={[
          { label: "Recurring invoices", value: allMatching, sub: "set up", muted: allMatching === 0 },
          { label: "Active", value: activeCount, sub: "still running", tone: activeCount > 0 ? "good" : "neutral", muted: activeCount === 0, href: "/finance/recurring?status=active" },
          { label: "Due now", value: dueNow, sub: "ready to raise", tone: dueNow > 0 ? "warn" : "neutral", muted: dueNow === 0, href: "/finance/recurring?status=due" },
        ]}
      />

      <DocListToolbar
        action="/finance/recurring"
        q={searchText}
        hidden={{
          status: statusFilter !== "all" ? statusFilter : "",
          size: pageSize !== PAGE_SIZE ? String(pageSize) : "",
        }}
        clearHref={listHref(statusFilter, "")}
        label="Search recurring invoices"
        placeholder="Search what it is for or the client"
        phonePlaceholder="Search recurring invoices"
        navLabel="Show recurring invoices"
        tabs={[
          { key: "all", label: "All" },
          { key: "active", label: "Active" },
          { key: "paused", label: "Paused" },
          { key: "due", label: "Due now" },
        ].map((t) => ({
          ...t,
          href: listHref(t.key, searchText),
          active: statusFilter === t.key,
          count: tabCounts[t.key] ?? 0,
        }))}
        primary={dialog("btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold")}
        phonePrimary={dialog("btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold")}
      />

      <DataTable stickyHeader
        rows={pageRows}
        getRowKey={(rec) => rec.id}
        empty={
          q || statusFilter !== "all" ? (
            <>No recurring invoices match. <a href="/finance/recurring" className="text-[var(--accent)] hover:underline">Show all of them</a></>
          ) : (
            "No recurring invoices yet. Add one for a client you bill on a regular day."
          )
        }
        columns={[
          {
            key: "subject",
            header: "Invoice for",
            cell: (rec) => (
              <>
                <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{rec.subject}</p>
                <p className="text-[0.75rem] text-[var(--ink-muted)]">
                  {rec.items.length} line{rec.items.length !== 1 ? "s" : ""}
                </p>
              </>
            ),
          },
          {
            key: "client",
            header: "Client",
            className: "text-[var(--ink)]",
            cell: (rec) => clientDisplayName(rec.client),
          },
          {
            key: "frequency",
            header: "Repeats",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (rec) => repeats(rec),
          },
          {
            key: "type",
            header: "Type",
            headerClassName: "hidden xl:table-cell",
            className: "hidden text-[var(--ink-muted)] xl:table-cell",
            cell: (rec) => TYPE_LABELS[rec.invoiceType] ?? rec.invoiceType,
          },
          {
            key: "nextDue",
            header: "Next due",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (rec) => fmt(rec.nextDueAt),
          },
          {
            key: "status",
            header: "Status",
            cell: (rec) => statusBadges(rec),
          },
          {
            key: "amount",
            header: "Amount",
            align: "right",
            className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
            cell: (rec) => amountOf(rec),
          },
        ]}
        actions={renderRecurringActions}
        renderMobileCard={(rec) => (
          <div className="relative px-4 py-3 pr-14">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{rec.subject}</p>
              <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{amountOf(rec)}</p>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
              <p className="text-[var(--ink-muted)] [overflow-wrap:anywhere]">{clientDisplayName(rec.client)}, {repeats(rec).toLowerCase()}, next {fmt(rec.nextDueAt)}</p>
              {statusBadges(rec)}
            </div>
            <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderRecurringActions(rec)}</div>
          </div>
        )}
      />

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="recurring invoices"
        hrefForPage={recurringHref}
        pageSize={pageSize}
        hrefForSize={recurringHrefSize}
      />
    </section>
  );
}
