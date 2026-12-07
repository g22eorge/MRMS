// Reads the live session and org-scoped rows, so it is never prerendered.
export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { DataTable } from "@/components/ui/DataTable";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { SUPPORTED_CURRENCIES, currencyLabel, formatMoney } from "@/lib/currency";
import { getReferenceRate } from "@/lib/currency/reference-rate";
import {
  countMoneyRecords,
  listRecordsNeedingRate,
  rateRecordKindLabel,
  saveCurrencySettings,
  setMissingRate,
  type RecordNeedingRate,
} from "@/lib/currency/settings";
import { formatEATDate } from "@/lib/date-eat";
import { flash, flashError } from "@/lib/flash";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { prisma } from "@/lib/prisma";

const PATH = "/settings/currencies";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";

async function saveCurrenciesAction(formData: FormData) {
  "use server";
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") redirect("/settings");
  // Read-only, suspended and impersonated sessions change nothing (lib/session.ts).
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const result = await saveCurrencySettings(prisma, {
    orgId,
    actorUserId: user.id,
    // A locked home currency posts no field of its own.
    baseCurrency: String(formData.get("baseCurrency") ?? org.baseCurrency),
    supportedCurrencies: formData.getAll("supported").map(String),
  });
  if (result.status !== "SAVED") redirect(flashError(PATH, result.message));

  revalidatePath("/", "layout");
  redirect(flash(PATH, result.changed ? "Currencies saved" : "Nothing to change"));
}

async function setRateAction(formData: FormData) {
  "use server";
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") redirect("/settings");
  // Read-only, suspended and impersonated sessions change nothing (lib/session.ts).
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const result = await setMissingRate(prisma, {
    orgId,
    actorUserId: user.id,
    baseCurrency: org.baseCurrency,
    kind: String(formData.get("kind") ?? ""),
    id: String(formData.get("id") ?? ""),
    rate: formData.get("rate"),
  });
  if (result.status === "INVALID") redirect(flashError(PATH, result.message));
  if (result.status === "NOT_FOUND") redirect(flashError(PATH, "That record already has a rate, or is no longer there."));

  revalidatePath("/", "layout");
  redirect(flash(PATH, `${result.name} now has its exchange rate`));
}

export default async function CurrenciesPage() {
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") redirect("/settings");
  // Read-only, suspended and impersonated sessions change nothing (lib/session.ts).
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const home = org.baseCurrency;
  const inUse = new Set<string>(org.supportedCurrencies);

  const [moneyRecords, needing] = await Promise.all([
    countMoneyRecords(prisma, orgId),
    listRecordsNeedingRate(prisma, orgId, home),
  ]);
  const homeLocked = moneyRecords > 0;

  // The published rate for each currency in the list, as a guide only. Read
  // from what the daily job stored; nothing is fetched while the page loads.
  const guide = new Map<string, number>();
  await Promise.all(
    [...new Set(needing.records.map((r) => r.currency))].map(async (code) => {
      const ref = await getReferenceRate(code, home);
      if (ref && !ref.stale) guide.set(code, ref.rate);
    }),
  );

  const rateForm = (row: RecordNeedingRate, idPrefix: string) => {
    const inputId = `${idPrefix}-${row.kind}-${row.id}`;
    const published = guide.get(row.currency);
    return (
      <form action={setRateAction} className="flex flex-col gap-1">
        <input type="hidden" name="kind" value={row.kind} />
        <input type="hidden" name="id" value={row.id} />
        <label htmlFor={inputId} className="text-[0.75rem] text-[var(--ink-muted)]">
          {home} for 1 {row.currency}
        </label>
        <div className="flex items-center gap-2">
          <input id={inputId} name="rate" required inputMode="decimal" autoComplete="off" className={`${field} w-28 tabular-nums`} />
          <SubmitButton size="sm" variant="secondary" pendingLabel="Saving">Save rate</SubmitButton>
        </div>
        {published ? (
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Published rate today is about {published.toLocaleString("en-US", { maximumFractionDigits: 2 })}</p>
        ) : null}
      </form>
    );
  };

  const recordName = (row: RecordNeedingRate) =>
    row.href ? (
      <Link href={row.href} className="font-semibold text-[var(--ink)] hover:underline [overflow-wrap:anywhere]">{row.name}</Link>
    ) : (
      <span className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{row.name}</span>
    );

  return (
    <section className="max-w-3xl space-y-4">
      <form action={saveCurrenciesAction} className="space-y-4">
        <div className={cardClass}>
          <p className={cardHead}>Home currency</p>
          <div className="space-y-2 px-4 py-3">
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">
              Your books, totals and reports are kept in this currency.
            </p>
            {homeLocked ? (
              <>
                <p className="text-[0.9375rem] font-semibold text-[var(--ink)]">{currencyLabel(home)}</p>
                <p className="text-[0.8125rem] text-[var(--ink-muted)]">
                  You cannot change this now that invoices, sales, payments or expenses exist. Ask the
                  platform owner if it must change.
                </p>
              </>
            ) : (
              <>
                <label htmlFor="baseCurrency" className="block text-[0.8125rem] font-medium text-[var(--ink)]">Home currency</label>
                <select id="baseCurrency" name="baseCurrency" defaultValue={home} className={`${field} max-w-xs`}>
                  {SUPPORTED_CURRENCIES.map((code) => (
                    <option key={code} value={code}>{currencyLabel(code)}</option>
                  ))}
                </select>
                <p className="text-[0.8125rem] text-[var(--ink-muted)]">
                  Choose it before you start. After the first invoice, sale, payment or expense you cannot change it
                  yourself, and the platform owner can only while no money has been recorded.
                  Prices already typed in keep their numbers and are read in the new currency.
                </p>
              </>
            )}
          </div>
        </div>

        <div className={cardClass}>
          <p className={cardHead}>Other currencies you use</p>
          <div className="space-y-3 px-4 py-3">
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">
              These are offered when you make a quotation, an invoice, a supplier bill or an expense. Each one asks for the exchange rate on the day.
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {SUPPORTED_CURRENCIES.filter((code) => !homeLocked || code !== home).map((code) => (
                <label key={code} className="flex items-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]">
                  <input type="checkbox" name="supported" value={code} defaultChecked={inUse.has(code) && code !== home} />
                  {currencyLabel(code)}
                </label>
              ))}
            </div>
          </div>
        </div>

        <SubmitButton pendingLabel="Saving">Save currencies</SubmitButton>
      </form>

      <div className={cardClass}>
        <p className={cardHead}>Records that need an exchange rate</p>
        {needing.total === 0 ? (
          <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
            None. Every record in another currency has its rate.
          </p>
        ) : (
          <>
            <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
              {needing.total === 1 ? "1 record is" : `${needing.total.toLocaleString()} records are`} in another currency with no rate, so{" "}
              {needing.total === 1 ? "it counts" : "they count"} as zero in your totals and reports. Type the rate that applied on the day.
              {needing.total > needing.records.length ? ` Showing the newest ${needing.records.length}.` : ""}
            </p>
            <DataTable
              frameless
              rows={needing.records}
              getRowKey={(row) => `${row.kind}-${row.id}`}
              columns={[
                {
                  key: "record",
                  header: "Record",
                  cell: (row) => (
                    <div className="min-w-0">
                      {recordName(row)}
                      <p className="text-[0.75rem] text-[var(--ink-muted)]">{rateRecordKindLabel(row.kind)}, {formatEATDate(row.date)}</p>
                    </div>
                  ),
                },
                {
                  key: "amount",
                  header: "Amount",
                  align: "right",
                  className: "whitespace-nowrap tabular-nums text-[var(--ink)]",
                  cell: (row) => formatMoney(row.amount, row.currency),
                },
                {
                  key: "rate",
                  header: "Exchange rate",
                  cell: (row) => rateForm(row, "rate"),
                },
              ]}
              renderMobileCard={(row) => (
                <div className="space-y-2 px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="min-w-0">{recordName(row)}</div>
                    <p className="shrink-0 font-bold tabular-nums text-[var(--ink)]">{formatMoney(row.amount, row.currency)}</p>
                  </div>
                  <p className="text-[0.75rem] text-[var(--ink-muted)]">{rateRecordKindLabel(row.kind)}, {formatEATDate(row.date)}</p>
                  {rateForm(row, "rate-phone")}
                </div>
              )}
            />
          </>
        )}
      </div>
    </section>
  );
}
