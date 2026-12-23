import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { MenuActionLink, RowActionsMenu } from "@/components/shared/RowActionsMenu";
import { DataTable } from "@/components/ui/DataTable";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { branchWhere } from "@/lib/branches/scope";
import { formatPaymentMethodLabel, PAYMENT_METHODS } from "@/lib/constants/payment-methods";
import { formatMoney, toBaseAmount } from "@/lib/currency";
import { eatDateKey, eatDayStart, formatEATMediumDate } from "@/lib/date-eat";
import { MADE_BY_SALARIES } from "@/lib/finance/expense-books";
import { assertModule } from "@/lib/module-access";
import { pageAdmits } from "@/lib/nav/page-guards";
import { requireOrgSession } from "@/lib/org-context";
import { hasUgandaTaxes } from "@/lib/payroll/calculate";
import { currentPayMonth, dueForMonth, isPayMonth, payMonthName, payTaxesDueAt, shiftMonth } from "@/lib/payroll/months";
import { advancesOwed, staffName } from "@/lib/payroll/pay";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

import { paySalariesAction, undoPayslipAction } from "../actions";
import { PayForm } from "./PayForm";

export const dynamic = "force-dynamic";

const LIST = "/finance/salaries";
const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

export default async function PayMonthPage({
  params,
  searchParams,
}: {
  params: Promise<{ month: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ month }, sp] = await Promise.all([params, searchParams]);
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  if (!pageAdmits("/finance/salaries", user)) redirect("/dashboard");
  const thisMonth = currentPayMonth(new Date(), org.timezone);
  if (!isPayMonth(month, thisMonth)) notFound();

  const canManage = can.managePay(user);
  const currency = org.baseCurrency ?? "UGX";
  const taxes = hasUgandaTaxes(currency);
  const money = (n: number) => formatMoney(n, currency);
  const name = payMonthName(month);
  const branch = branchWhere(user);
  const inMonth = { gte: eatDayStart(`${month}-01`, org.timezone)!, lt: eatDayStart(`${shiftMonth(month, 1)}-01`, org.timezone)! };

  const [slips, staff, owed, byHand] = await Promise.all([
    prisma.payslip.findMany({
      where: { orgId, ...branch, month, undoneAt: null },
      include: {
        payeExpense: { select: { id: true, amount: true, paidAmount: true } },
        nssfExpense: { select: { id: true, amount: true, paidAmount: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.staffPay.findMany({
      where: { orgId, ...branch, stoppedAt: null, payslips: { none: { month, undoneAt: null } } },
      include: { user: { select: { name: true, isActive: true } } },
    }),
    advancesOwed(prisma, orgId),
    // Salaries typed into Expenses this month: paying those people here again would count them twice.
    prisma.expense.findMany({
      where: { orgId, ...branch, category: "SALARIES", voidedAt: null, NOT: MADE_BY_SALARIES,
        // By the day it was paid, or recorded while it is unpaid, as the expense list counts a month.
        OR: [{ paidAt: inMonth }, { paidAt: null, createdAt: inMonth }],
      },
      select: { amount: true, currency: true, exchangeRateToBase: true },
    }),
  ]);

  const toPay = staff
    .map((p) => ({
      id: p.id, name: staffName(p), monthlyPay: p.monthlyPay, paye: taxes && p.paye, nssf: taxes && p.nssf, method: p.method,
      owes: owed.get(p.id) ?? 0,
      // Ticked for them already, unless they were added after the month or no longer sign in.
      ticked: dueForMonth(p, month, org.timezone),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const due = toPay.filter((p) => p.ticked).length;

  type Slip = (typeof slips)[number];
  const sum = (pick: (s: Slip) => number) => slips.reduce((total, s) => total + pick(s), 0);
  const pay = (s: Slip) => s.basicPay + s.extraPay;
  const nssf = (s: Slip) => s.nssfEmployee + s.nssfEmployer;
  const taxExpenses = new Map(slips.flatMap((s) => [s.payeExpense, s.nssfExpense]).filter((e) => e !== null).map((e) => [e.id, e]));
  const taxLeft = [...taxExpenses.values()].reduce((total, e) => total + e.amount - e.paidAmount, 0);
  const byHandTotal = byHand.reduce(
    (total, e) => total + toBaseAmount({ amount: e.amount, currency: e.currency, baseCurrency: currency, exchangeRateToBase: e.exchangeRateToBase }), 0);

  const status =
    slips.length === 0 ? { label: "Not paid", tone: "neutral" as const }
    : due > 0 ? { label: "Part paid", tone: "warning" as const }
    : { label: "Paid", tone: "success" as const };
  const pdf = `/api/payslips/${month}`;
  const canDownload = can.exportData(user);
  const orNone = (n: number) => (n > 0 ? money(n) : "None");
  const extra = (s: Slip) => (s.extraPay > 0 ? `${s.extraNote ?? "Extra"} ${money(s.extraPay)}` : null);
  const paidLine = (s: Slip) => [`${formatPaymentMethodLabel(s.method)}, ${formatEATMediumDate(s.paidAt)}`, extra(s)].filter(Boolean).join(", ");
  const amount = "whitespace-nowrap tabular-nums text-[var(--ink-muted)]";

  const slipActions = (s: Slip) =>
    canDownload || canManage ? (
      <RowActionsMenu label={`Actions for ${s.name}`}>
        {canDownload ? <MenuActionLink href={`${pdf}?slip=${s.id}`} icon="download" external>Payslip</MenuActionLink> : null}
        {canManage ? (
          <form action={undoPayslipAction} className="space-y-2 border-t border-[var(--line)] px-3 py-2.5">
            <input type="hidden" name="payslipId" value={s.id} />
            <input type="hidden" name="month" value={month} />
            <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
              Why undo it
              <input name="reason" required maxLength={300} className="mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-[0.75rem]" />
            </label>
            <ConfirmSubmitButton
              message={`Undo ${s.name}'s pay for ${name}? It comes out of your expenses, and you can pay them again.`}
              confirmLabel="Undo pay"
              className="w-full rounded-lg border border-red-400/40 px-3 py-1.5 text-[0.75rem] font-semibold text-red-600 dark:text-red-400"
            >
              Undo pay
            </ConfirmSubmitButton>
          </form>
        ) : null}
      </RowActionsMenu>
    ) : null;

  return (
    <div className="space-y-4 pb-24 lg:pb-8">
      <FormErrorBanner message={sp.error} />
      <RecordActionBar
        backHref={LIST}
        title={name}
        status={status}
        secondary={
          slips.length > 0 && canDownload ? (
            <a href={pdf} target="_blank" rel="noreferrer" className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-semibold">All payslips</a>
          ) : null
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {canManage && toPay.length > 0 ? (
            <div className={cardClass}>
              <p className={cardHead}>To pay</p>
              {byHandTotal > 0 ? (
                <p className="border-b border-[var(--line)] bg-amber-500/10 px-4 py-2 text-[0.8125rem] font-medium text-amber-700 dark:text-amber-400">
                  {money(byHandTotal)} in salaries was already recorded in Expenses in {name}. Don&apos;t pay it twice.
                </p>
              ) : null}
              <PayForm
                key={toPay.map((p) => p.id).join()}
                rows={toPay}
                month={month}
                monthName={name}
                today={eatDateKey(new Date(), org.timezone)}
                currency={currency}
                methods={PAYMENT_METHODS.map((m) => ({ value: m, label: formatPaymentMethodLabel(m) }))}
                action={paySalariesAction}
              />
            </div>
          ) : null}

          <div className={cardClass}>
            <p className={cardHead}>Paid</p>
            <DataTable
              frameless
              cardsUntil="2xl"
              rows={slips}
              getRowKey={(s) => s.id}
              empty="Nobody has been paid for this month."
              columns={[
                {
                  key: "person",
                  header: "Person",
                  cell: (s) => (
                    <>
                      <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{s.name}</p>
                      <p className="text-[0.75rem] text-[var(--ink-muted)]">{paidLine(s)}</p>
                    </>
                  ),
                },
                { key: "pay", header: "Pay", align: "right", className: amount, cell: (s) => money(pay(s)) },
                ...(taxes ? [
                  { key: "paye", header: "PAYE", align: "right" as const, className: amount, cell: (s: Slip) => orNone(s.paye) },
                  { key: "nssf", header: "NSSF 5%", align: "right" as const, className: amount, cell: (s: Slip) => orNone(s.nssfEmployee) },
                ] : []),
                { key: "advance", header: "Advance", align: "right", className: amount, cell: (s) => orNone(s.advanceTaken) },
                { key: "net", header: "Paid", align: "right", className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]", cell: (s) => money(s.netPay) },
              ]}
              actions={canDownload || canManage ? slipActions : undefined}
              renderMobileCard={(s) => (
                <div className="relative px-4 py-3 pr-14">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{s.name}</p>
                    <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{money(s.netPay)}</p>
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                    {[paidLine(s), s.paye > 0 ? `PAYE ${money(s.paye)}` : null, s.nssfEmployee > 0 ? `NSSF ${money(s.nssfEmployee)}` : null, s.advanceTaken > 0 ? `advance ${money(s.advanceTaken)}` : null].filter(Boolean).join(", ")}
                  </p>
                  <div className="absolute right-2 top-1/2 -translate-y-1/2">{slipActions(s)}</div>
                </div>
              )}
            />
          </div>
        </div>

        <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
          <RecordSummaryRail
            headline={{ label: "Paid", value: money(sum((s) => s.netPay)), tone: slips.length > 0 ? "good" : "ink" }}
            rows={[
              { label: "People paid", value: slips.length },
              { label: "Pay before anything came off", value: money(sum(pay)) },
              { label: "Advances taken off", value: money(sum((s) => s.advanceTaken)) },
              ...(taxes ? [
                { label: "PAYE for URA", value: money(sum((s) => s.paye)) },
                { label: "NSSF, theirs and yours", value: money(sum(nssf)) },
              ] : []),
              { label: "Cost to the business", value: money(sum((s) => pay(s) + s.nssfEmployer)) },
              ...(taxLeft > 0 ? [{
                label: `PAYE and NSSF to pay by ${formatEATMediumDate(payTaxesDueAt(month))}`,
                value: <Link href="/finance/expenses?category=SALARIES&status=unpaid" className="hover:text-[var(--accent)]">{money(taxLeft)}</Link>,
              }] : []),
            ]}
          />
        </div>
      </div>
    </div>
  );
}
