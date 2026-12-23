import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUserRole } from "@/lib/session";
import { canAccessFinanceHub } from "@/lib/finance/routes";
import { wholeBusinessBooksClosed } from "@/lib/finance/branch-books";

export const dynamic = "force-dynamic";

export default async function FinanceReportsPage() {
  const { user } = await getCurrentUserRole();
  if (!canAccessFinanceHub(user)) redirect("/dashboard");

  // One line each: the question the statement answers.
  const closed = wholeBusinessBooksClosed(user);
  const all = [
    {
      href: "/finance/reports/pl",
      title: "Profit and loss",
      desc: "Did the business make or lose money in a month or a year so far?",
    },
    {
      href: "/finance/reports/balance-sheet",
      title: "Balance sheet",
      desc: "What does the business own and what does it owe at the end of a month?",
    },
    {
      href: "/finance/reports/cash-flow",
      title: "Cash flow",
      desc: "How much money came in, how much went out, and on what?",
    },
    {
      href: "/finance/reports/trial-balance",
      title: "Trial balance",
      desc: "Do the books add up? Every account with its debit or credit balance.",
    },
    {
      href: "/finance/reports/aged-receivables",
      title: "Aged receivables",
      desc: "Who owes the business money, how much, and how long has it been overdue?",
    },
    {
      href: "/finance/reports/vat",
      title: "VAT",
      desc: "How much VAT was charged on sales, paid on purchases, and is owed?",
    },
  ];
  // The whole-business ledger statements are closed to someone limited to a branch (finding 98).
  const reports = closed ? all.filter((r) => !r.href.endsWith("/trial-balance") && !r.href.endsWith("/balance-sheet")) : all;

  return (
    <section
      aria-label="Statements"
      className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]"
    >
      <div className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">
        Statements
      </div>
      <ul className="divide-y divide-[var(--line)]">
        {reports.map((r) => (
          <li key={r.href}>
            <Link
              href={r.href}
              className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[var(--panel-strong)]"
            >
              <span className="min-w-0">
                <span className="block text-[0.875rem] font-semibold text-[var(--ink)]">{r.title}</span>
                <span className="block text-[0.8125rem] text-[var(--ink-muted)]">{r.desc}</span>
              </span>
              <span className="shrink-0 text-[0.8125rem] font-medium text-[var(--ink-muted)]">Open</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
