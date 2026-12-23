import Link from "next/link";
import { redirect } from "next/navigation";

import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { MenuActionButton, MenuActionLink, MenuDestructiveRow, RowActionsMenu } from "@/components/shared/RowActionsMenu";
import { DataTable } from "@/components/ui/DataTable";
import { EditDialog } from "@/components/ui/EditDialog";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { branchWhere } from "@/lib/branches/scope";
import { formatPaymentMethodLabel, PAYMENT_METHODS } from "@/lib/constants/payment-methods";
import { formatMoney } from "@/lib/currency";
import { eatDateKey, formatEATMediumDate } from "@/lib/date-eat";
import { assertModule } from "@/lib/module-access";
import { pageAdmits } from "@/lib/nav/page-guards";
import { requireOrgSession } from "@/lib/org-context";
import { hasUgandaTaxes } from "@/lib/payroll/calculate";
import { currentPayMonth, dueForMonth, payMonthName, recentPayMonths } from "@/lib/payroll/months";
import { advancesOwed, staffName } from "@/lib/payroll/pay";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { CAN_BE_GIVEN_WORK } from "@/lib/users/person-choices";

import { giveAdvanceAction, savePersonAction, stopOrResumeAction, undoAdvanceAction } from "./actions";
import { PersonFields } from "./PersonFields";
import { SalariesForm } from "./SalariesForm";

export const dynamic = "force-dynamic";

const LIST = "/finance/salaries";
const field =
  "mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
const label = "block text-[0.8125rem] font-medium text-[var(--ink)]";
const star = <span className="text-red-600 dark:text-red-400">*</span>;

export default async function SalariesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; q?: string; status?: string; add?: string; edit?: string; advance?: string }>;
}) {
  const sp = await searchParams;
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  if (!pageAdmits("/finance/salaries", user)) redirect("/dashboard");
  const canManage = can.managePay(user);
  const currency = org.baseCurrency ?? "UGX";
  const money = (n: number) => formatMoney(n, currency);
  const thisMonth = currentPayMonth(new Date(), org.timezone);
  const branch = branchWhere(user);

  const [staff, slips, owed, taxesOwed, branches] = await Promise.all([
    prisma.staffPay.findMany({
      where: { orgId, ...branch },
      include: { user: { select: { name: true, isActive: true } }, branch: { select: { name: true } } },
    }),
    prisma.payslip.findMany({
      where: { orgId, ...branch, undoneAt: null },
      select: { month: true, staffPayId: true, netPay: true },
    }),
    advancesOwed(prisma, orgId),
    // The PAYE and NSSF Salaries recorded that has not been paid yet.
    prisma.expense.aggregate({
      where: {
        orgId, ...branch, paidAt: null, voidedAt: null,
        OR: [{ payslipsPaye: { some: {} } }, { payslipsNssf: { some: {} } }],
      },
      _sum: { amount: true, paidAmount: true },
    }),
    prisma.branch.findMany({ where: { orgId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  type Person = (typeof staff)[number];
  const people = [...staff].sort((a, b) => staffName(a).localeCompare(staffName(b)));
  const owes = (p: Person) => owed.get(p.id) ?? 0;
  const paidNow = people.filter((p) => !p.stoppedAt);
  const status = sp.status === "stopped" ? "stopped" : "paid";
  const q = (sp.q ?? "").trim();
  const matching = people.filter((p) => staffName(p).toLowerCase().includes(q.toLowerCase()));
  const inTab = (p: Person, tab: string) => (tab === "stopped") === Boolean(p.stoppedAt);
  const rows = matching.filter((p) => inTab(p, status));
  const listHref = (tab: string, query: string) => {
    const params = new URLSearchParams();
    if (tab !== "paid") params.set("status", tab);
    if (query) params.set("q", query);
    const qs = params.toString();
    return qs ? `${LIST}?${qs}` : LIST;
  };

  const monthlyTotal = paidNow.reduce((sum, p) => sum + p.monthlyPay, 0);
  const advancesTotal = people.reduce((sum, p) => sum + owes(p), 0);
  const taxTotal = (taxesOwed._sum.amount ?? 0) - (taxesOwed._sum.paidAmount ?? 0);

  // Where a dialog goes back to: the list as it was behind it.
  const back = listHref(status, q);
  const dialogHref = (key: "add" | "edit" | "advance", value: string) => `${back}${back.includes("?") ? "&" : "?"}${key}=${value}`;

  // The dialogs, opened by the address like the other edit dialogs.
  const adding = canManage && sp.add === "1";
  const editing = canManage && sp.edit ? people.find((p) => p.id === sp.edit) ?? null : null;
  const advancing = canManage && sp.advance ? paidNow.find((p) => p.id === sp.advance) ?? null : null;
  const [team, given] = await Promise.all([
    adding
      ? prisma.user.findMany({
          where: { orgId, ...CAN_BE_GIVEN_WORK, role: { not: "TECHNICIAN_EXTERNAL" }, staffPay: null },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : [],
    advancing
      ? prisma.staffAdvance.findMany({
          where: { orgId, staffPayId: advancing.id, undoneAt: null },
          select: { id: true, amount: true, givenAt: true, note: true },
          orderBy: { givenAt: "desc" },
          take: 10,
        })
      : [],
  ]);
  const methods = PAYMENT_METHODS.map((m) => ({ value: m, label: formatPaymentMethodLabel(m) }));

  const takenOff = (p: Person) => [p.paye ? "PAYE" : null, p.nssf ? "NSSF" : null].filter(Boolean).join(", ");
  const personFacts = (p: Person) =>
    [branches.length > 1 ? p.branch.name : null, p.user && !p.user.isActive ? "sign-in switched off" : null].filter(Boolean).join(", ");

  const personActions = (p: Person) => (
    <RowActionsMenu label={`Actions for ${staffName(p)}`}>
      <MenuActionLink href={dialogHref("edit", p.id)} icon="edit">Edit pay</MenuActionLink>
      {p.stoppedAt ? null : <MenuActionLink href={dialogHref("advance", p.id)} icon="payment">Give an advance</MenuActionLink>}
      {p.stoppedAt ? (
        <form action={stopOrResumeAction}>
          <input type="hidden" name="id" value={p.id} />
          <input type="hidden" name="to" value="resume" />
          <MenuActionButton icon="person">Pay them again</MenuActionButton>
        </form>
      ) : (
        <MenuDestructiveRow>
          <form action={stopOrResumeAction}>
            <input type="hidden" name="id" value={p.id} />
            <input type="hidden" name="to" value="stop" />
            <ConfirmSubmitButton
              message={`Stop paying ${staffName(p)}? Their payslips are kept.${owes(p) > 0 ? ` They still owe ${money(owes(p))} in advances.` : ""}`}
              confirmLabel="Stop paying"
              className="w-full px-3 py-1.5 text-left text-sm text-red-600 hover:bg-red-500/10 dark:text-red-400"
            >
              Stop paying
            </ConfirmSubmitButton>
          </form>
        </MenuDestructiveRow>
      )}
    </RowActionsMenu>
  );

  // Paying is the main thing here once there is somebody to pay.
  const addButton = (look: string) => (canManage ? <Link href={dialogHref("add", "1")} className={`shrink-0 font-semibold ${look}`}>Add person</Link> : null);
  const payButton = (look: string) => <Link href={`${LIST}/${thisMonth}`} className={`btn-premium shrink-0 font-semibold ${look}`}>Pay salaries</Link>;
  const canPay = canManage && paidNow.length > 0;
  const wide = "rounded-[10px] px-3.5 py-2 text-[0.8125rem]";
  const phone = "rounded-xl px-3.5 py-2.5 text-[0.8125rem]";

  // Every month somebody was paid for, and the last few that could still be.
  type Month = { month: string; people: number; total: number; due: number };
  const recent = canPay ? recentPayMonths(thisMonth, 6) : [];
  const monthRows: Month[] = [...new Set([...recent, ...slips.map((s) => s.month)])].sort().reverse().map((month) => {
    const paid = slips.filter((s) => s.month === month);
    const got = new Set(paid.map((s) => s.staffPayId));
    return {
      month,
      people: paid.length,
      total: paid.reduce((sum, s) => sum + s.netPay, 0),
      due: paidNow.filter((p) => !got.has(p.id) && dueForMonth(p, month, org.timezone)).length,
    };
  });
  const monthBadge = (m: Month) => (
    <StatusBadge tone={m.people === 0 ? "neutral" : m.due > 0 ? "warning" : "success"}>
      {m.people === 0 ? "Not paid" : m.due > 0 ? `Part paid, ${m.due} left` : "Paid"}
    </StatusBadge>
  );

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      <FormErrorBanner message={sp.error} />

      <StatCards
        cards={[
          { label: "Monthly pay", value: money(monthlyTotal), sub: paidNow.length === 1 ? "1 person" : `${paidNow.length} people`, muted: monthlyTotal === 0 },
          { label: "Advances to come off", value: money(advancesTotal), tone: advancesTotal > 0 ? "warn" : "neutral", muted: advancesTotal === 0 },
          ...(hasUgandaTaxes(currency)
            ? [{ label: "PAYE and NSSF to pay", value: money(taxTotal), sub: "due on the 15th", tone: taxTotal > 0 ? "warn" as const : "neutral" as const, muted: taxTotal === 0, href: "/finance/expenses?category=SALARIES&status=unpaid" }]
            : []),
        ]}
      />

      <DocListToolbar
        action={LIST}
        q={q}
        hidden={{ status: status !== "paid" ? status : "" }}
        clearHref={listHref(status, "")}
        label="Search salaries"
        placeholder="Search by name"
        navLabel="Show people"
        tabs={[{ key: "paid", label: "Active" }, { key: "stopped", label: "Stopped" }].map((t) => ({
          ...t,
          href: listHref(t.key, q),
          active: status === t.key,
          count: matching.filter((p) => inTab(p, t.key)).length,
        }))}
        extra={canPay ? addButton(`btn-premium-secondary ${wide}`) : undefined}
        phoneExtra={canPay ? addButton(`btn-premium-secondary ${phone}`) : undefined}
        primary={canPay ? payButton(wide) : addButton(`btn-premium ${wide}`)}
        phonePrimary={canPay ? payButton(phone) : addButton(`btn-premium ${phone}`)}
      />

      <DataTable stickyHeader
        rows={rows}
        getRowKey={(p) => p.id}
        empty={
          q ? (
            <>Nobody matches. <Link href={listHref(status, "")} className="text-[var(--accent)] hover:underline">Show everyone</Link></>
          ) : status === "stopped" ? "Nobody has been stopped." : "Nobody is on the pay list yet."
        }
        columns={[
          {
            key: "person",
            header: "Person",
            cell: (p) => (
              <>
                <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{staffName(p)}</p>
                {personFacts(p) ? <p className="text-[0.75rem] text-[var(--ink-muted)]">{personFacts(p)}</p> : null}
              </>
            ),
          },
          { key: "method", header: "How they are paid", className: "whitespace-nowrap text-[var(--ink-muted)]", cell: (p) => formatPaymentMethodLabel(p.method) },
          { key: "off", header: "Taken off", className: "whitespace-nowrap text-[var(--ink-muted)]", cell: (p) => takenOff(p) || "None" },
          { key: "advance", header: "Advances", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (p) => (owes(p) > 0 ? money(owes(p)) : "None") },
          { key: "pay", header: "Monthly pay", align: "right", className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]", cell: (p) => money(p.monthlyPay) },
        ]}
        actions={canManage ? personActions : undefined}
        renderMobileCard={(p) => (
          <div className={`relative px-4 py-3 ${canManage ? "pr-14" : ""}`}>
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{staffName(p)}</p>
              <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{money(p.monthlyPay)}</p>
            </div>
            <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
              {[formatPaymentMethodLabel(p.method), takenOff(p) || null, owes(p) > 0 ? `advances ${money(owes(p))}` : null, personFacts(p) || null].filter(Boolean).join(", ")}
            </p>
            {canManage ? <div className="absolute right-2 top-1/2 -translate-y-1/2">{personActions(p)}</div> : null}
          </div>
        )}
      />

      {monthRows.length > 0 ? (
        <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
          <p className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">Months</p>
          <DataTable
            frameless
            rows={monthRows}
            getRowKey={(m) => m.month}
            columns={[
              { key: "month", header: "Month", cell: (m) => <Link href={`${LIST}/${m.month}`} className="font-semibold text-[var(--ink)] hover:underline">{payMonthName(m.month)}</Link> },
              { key: "status", header: "Status", cell: monthBadge },
              { key: "total", header: "Paid", align: "right", className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]", cell: (m) => money(m.total) },
            ]}
            renderMobileCard={(m) => (
              <Link href={`${LIST}/${m.month}`} className="block px-4 py-3 active:bg-[var(--panel-strong)]/60">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[0.9375rem] font-semibold text-[var(--ink)]">{payMonthName(m.month)}</p>
                  <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{money(m.total)}</p>
                </div>
                <div className="mt-1">{monthBadge(m)}</div>
              </Link>
            )}
          />
        </div>
      ) : null}

      {adding || editing ? (
        <EditDialog title={editing ? `Edit pay: ${staffName(editing)}` : "Add person"} closeHref={back}>
          <SalariesForm action={savePersonAction} submitLabel="Save">
            <PersonFields
              person={editing ? { ...editing, name: staffName(editing), hasAccount: Boolean(editing.userId) } : null}
              team={team}
              branches={branches.length > 1 ? branches : []}
              methods={methods}
              currency={currency}
              taxes={hasUgandaTaxes(currency)}
            />
          </SalariesForm>
        </EditDialog>
      ) : null}

      {advancing ? (
        <EditDialog title={`Advance for ${staffName(advancing)}`} closeHref={back}>
          <SalariesForm action={giveAdvanceAction} submitLabel="Save advance">
            <input type="hidden" name="id" value={advancing.id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={label}>
                Amount ({currency}) {star}
                <input name="amount" type="number" min="0.01" step="0.01" required className={`${field} text-right`} />
              </label>
              <label className={label}>
                Given on {star}
                <input name="givenAt" type="date" required defaultValue={eatDateKey(new Date(), org.timezone)} max={eatDateKey(new Date(), org.timezone)} className={field} />
              </label>
              <label className={label}>
                How it was paid
                <select name="method" defaultValue={advancing.method} className={field}>
                  {methods.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </label>
              <label className={label}>
                Note
                <input name="note" maxLength={200} className={field} />
              </label>
            </div>
          </SalariesForm>
          {given.length > 0 ? (
            <div className="mt-4 rounded-lg border border-[var(--line)]">
              <p className="flex justify-between gap-3 border-b border-[var(--line)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)]">
                <span>Given before</span>
                <span className="tabular-nums">{money(owes(advancing))} still to come off</span>
              </p>
              {given.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-3 py-2 text-[0.8125rem] last:border-b-0">
                  <span className="min-w-0 text-[var(--ink-muted)] [overflow-wrap:anywhere]">{formatEATMediumDate(a.givenAt)}{a.note ? `, ${a.note}` : ""}</span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className="font-semibold tabular-nums text-[var(--ink)]">{money(a.amount)}</span>
                    <form action={undoAdvanceAction}>
                      <input type="hidden" name="advanceId" value={a.id} />
                      <ConfirmSubmitButton
                        message={`Undo this advance of ${money(a.amount)}? It comes out of your expenses.`}
                        confirmLabel="Undo advance"
                        className="text-[0.75rem] font-semibold text-red-600 dark:text-red-400"
                      >
                        Undo
                      </ConfirmSubmitButton>
                    </form>
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </EditDialog>
      ) : null}
    </section>
  );
}
