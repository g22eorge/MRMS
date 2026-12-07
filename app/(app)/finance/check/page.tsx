import Link from "next/link";
import { redirect } from "next/navigation";

import { requireOrgSession } from "@/lib/org-context";
import { canAccessAccountantFinance } from "@/lib/finance/routes";
import { loadBooksCheck, type BooksFinding } from "@/lib/finance/books-check";
import { formatMoney } from "@/lib/currency";
import { StatusBadge } from "@/components/ui/StatusBadge";

export const dynamic = "force-dynamic";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

function FindingRow({ finding }: { finding: BooksFinding }) {
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-[0.875rem] font-semibold text-[var(--ink)]">
          {finding.title}
          <StatusBadge tone={finding.tone === "action" ? "warning" : "neutral"}>
            {finding.tone === "action" ? "To do" : "For your information"}
          </StatusBadge>
        </p>
        <p className="mt-0.5 text-[0.8125rem] text-[var(--ink-muted)]">{finding.body}</p>
      </div>
      <Link
        href={finding.href}
        className="shrink-0 self-start rounded-lg border border-[var(--line)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)] hover:bg-[var(--panel-strong)]"
      >
        {finding.cta}
      </Link>
    </li>
  );
}

export default async function BooksCheckPage() {
  const { user, orgId, org } = await requireOrgSession();
  if (!canAccessAccountantFinance(user.role)) redirect("/finance");

  const currency = org.baseCurrency;
  const check = await loadBooksCheck({
    orgId,
    baseCurrency: currency,
    zone: org.timezone,
    formatMoney: (amount) => formatMoney(amount, currency),
  });
  const actions = check.findings.filter((f) => f.tone === "action");
  const info = check.findings.filter((f) => f.tone === "info");

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      <div className={cardClass}>
        <p className={cardHead}>Are the books complete?</p>
        <div className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
          {actions.length === 0 ? (
            <p className="font-semibold text-[var(--ink)]">Nothing to fix. The books hold everything they are meant to.</p>
          ) : (
            <p className="font-semibold text-[var(--ink)]">
              {actions.length} {actions.length === 1 ? "thing needs" : "things need"} your attention.
            </p>
          )}
          <p className="mt-1">
            The trial balance only proves the sums add up. This page checks that the money is actually in the books.
          </p>
        </div>
      </div>

      {actions.length > 0 ? (
        <section aria-label="To do" className={cardClass}>
          <p className={cardHead}>To do</p>
          <ul className="divide-y divide-[var(--line)]">
            {actions.map((f) => <FindingRow key={f.id} finding={f} />)}
          </ul>
        </section>
      ) : null}

      {info.length > 0 ? (
        <section aria-label="Not in the books yet" className={cardClass}>
          <p className={cardHead}>Not in the books until paid</p>
          <ul className="divide-y divide-[var(--line)]">
            {info.map((f) => <FindingRow key={f.id} finding={f} />)}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
