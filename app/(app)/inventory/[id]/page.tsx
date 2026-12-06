// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { DataTable } from "@/components/ui/DataTable";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { formatMoney } from "@/lib/currency";
import { formatEATDateTime } from "@/lib/date-eat";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { requireModule, OrgModule } from "@/lib/module-access";
import { can } from "@/lib/permissions";
import { adjustStockAction, updatePartAction, togglePartActiveAction } from "../actions";
import { FormField, FormRow, FormSelect, FormTextarea } from "@/components/ui/form-field";
import { StockAdjustModal } from "@/components/inventory/StockAdjustModal";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { OverflowDangerAction } from "@/components/shared/OverflowDangerAction";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
export default async function PartDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModule(OrgModule.INVENTORY);
  const { user, orgId } = await requireOrgSession();
  if (!["ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "TECHNICIAN_INTERNAL"].includes(user.role)) {
    redirect("/dashboard");
  }

  const { id: ref } = await params;
  const id = await recordId("part", ref, orgId);
  const sp = ((await searchParams?.catch(() => ({}))) ?? {}) as Record<string, string | string[] | undefined>;
  const error = typeof sp.error === "string" ? sp.error : null;
  const canManage = can.manageInventory(user);
  // Buying cost and stock value are for managers and finance, not the bench.
  const canSeeCost = canManage || can.viewFinancials(user);
  // Read-first: details show as a clean summary; ?edit=1 opens the edit form.
  const editMode = canManage && sp.edit === "1";

  const [part, transactions] = await Promise.all([
    prisma.part.findFirst({
      where: { id, orgId },
      select: {
        id: true, sku: true, name: true, manufacturer: true,
        unitCost: true, qtyOnHand: true, qtyReserved: true,
        reorderLevel: true, isActive: true, createdAt: true,
        sellingPrice: true, category: true, description: true, shortDescription: true,
        taxable: true, taxRate: true,
        reservations: {
          where: { status: "RESERVED" },
          select: {
            id: true, quantity: true, reservedAt: true,
            job: { select: { id: true, jobNumber: true, device: { select: { brand: true, model: true } } } },
          },
          orderBy: { reservedAt: "desc" },
          take: 10,
        },
      },
    }),
    prisma.partStockTransaction.findMany({
      where: { partId: id, part: { orgId } },
      include: { createdBy: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  if (!part) {
    notFound();
  }

  const available = part.qtyOnHand - part.qtyReserved;
  const stockValue = (part.unitCost ?? 0) * part.qtyOnHand;
  const isLow = part.reorderLevel > 0 && part.qtyOnHand <= part.reorderLevel;
  const isOut = part.qtyOnHand === 0;

  // One strip of figures, read left to right. A number is red only when it
  // is the problem; what to do about it is said once, in words, under them.
  const figures: Array<{ key: string; label: string; value: string | number; alarm?: boolean }> = [
    { key: "onhand", label: "On hand", value: part.qtyOnHand, alarm: isOut },
    { key: "reserved", label: "Reserved for jobs", value: part.qtyReserved },
    { key: "available", label: "Free to use", value: available, alarm: available <= 0 },
    ...(canSeeCost ? [{ key: "value", label: "Stock value", value: formatMoney(stockValue) }] : []),
  ];
  const stockNote = !part.isActive
    ? "This item is switched off. It is not offered when selling or adding parts to a job."
    : isOut
      ? "None left."
      : isLow
        ? `At or below the reorder point of ${part.reorderLevel}.`
        : available <= 0
          ? "All of it is reserved for jobs."
          : null;

  // A count correction used to be saved without its direction; its note
  // ("118 \u2192 37") still says which way it went.
  const signed = (t: (typeof transactions)[number]) => {
    if (t.type === "IN") return Math.abs(t.quantity);
    if (t.type === "OUT") return -Math.abs(t.quantity);
    const note = /(\d+)\s*\u2192\s*(\d+)/.exec(t.reason ?? "");
    return note ? Number(note[2]) - Number(note[1]) : t.quantity;
  };
  // What was left after each movement, walking back from today's count.
  const bals: number[] = [];
  for (let i = 0, left = part.qtyOnHand; i < transactions.length; i++) {
    bals.push(left);
    left -= signed(transactions[i]);
  }
  const txnsDisplay = transactions.map((t, i) => ({ ...t, change: signed(t), balance: bals[i] }));


  return (
    <div className="space-y-5">
      <RecordAddress kind="part" id={id} orgId={orgId} />
      <FormErrorBanner message={error ?? undefined} />

      {/* ── Header ── */}
      <RecordActionBar
        backHref="/inventory"
        title={part.name}
        status={
          !part.isActive ? { label: "Inactive", tone: "neutral" }
            : isOut ? { label: "Out of stock", tone: "danger" }
              : isLow ? { label: "Low stock", tone: "warning" }
                : { label: "In stock", tone: "success" }
        }
        primary={canManage ? <StockAdjustModal partId={part.id} currentQty={part.qtyOnHand} action={adjustStockAction} defaultOpen={sp.adjust === "1"} /> : undefined}
        secondary={
          canManage ? (
            <div className="flex items-center gap-2">
              {part.isActive ? (
                <Link href={`/inventory/purchase-requests/new?item=${part.id}`} className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-[0.75rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">
                  Order more
                </Link>
              ) : null}
              {!editMode ? (
                <Link href={`/inventory/${linkRef(part.sku, part.id)}?edit=1`} className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-[0.75rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">
                  Edit
                </Link>
              ) : null}
              {!part.isActive ? (
                <form action={togglePartActiveAction}>
                  <input type="hidden" name="partId" value={part.id} />
                  <input type="hidden" name="next" value="1" />
                  <SubmitButton bare className="rounded-lg border border-emerald-400/40 px-3 py-1.5 text-[0.75rem] font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/8">
                    Reactivate
                  </SubmitButton>
                </form>
              ) : null}
            </div>
          ) : undefined
        }
        overflow={canManage && part.isActive ? (
          <OverflowDangerAction
            label="Deactivate item"
            action={togglePartActiveAction}
            fields={{ partId: part.id, next: "0" }}
            confirm={{ title: "Deactivate this item?", description: "It stops appearing when selling or adding parts to a job. Its history is kept and you can reactivate it later.", confirmLabel: "Deactivate" }}
          />
        ) : undefined}
      />
      {/* ── Stock: the figures, then what to do about them ── */}
      <section className="dc-card overflow-hidden" aria-label="Stock">
        <dl className={`grid grid-cols-2 ${figures.length === 4 ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
          {figures.map((f, i) => (
            <div
              key={f.key}
              className={`px-5 py-4 ${i % 2 === 1 ? "border-l border-[var(--line)]" : ""} ${i >= 2 ? "border-t border-[var(--line)] sm:border-t-0" : ""} ${i > 0 ? "sm:border-l sm:border-[var(--line)]" : ""}`}
            >
              <dt className="text-[0.75rem] font-medium text-[var(--ink-muted)]">{f.label}</dt>
              <dd className={`mt-1 text-2xl font-bold leading-none tabular-nums ${f.alarm ? "text-[var(--dc-crit)]" : "text-[var(--ink)]"}`}>{f.value}</dd>
            </div>
          ))}
        </dl>
        {stockNote ? (
          <div className="border-t border-[var(--line)] bg-[var(--panel-strong)]/50 px-5 py-2.5">
            <p className="text-[0.8125rem] font-medium text-[var(--ink)]">{stockNote}</p>
          </div>
        ) : null}
      </section>

      {/* ── About the item ── */}
      <section className="dc-card overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-5 py-2.5">
          <h2 className="text-[0.8125rem] font-bold text-[var(--ink)]">About this item</h2>
          <span className="mono text-[0.75rem] text-[var(--ink-muted)]">{part.sku}</span>
        </div>
        <div className={editMode ? "max-w-2xl" : undefined}>
            {editMode ? (
              <form action={updatePartAction} className="space-y-4 p-4">
                <input type="hidden" name="partId" value={part.id} />

                <FormField label="Name" name="name" defaultValue={part.name} required />
                <FormRow>
                  <FormField label="Selling price" name="sellingPrice" defaultValue={String(part.sellingPrice ?? "")} inputMode="decimal" />
                  <FormField label="Cost each" name="unitCost" defaultValue={String(part.unitCost ?? "")} inputMode="decimal" />
                </FormRow>
                <FormField label="Order more when it falls to" name="reorderLevel" defaultValue={String(part.reorderLevel)} inputMode="numeric" />

                <details className="rounded-lg border border-[var(--line)]" open={Boolean(error)}>
                  <summary className="cursor-pointer px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)]">More: maker, category, tax, description</summary>
                  <div className="space-y-3 border-t border-[var(--line)] p-3">
                    <FormRow>
                      <FormField label="Maker" name="manufacturer" defaultValue={part.manufacturer ?? ""} />
                      <FormField label="Category" name="category" defaultValue={part.category ?? ""} />
                    </FormRow>
                    <FormRow>
                      <FormSelect label="Charge tax on it" name="taxable" defaultValue={part.taxable ? "true" : "false"}>
                        <option value="true">Yes</option>
                        <option value="false">No</option>
                      </FormSelect>
                      <FormField label="Tax rate %" name="taxRate" defaultValue={String(part.taxRate ?? "")} inputMode="decimal" />
                    </FormRow>
                    <FormField label="One line shown in lists" name="shortDescription" defaultValue={part.shortDescription ?? ""} />
                    <FormTextarea label="Description" name="description" defaultValue={part.description ?? ""} rows={2} />
                  </div>
                </details>

                <div className="flex gap-2 pt-1">
                  <SubmitButton bare className="btn-premium flex-1 rounded-lg px-4 py-2 text-sm font-semibold">Save</SubmitButton>
                  <Link href={`/inventory/${linkRef(part.sku, part.id)}`} className="rounded-lg border border-[var(--line)] px-4 py-2 text-sm font-semibold text-[var(--ink-muted)] transition hover:text-[var(--ink)]">Cancel</Link>
                </div>
              </form>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-3 lg:grid-cols-6">
                  {[
                    ["Maker",         part.manufacturer || "—"],
                    ["Category",      part.category || "—"],
                    ...(canSeeCost ? [["Cost each", part.unitCost != null ? formatMoney(part.unitCost) : "—"]] : []),
                    ["Selling price", part.sellingPrice != null ? formatMoney(part.sellingPrice) : "—"],
                    ["Tax",           part.taxable ? `VAT ${part.taxRate ?? 0}%` : "Not taxed"],
                    ["Reorder point", String(part.reorderLevel)],
                  ].map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-[0.75rem] text-[var(--ink-muted)]">{label}</dt>
                      <dd className="mt-0.5 text-[0.8125rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{value}</dd>
                    </div>
                  ))}
                </dl>
                {part.description ? (
                  <div className="border-t border-[var(--line)] px-5 py-3">
                    <p className="mb-1 text-[0.75rem] text-[var(--ink-muted)]">Description</p>
                    <p className="text-[0.8125rem] text-[var(--ink)]">{part.description}</p>
                  </div>
                ) : null}
              </>
            )}
        </div>
      </section>

          {/* Reservations */}
          {part.reservations.length > 0 && (
            <div className="dc-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-2.5">
                <h2 className="text-[0.8125rem] font-bold text-[var(--ink)]">Reserved for jobs</h2>
                <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[0.6875rem] font-bold text-amber-700">
                  {part.reservations.length}
                </span>
              </div>
              <ul className="divide-y divide-[var(--line)]">
                {part.reservations.map((res) => (
                  <li key={res.id} className="flex items-center justify-between gap-2 px-5 py-2.5">
                    <div className="min-w-0">
                      {res.job ? (
                        <Link href={`/jobs/${linkRef(res.job.jobNumber, res.job.id)}`} className="text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">
                          {res.job.jobNumber ?? `#${res.job.id.slice(-6)}`}
                        </Link>
                      ) : (
                        <p className="text-[0.8125rem] text-[var(--ink-muted)]">Job removed</p>
                      )}
                      {res.job?.device && (
                        <p className="truncate text-[0.6875rem] text-[var(--ink-muted)]">
                          {res.job.device.brand} {res.job.device.model}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-0.5 text-[0.75rem] font-bold text-amber-700">
                      ×{res.quantity}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}


      {/* ── What went in and out ── */}
      <section className="dc-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-2.5">
          <h2 className="text-[0.8125rem] font-bold text-[var(--ink)]">Stock movements</h2>
          <p className="text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
            {transactions.length === 50 ? "Latest 50" : `${transactions.length} ${transactions.length === 1 ? "entry" : "entries"}`}
          </p>
        </div>
            <DataTable
              frameless
              rows={txnsDisplay}
              getRowKey={(txn) => txn.id}
              empty="No movements recorded yet."
              // Phone: two lines a movement, so a screen holds many.
              renderMobileCard={(txn) => (
                <div className="px-4 py-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className={`text-[0.9375rem] font-semibold tabular-nums ${txn.change >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-[var(--dc-crit)]"}`}>
                      {txn.change >= 0 ? "+" : "\u2212"}{Math.abs(txn.change)}{" "}
                      <span className="text-[0.75rem] font-normal text-[var(--ink-muted)]">{txn.type === "IN" ? "in" : txn.type === "OUT" ? "out" : "count corrected"}</span>
                    </p>
                    <p className="shrink-0 text-[0.8125rem] tabular-nums text-[var(--ink)]">{txn.balance} left</p>
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                    {formatEATDateTime(txn.createdAt)}{txn.createdBy?.name ? `, ${txn.createdBy.name}` : ""}
                    {txn.reason ? <span className="block">{txn.reason}</span> : null}
                  </p>
                </div>
              )}
              columns={[
                {
                  key: "date",
                  header: "When",
                  className: "tabular-nums text-[var(--ink)] whitespace-nowrap",
                  cell: (txn) => formatEATDateTime(txn.createdAt),
                },
                {
                  key: "change",
                  header: "Change",
                  className: "whitespace-nowrap font-semibold tabular-nums",
                  cell: (txn) => {
                    const up = txn.change >= 0;
                    return (
                      <span className={up ? "text-emerald-700 dark:text-emerald-400" : "text-[var(--dc-crit)]"}>
                        {up ? "+" : "\u2212"}{Math.abs(txn.change)}{" "}
                        <span className="font-normal text-[var(--ink-muted)]">{txn.type === "IN" ? "in" : txn.type === "OUT" ? "out" : "count corrected"}</span>
                      </span>
                    );
                  },
                },
                {
                  key: "balance",
                  header: "Left after",
                  align: "right",
                  className: "font-semibold tabular-nums text-[var(--ink)] whitespace-nowrap",
                  cell: (txn) => txn.balance,
                },
                {
                  key: "reference",
                  header: "Why",
                  className: "hidden text-[var(--ink-muted)] sm:table-cell",
                  headerClassName: "hidden sm:table-cell",
                  cell: (txn) => txn.reason ?? <span className="text-[var(--ink-muted)]/30">—</span>,
                },
                {
                  key: "handler",
                  header: "By",
                  className: "text-[var(--ink-muted)] whitespace-nowrap",
                  cell: (txn) => txn.createdBy?.name ?? <span className="text-[var(--ink-muted)]/30">—</span>,
                },
              ]}
            />
      </section>
    </div>
  );
}
