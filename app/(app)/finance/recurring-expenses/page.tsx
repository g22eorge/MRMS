import { realSuppliers } from "@/lib/inventory/purchase-details";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { ExpenseCategory } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { canAccessFinanceHub } from "@/lib/finance/routes";
import { assertOrgCanMutate } from "@/lib/org-write";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { RowActionsMenu, MenuDestructiveRow, MenuActionButton } from "@/components/shared/RowActionsMenu";
import { DataTable } from "@/components/ui/DataTable";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { NewRecurringExpenseModal } from "./NewRecurringExpenseModal";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { issueRecurringExpense } from "@/lib/commercial/recurring-expenses";
import { branchForNewRecord, branchWhere } from "@/lib/branches/scope";
import {
  RECURRING_FREQUENCIES,
  isRecurringFrequency,
  type RecurringFrequency,
} from "@/lib/commercial/recurring-schedule";
import { readFailed } from "@/lib/read-failed";
import { can, type PermissionUser } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const CATEGORIES: ExpenseCategory[] = [
  "RENT", "UTILITIES", "SALARIES", "SUPPLIES", "MARKETING",
  "TRAVEL", "EQUIPMENT", "MAINTENANCE", "TAXES", "OTHER",
];

const FREQ_LABELS: Record<RecurringFrequency, string> = {
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  MONTH_END: "Month end",
  QUARTERLY: "Quarterly",
  ANNUAL: "Yearly",
};

const fmt = (d: Date | null) =>
  d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "—";

const categoriesFor = (user: PermissionUser) => CATEGORIES.filter((c) => c !== "SALARIES" || can.viewSalaries(user));
/** Repeating salaries are for those who may see salaries (ADR-016). */
const salaryScope = (user: PermissionUser) => (can.viewSalaries(user) ? {} : { NOT: { category: "SALARIES" as const } });

export default async function RecurringExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; q?: string; status?: string }>;
}) {
  const sp = await searchParams;
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  if (!canAccessFinanceHub(user)) redirect("/dashboard");
  const canWrite = canAccessFinanceHub(user);
  const currency = org.baseCurrency ?? "UGX";

  const [templates, suppliers] = await Promise.all([
    // Staff limited to a branch see and change only its schedules (finding 69).
    prisma.recurringExpense.findMany({
      where: { orgId, ...branchWhere(user), ...salaryScope(user) },
      include: { supplier: { select: { id: true, name: true } } },
      orderBy: [{ isActive: "desc" }, { nextDueAt: "asc" }],
    }).catch(readFailed("(app)/finance/recurring-expenses/page.tsx", [])),
    prisma.supplier.findMany({ where: { orgId, ...realSuppliers }, select: { id: true, name: true }, orderBy: { name: "asc" } }).catch(readFailed("(app)/finance/recurring-expenses/page.tsx", [])),
  ]);

  async function createTemplateAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!canAccessFinanceHub(user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const fail = (message: string): never =>
      redirect(`/finance/recurring-expenses?error=${encodeURIComponent(message)}`);

    const description = String(formData.get("description") ?? "").trim();
    const amount = Number(String(formData.get("amount") ?? "").trim());
    const categoryRaw = String(formData.get("category") ?? "OTHER").trim();
    const supplierId = String(formData.get("supplierId") ?? "").trim() || null;
    const freqRaw = String(formData.get("frequency") ?? "MONTHLY").trim();
    const startRaw = String(formData.get("startDate") ?? "").trim();
    const autoIssue = formData.get("autoIssue") === "on";
    const notes = String(formData.get("notes") ?? "").trim() || null;

    if (categoryRaw === "SALARIES" && !can.viewSalaries(user)) fail("Ask an administrator to let you record salaries.");
    if (!description) fail("Give the schedule a description (e.g. Shop rent).");
    if (!Number.isFinite(amount) || amount <= 0) fail("Enter an amount greater than zero.");
    const frequency = isRecurringFrequency(freqRaw) ? freqRaw : fail("Pick a valid frequency.");
    const nextDueAt = startRaw ? new Date(`${startRaw}T12:00:00.000Z`) : new Date();
    if (Number.isNaN(nextDueAt.getTime())) fail("Enter a valid start date.");
    if (supplierId) {
      const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, orgId }, select: { id: true } });
      if (!supplier) fail("That supplier was not found.");
    }

    const created = await prisma.recurringExpense.create({
      data: {
        orgId,
        branchId: await branchForNewRecord(prisma, orgId, user),
        description,
        category: (categoriesFor(user) as readonly string[]).includes(categoryRaw) ? (categoryRaw as ExpenseCategory) : "OTHER",
        amount,
        currency: org.baseCurrency ?? "UGX",
        supplierId,
        frequency,
        nextDueAt,
        autoIssue,
        notes,
        createdById: user.id,
      },
      select: { id: true },
    });

    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "RecurringExpense",
      entityId: created.id,
      action: "RECURRING_EXPENSE_CREATED",
      summary: `${description} — ${freqRaw} from ${fmt(nextDueAt)}`,
    }).catch(() => {});

    revalidatePath("/finance/recurring-expenses");
  }

  async function toggleTemplateAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!canAccessFinanceHub(user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const id = String(formData.get("id") ?? "").trim();
    if (!id) return;
    const template = await prisma.recurringExpense.findFirst({ where: { id, orgId, ...branchWhere(user), ...salaryScope(user) }, select: { id: true, isActive: true } });
    if (!template) return;
    await prisma.recurringExpense.updateMany({
      where: { id, orgId },
      data: { isActive: !template.isActive },
    });
    revalidatePath("/finance/recurring-expenses");
  }

  async function deleteTemplateAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (user.role !== "ADMIN") redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const id = String(formData.get("id") ?? "").trim();
    if (!id) return;
    // Issued expenses stay on the books — only the schedule goes away.
    await prisma.recurringExpense.deleteMany({ where: { id, orgId, ...branchWhere(user), ...salaryScope(user) } });
    revalidatePath("/finance/recurring-expenses");
  }

  async function issueNowAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!canAccessFinanceHub(user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const id = String(formData.get("id") ?? "").trim();
    if (!id) return;
    const mine = await prisma.recurringExpense.findFirst({ where: { id, orgId, ...branchWhere(user), ...salaryScope(user) }, select: { id: true } });
    if (!mine) return;
    const result = await issueRecurringExpense(orgId, id, user.id, undefined, user);
    if (!result.issued && result.reason === "not-due") {
      redirect(`/finance/recurring-expenses?error=${encodeURIComponent("This schedule is not due yet.")}`);
    }
    revalidatePath("/finance/recurring-expenses");
    revalidatePath("/finance/expenses");
    revalidatePath("/payout-followups");
  }

  const now = new Date();

  type Template = (typeof templates)[number];
  const isDue = (t: Template) => t.isActive && t.nextDueAt <= now;
  const amountOf = (t: Template) => `${t.currency} ${t.amount.toLocaleString()}`;
  const repeats = (t: Template) => FREQ_LABELS[t.frequency as keyof typeof FREQ_LABELS] ?? t.frequency;
  const statusBadges = (t: Template) => (
    <span className="inline-flex shrink-0 items-center gap-1">
      <StatusBadge tone={t.isActive ? (t.autoIssue ? "success" : "warning") : "neutral"}>
        {!t.isActive ? "Paused" : t.autoIssue ? "Records itself" : "Recorded by hand"}
      </StatusBadge>
      {isDue(t) ? <StatusBadge tone="danger">Due</StatusBadge> : null}
    </span>
  );

  // The search and the tabs narrow the rows already loaded; the query is the same.
  const q = (sp.q ?? "").trim();
  const needle = q.toLowerCase();
  const statusFilter = ["active", "paused", "due"].includes(sp.status ?? "") ? (sp.status as string) : "all";
  const matching = needle
    ? templates.filter((t) =>
        [t.description, t.supplier?.name ?? "", t.notes ?? ""].some((text) => text.toLowerCase().includes(needle)),
      )
    : templates;
  const inTab = (t: Template, tab: string) =>
    tab === "active" ? t.isActive : tab === "paused" ? !t.isActive : tab === "due" ? isDue(t) : true;
  const rows = matching.filter((t) => inTab(t, statusFilter));
  const listHref = (status: string, query: string) => {
    const p = new URLSearchParams();
    if (status !== "all") p.set("status", status);
    if (query) p.set("q", query);
    const qs = p.toString();
    return qs ? `/finance/recurring-expenses?${qs}` : "/finance/recurring-expenses";
  };
  const activeCount = templates.filter((t) => t.isActive).length;
  const dueCount = templates.filter(isDue).length;

  // Named so the same actions render in the desktop table AND the mobile card.
  const renderTemplateActions = (t: Template) => (
    <RowActionsMenu label={`Actions for ${t.description}`}>
      <form action={issueNowAction}>
        <input type="hidden" name="id" value={t.id} />
        <MenuActionButton icon="save" tone="accent">Record it now</MenuActionButton>
      </form>
      <form action={toggleTemplateAction}>
        <input type="hidden" name="id" value={t.id} />
        <MenuActionButton icon="close">{t.isActive ? "Pause" : "Resume"}</MenuActionButton>
      </form>
      {user.role === "ADMIN" ? (
        <MenuDestructiveRow>
          <form action={deleteTemplateAction}>
            <input type="hidden" name="id" value={t.id} />
            <ConfirmSubmitButton
              message={`Delete the "${t.description}" recurring expense? Expenses it has already recorded are kept.`}
              className="w-full px-3 py-1.5 text-left text-sm text-red-600 hover:bg-red-500/10 dark:text-red-400"
            >
              Delete
            </ConfirmSubmitButton>
          </form>
        </MenuDestructiveRow>
      ) : null}
    </RowActionsMenu>
  );

  const newButton = (triggerClassName: string) =>
    canWrite ? (
      <NewRecurringExpenseModal
        action={createTemplateAction}
        currency={currency}
        frequencies={RECURRING_FREQUENCIES.map((f) => ({ value: f, label: FREQ_LABELS[f] }))}
        categories={categoriesFor(user).map((c) => ({ value: c, label: c.charAt(0) + c.slice(1).toLowerCase() }))}
        suppliers={suppliers}
        error={sp.error}
        triggerClassName={triggerClassName}
      />
    ) : undefined;

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      <FormErrorBanner message={sp.error} />

      <StatCards
        cards={[
          { label: "Recurring expenses", value: templates.length, sub: "rent, retainers, subscriptions", muted: templates.length === 0 },
          { label: "Active", value: activeCount, sub: "still running", tone: activeCount > 0 ? "good" : "neutral", muted: activeCount === 0, href: "/finance/recurring-expenses?status=active" },
          { label: "Due now", value: dueCount, sub: "ready to record", tone: dueCount > 0 ? "warn" : "neutral", muted: dueCount === 0, href: "/finance/recurring-expenses?status=due" },
        ]}
      />

      <DocListToolbar
        action="/finance/recurring-expenses"
        q={q}
        hidden={{ status: statusFilter !== "all" ? statusFilter : "" }}
        clearHref={listHref(statusFilter, "")}
        label="Search recurring expenses"
        placeholder="Search what it is for, supplier or notes"
        phonePlaceholder="Search recurring expenses"
        navLabel="Show recurring expenses"
        tabs={[
          { key: "all", label: "All" },
          { key: "active", label: "Active" },
          { key: "paused", label: "Paused" },
          { key: "due", label: "Due now" },
        ].map((t) => ({
          ...t,
          href: listHref(t.key, q),
          active: statusFilter === t.key,
          count: matching.filter((row) => inTab(row, t.key)).length,
        }))}
        primary={newButton("btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold")}
        phonePrimary={newButton("btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold")}
      />

      <DataTable stickyHeader
        rows={rows}
        getRowKey={(t) => t.id}
        empty={
          q || statusFilter !== "all" ? (
            <>No recurring expenses match. <a href="/finance/recurring-expenses" className="text-[var(--accent)] hover:underline">Show all of them</a></>
          ) : (
            "No recurring expenses yet."
          )
        }
        columns={[
          {
            key: "what",
            header: "Expense",
            cell: (t) => (
              <>
                <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{t.description}</p>
                <p className="text-[0.75rem] text-[var(--ink-muted)]">{t.supplier?.name ?? "No supplier"}{t.notes ? `, ${t.notes}` : ""}</p>
              </>
            ),
          },
          {
            key: "freq",
            header: "Repeats",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (t) => repeats(t),
          },
          {
            key: "next",
            header: "Next due",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (t) => fmt(t.nextDueAt),
          },
          {
            key: "last",
            header: "Last recorded",
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
            cell: (t) => fmt(t.lastIssuedAt),
          },
          {
            key: "status",
            header: "Status",
            cell: (t) => statusBadges(t),
          },
          {
            key: "amount",
            header: "Amount",
            align: "right",
            className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
            cell: (t) => amountOf(t),
          },
        ]}
        actions={renderTemplateActions}
        renderMobileCard={(t) => (
          <div className="relative px-4 py-3 pr-14">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{t.description}</p>
              <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{amountOf(t)}</p>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
              <p className="text-[var(--ink-muted)] [overflow-wrap:anywhere]">{repeats(t)}, next {fmt(t.nextDueAt)}</p>
              {statusBadges(t)}
            </div>
            <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderTemplateActions(t)}</div>
          </div>
        )}
      />
    </section>
  );
}
