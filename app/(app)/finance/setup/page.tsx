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
import { BooksClosedError } from "@/lib/accounting/period-lock";
import { eatDateKey, eatDayEnd, eatDayStart, formatEATDate } from "@/lib/date-eat";
import { loadOrgZone } from "@/lib/org-zone";
import { formatMoney } from "@/lib/currency";
import { flash, flashError } from "@/lib/flash";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { stockBooksStartChoices } from "@/lib/accounting/stock-books";

export const dynamic = "force-dynamic";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const inputClass =
  "h-10 w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-[0.875rem] tabular-nums outline-none transition focus:border-[var(--accent)]/60 focus:ring-1 focus:ring-[var(--accent)]/14";

const HINTS: Record<string, string> = {
  till: "Count the notes and coins in the till.",
  mobile: "The balance on the business mobile money line.",
  bank: "The balance on your bank statement or app.",
  loan: "What is left to repay.",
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

  // Once the stock books have started, stock in the books follows bills and
  // sales (ADR-014): a starting figure changed now would count it twice.
  const stockBooks = await prisma.organization.findUnique({ where: { id: orgId }, select: { stockBooksFrom: true } });
  if (stockBooks?.stockBooksFrom && stockBooks.stockBooksFrom.getTime() <= Date.now()) {
    const current = await loadOpeningBalances(prisma, orgId);
    if (current.amounts.stock !== amounts.stock) {
      redirect(flashError("/finance/setup", "Stock is kept by supplier bills and sales now, so its starting figure stays as it is."));
    }
  }

  const result = await prisma
    .$transaction((tx) => saveOpeningBalances(tx, { orgId, userId: user.id, date, amounts }))
    .catch((error) => {
      if (error instanceof BooksClosedError) redirect(flashError("/finance/setup", error.message));
      throw error;
    });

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

/**
 * Close the books up to a day, or reopen them (owner, 2026-12-20). Once closed,
 * nothing posts, reverses or voids on or before that day: corrections land in
 * an open month instead, so figures already reported stay as they were.
 */
async function saveBooksLock(formData: FormData) {
  "use server";
  const { user, org } = await requireOrgSession();
  await assertModule(user.orgId, "INVOICING");
  if (!user.orgId) redirect("/dashboard");
  if (!canAccessAccountantFinance(user.role)) redirect("/finance");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  const orgId = user.orgId;
  const zone = await loadOrgZone(orgId);

  const reopen = formData.get("reopen") === "1";
  const key = String(formData.get("lockedThrough") ?? "").trim();
  let lockedThrough: Date | null = null;
  if (!reopen) {
    lockedThrough = eatDayEnd(key, zone);
    if (!lockedThrough) redirect(flashError("/finance/setup", "Choose the last day to close."));
    if (key >= eatDateKey(new Date(), zone)) redirect(flashError("/finance/setup", "You can close the books up to yesterday at the latest."));
  }

  await prisma.organization.update({ where: { id: orgId }, data: { booksLockedThrough: lockedThrough } });
  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "Organization",
    entityId: orgId,
    action: lockedThrough ? "BOOKS_CLOSED" : "BOOKS_REOPENED",
    summary: lockedThrough ? `Books closed up to ${key}` : "Books reopened",
  });
  revalidatePath("/finance/setup");
  redirect(flash("/finance/setup", lockedThrough ? `Books closed up to ${formatEATDate(lockedThrough)}` : "Books reopened"));
}

/**
 * Choose the day stock, money owed to suppliers and purchase VAT start in the
 * books (ADR-014), or call it off before it comes. Once started it stays.
 */
async function saveStockBooksStart(formData: FormData) {
  "use server";
  const { user, org } = await requireOrgSession();
  await assertModule(user.orgId, "INVOICING");
  if (!user.orgId) redirect("/dashboard");
  if (!canAccessAccountantFinance(user.role)) redirect("/finance");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  const orgId = user.orgId;
  const zone = await loadOrgZone(orgId);

  const current = await prisma.organization.findUnique({ where: { id: orgId }, select: { stockBooksFrom: true } });
  if (current?.stockBooksFrom && current.stockBooksFrom.getTime() <= Date.now()) {
    redirect(flashError("/finance/setup", "Stock books have already started."));
  }
  const off = formData.get("off") === "1";
  const key = String(formData.get("stockBooksFrom") ?? "");
  const choice = stockBooksStartChoices(new Date(), zone).find((c) => c.key === key);
  if (!off && !choice) redirect(flashError("/finance/setup", "Choose the month to start."));
  const from = off ? null : choice!.at;

  // Only while it has not started: a start that came in between is kept.
  const changed = await prisma.organization.updateMany({
    where: { id: orgId, OR: [{ stockBooksFrom: null }, { stockBooksFrom: { gt: new Date() } }] },
    data: { stockBooksFrom: from, stockBooksOpenedAt: null },
  });
  if (changed.count === 0) redirect(flashError("/finance/setup", "Stock books have already started."));
  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "Organization",
    entityId: orgId,
    action: from ? "STOCK_BOOKS_START_SET" : "STOCK_BOOKS_START_CLEARED",
    summary: from ? `Stock books start on ${key}` : "Stock books start called off",
  });
  revalidatePath("/finance/setup");
  redirect(flash("/finance/setup", from ? `Stock books start on ${formatEATDate(from)}` : "Stock books will not start"));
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
    prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true, booksLockedThrough: true, stockBooksFrom: true } }),
    loadOrgZone(orgId),
  ]);
  const currency = org?.baseCurrency ?? "UGX";
  const lockedThrough = org?.booksLockedThrough ?? null;
  const stockBooksFrom = org?.stockBooksFrom ?? null;
  const stockBooksStarted = stockBooksFrom !== null && stockBooksFrom.getTime() <= Date.now();
  const startChoices = stockBooksStartChoices(new Date(), zone);
  const chosenKey = stockBooksFrom ? eatDateKey(stockBooksFrom, zone) : startChoices[0].key;
  const yesterdayKey = eatDateKey(new Date(Date.now() - 24 * 60 * 60 * 1000), zone);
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
          <p>Enter what the business had on the day you start. You can correct it at any time.</p>
          <p>
            Leave out money customers owe you and money you owe suppliers. See <Link href="/finance/reports/aged-receivables" className="text-[var(--accent)] hover:underline">Aged receivables</Link>{" "}
            and Payables.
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
                {HINTS[f.key] ?? null}
                {f.key === "stock" && !position.entered && stockSuggestion > 0
                  ? `Suggested from your stock items: ${formatMoney(stockSuggestion, currency)}.`
                  : null}
              </p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--line)] px-4 py-3">
          <SubmitButton pendingLabel="Saving">Save starting position</SubmitButton>
        </div>
      </form>

      <form action={saveStockBooksStart} className={cardClass}>
        <p className={cardHead}>Stock and supplier bills in the books</p>
        <div className="space-y-3 px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
          {stockBooksStarted ? (
            <p className="font-semibold text-[var(--ink)]">Kept since {formatEATDate(stockBooksFrom!)}.</p>
          ) : (
            <>
              <p>Stock, money owed to suppliers and VAT on purchases, kept by bills and sales.</p>
              <p>Record supplier payments first: unpaid bills count as owed.</p>
              {stockBooksFrom ? (
                <p className="font-semibold text-[var(--ink)]">Starts on {formatEATDate(stockBooksFrom)}.</p>
              ) : null}
              <div className="sm:max-w-xs">
                <label htmlFor="stockBooksFrom" className="mb-1 block text-[0.75rem] font-bold text-[var(--ink-muted)]">Start on</label>
                <select id="stockBooksFrom" name="stockBooksFrom" defaultValue={chosenKey} className={inputClass}>
                  {startChoices.map((c) => (
                    <option key={c.key} value={c.key}>{formatEATDate(c.at)}</option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>
        {stockBooksStarted ? null : (
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--line)] px-4 py-3">
            {stockBooksFrom ? (
              <SubmitButton variant="secondary" name="off" value="1" formNoValidate pendingLabel="Saving">
                Don&apos;t start
              </SubmitButton>
            ) : null}
            <SubmitButton pendingLabel="Saving">{stockBooksFrom ? "Change start" : "Start"}</SubmitButton>
          </div>
        )}
      </form>

      <form action={saveBooksLock} className={cardClass}>
        <p className={cardHead}>Close the books</p>
        <div className="space-y-3 px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
          <p>
            Once a month is reported or handed to your accountant, close it. Nothing can then be added, changed or deleted in it:
            payments, expenses and corrections dated in it are refused, and a deletion is booked on the day it is made.
          </p>
          {lockedThrough ? (
            <p className="font-semibold text-[var(--ink)]">Closed up to {formatEATDate(lockedThrough)}.</p>
          ) : (
            <p className="font-semibold text-[var(--ink)]">Nothing is closed yet.</p>
          )}
          <div className="sm:max-w-xs">
            <label htmlFor="lockedThrough" className="mb-1 block text-[0.75rem] font-bold text-[var(--ink-muted)]">Close up to and including</label>
            <input
              id="lockedThrough"
              name="lockedThrough"
              type="date"
              defaultValue={lockedThrough ? eatDateKey(lockedThrough, zone) : ""}
              max={yesterdayKey}
              className={inputClass}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--line)] px-4 py-3">
          {lockedThrough ? (
            <SubmitButton variant="secondary" name="reopen" value="1" formNoValidate pendingLabel="Saving">
              Reopen the books
            </SubmitButton>
          ) : null}
          <SubmitButton pendingLabel="Saving">Close the books</SubmitButton>
        </div>
      </form>
    </section>
  );
}
