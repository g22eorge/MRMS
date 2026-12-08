import { pageAdmits } from "@/lib/nav/page-guards";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { canAccessAccountantFinance } from "@/lib/finance/routes";
import {
  OPENING_FIELDS,
  loadOpeningBalances,
  saveOpeningBalances,
  suggestStockValue,
  type OpeningAmounts,
} from "@/lib/finance/opening-balances";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { eatDateKey, eatDayStart, formatEATDate } from "@/lib/date-eat";
import { loadOrgZone } from "@/lib/org-zone";
import { formatMoney } from "@/lib/currency";
import { flash, flashError } from "@/lib/flash";
import { SubmitButton } from "@/components/ui/SubmitButton";

export const dynamic = "force-dynamic";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const inputClass =
  "h-10 w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-[0.875rem] tabular-nums outline-none transition focus:border-[var(--accent)]/60 focus:ring-1 focus:ring-[var(--accent)]/14";

const HINTS: Record<string, string> = {
  till: "Count the notes and coins in the till.",
  mobile: "The balance on the business mobile money line.",
  bank: "The balance on your bank statement or app.",
  stock: "What you paid for the stock you have now, not what you will sell it for.",
  loan: "What the business still has to repay. Leave at 0 if none.",
};

async function saveStartingPosition(formData: FormData) {
  "use server";
  const { user, org } = await requireOrgSession();
  await assertModule(user.orgId, "INVOICING");
  if (!user.orgId) redirect("/dashboard");
  if (!canAccessAccountantFinance(user.role)) redirect("/finance");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  const orgId = user.orgId;

  const zone = await loadOrgZone(orgId);
  const date = eatDayStart(String(formData.get("date") ?? ""), zone);
  if (!date) redirect(flashError("/finance/setup", "Choose the date these figures are for."));
  if (date.getTime() > Date.now()) redirect(flashError("/finance/setup", "The date cannot be in the future."));

  const amounts = {} as OpeningAmounts;
  for (const f of OPENING_FIELDS) {
    const raw = String(formData.get(f.key) ?? "").replace(/[,\s]/g, "");
    const value = raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(value) || value < 0) {
      redirect(flashError("/finance/setup", `${f.label}: enter an amount of 0 or more.`));
    }
    amounts[f.key] = value;
  }

  const result = await prisma.$transaction((tx) =>
    saveOpeningBalances(tx, { orgId, userId: user.id, date, amounts }),
  );

  if (result.changed > 0) {
    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "Organization",
      entityId: orgId,
      action: "OPENING_BALANCES_SAVED",
      summary: `Starting position for ${eatDateKey(date, zone)}: ${OPENING_FIELDS.map((f) => `${f.label} ${amounts[f.key]}`).join(", ")}`,
    });
  }
  revalidatePath("/finance");
  revalidatePath("/finance/setup");
  redirect(flash("/finance/setup", result.changed > 0 ? "Starting position saved" : "Nothing changed"));
}

export default async function FinanceSetupPage() {
  const { user } = await requireOrgSession();
  await assertModule(user.orgId, "INVOICING");
  if (!user.orgId) redirect("/dashboard");
  if (!pageAdmits("/finance/setup", user)) redirect("/finance");
  const orgId = user.orgId;

  const [position, stockSuggestion, org, zone] = await Promise.all([
    loadOpeningBalances(prisma, orgId),
    suggestStockValue(prisma, orgId),
    prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } }),
    loadOrgZone(orgId),
  ]);
  const currency = org?.baseCurrency ?? "UGX";
  const defaults: OpeningAmounts = position.entered
    ? position.amounts
    : { ...position.amounts, stock: stockSuggestion };
  const dateValue = eatDateKey(position.date ?? new Date(), zone);
  const owned = defaults.till + defaults.mobile + defaults.bank + defaults.stock;
  const equity = owned - defaults.loan;

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      <div className={cardClass}>
        <p className={cardHead}>Set up your books</p>
        <div className="space-y-2 px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
          <p>
            The books only record money when it moves. Tell them where the business stood on the day you start, and
            every payment after that builds on it. You can come back and correct these figures at any time.
          </p>
          <p>
            Do not include money customers owe you or money you owe suppliers. Those are counted when they are paid, and
            stay on <Link href="/finance/reports/aged-receivables" className="text-[var(--accent)] hover:underline">Aged receivables</Link>{" "}
            and Payables until then.
          </p>
          {position.entered ? (
            <p className="font-semibold text-[var(--ink)]">
              Entered for {formatEATDate(position.date!)}. Business worth at the start: {formatMoney(equity, currency)}.
            </p>
          ) : null}
        </div>
      </div>

      <form action={saveStartingPosition} className={cardClass}>
        <p className={cardHead}>Where the business stood</p>
        <div className="grid gap-4 px-4 py-4 sm:grid-cols-2">
          <div className="sm:col-span-2 sm:max-w-xs">
            <label htmlFor="date" className="mb-1 block text-[0.75rem] font-bold text-[var(--ink-muted)]">On this date</label>
            <input id="date" name="date" type="date" required defaultValue={dateValue} max={eatDateKey(new Date(), zone)} className={inputClass} />
          </div>
          {OPENING_FIELDS.map((f) => (
            <div key={f.key}>
              <label htmlFor={f.key} className="mb-1 block text-[0.75rem] font-bold text-[var(--ink-muted)]">
                {f.label} ({currency})
              </label>
              <input
                id={f.key}
                name={f.key}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                defaultValue={defaults[f.key] ? String(defaults[f.key]) : "0"}
                className={inputClass}
              />
              <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">
                {HINTS[f.key]}
                {f.key === "stock" && !position.entered && stockSuggestion > 0
                  ? ` Suggested from your stock items: ${formatMoney(stockSuggestion, currency)}.`
                  : null}
              </p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] px-4 py-3">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">
            What the business owns less what it owes is recorded as Owner&apos;s Equity.
          </p>
          <SubmitButton pendingLabel="Saving">Save starting position</SubmitButton>
        </div>
      </form>
    </section>
  );
}
