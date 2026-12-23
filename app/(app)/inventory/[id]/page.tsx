// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { movementHref } from "@/lib/inventory/doc-lines";
import { notFound, redirect } from "next/navigation";

import { DataTable } from "@/components/ui/DataTable";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import { formatMoney } from "@/lib/currency";
import { formatEATDateTime } from "@/lib/date-eat";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { requireModule, OrgModule } from "@/lib/module-access";
import { can } from "@/lib/permissions";
import { addVariantsAction, adjustStockAction, forgetSerialAction, recordSerialsAction, updatePartAction, togglePartActiveAction, writeOffSerialAction } from "../actions";
import { CodeInput } from "@/components/inventory/CodeInput";
import { ItemSellingFields } from "@/components/inventory/ItemSellingFields";
import { ItemSerialsCard } from "@/components/inventory/ItemSerialsCard";
import { PrintLabelsModal } from "@/components/inventory/PrintLabelsModal";
import { AddVariantsModal } from "@/components/inventory/AddVariantsModal";
import { loadVariants } from "@/lib/inventory/item-group";
import { loadSerials } from "@/lib/inventory/serial-list";
import { FormField, formFieldClasses, FormRow, FormSelect, FormTextarea } from "@/components/ui/form-field";
import { StockAdjustModal } from "@/components/inventory/StockAdjustModal";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { OverflowDangerAction } from "@/components/shared/OverflowDangerAction";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { shownDeviceName } from "@/lib/jobs/device-name";
const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
// The ! sizes beat the page-wide button size, so it matches the Edit link beside it.
const quietButton = "rounded-lg border border-[var(--line)] !px-3 !py-1.5 !text-[0.75rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";
const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

export default async function PartDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModule(OrgModule.INVENTORY);
  const { user, orgId, org } = await requireOrgSession();
  // The business's own currency, not a fixed one.
  const homeCurrency = org.baseCurrency;
  if (!["ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "TECHNICIAN_INTERNAL"].includes(user.role)) {
    redirect("/dashboard");
  }

  const { id: ref } = await params;
  const id = await recordId("part", ref, orgId);
  const sp = ((await searchParams?.catch(() => ({}))) ?? {}) as Record<string, string | string[] | undefined>;
  const error = typeof sp.error === "string" ? sp.error : null;
  const canManage = can.manageInventory(user);
  // Buying cost and stock value are for managers and finance, not the bench.
  const canSeeCost = can.viewCosts(user) && (canManage || can.viewFinancials(user));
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
        barcode: true, trackSerials: true, packName: true, packSize: true, packBarcode: true,
        wholesalePrice: true, wholesaleMinQty: true,
        groupId: true, variantLabel: true, group: { select: { name: true, optionNames: true } },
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

  const serials = part.trackSerials ? await loadSerials(prisma, { orgId, partId: id, viewer: user, seeClients: can.viewClientInfo(user) }) : null;
  const variants = part.groupId ? await loadVariants(prisma, orgId, part.groupId) : [];
  const available = part.qtyOnHand - part.qtyReserved;
  const stockValue = (part.unitCost ?? 0) * part.qtyOnHand;
  const isLow = part.reorderLevel > 0 && part.qtyOnHand <= part.reorderLevel;
  const isOut = part.qtyOnHand === 0;

  // The chip already says switched off, out or low; this line is only for stock all kept for jobs.
  const stockNote = part.isActive && !isOut && available <= 0 ? "All of it is kept for jobs." : null;
  // Once it is out or running low, ordering more is the next step.
  const orderFirst = part.isActive && (isOut || isLow);
  const orderMoreHref = `/inventory/purchase-requests/new?item=${part.id}`;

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
    <div className="space-y-4">
      <RecordAddress kind="part" id={id} orgId={orgId} />
      <FormErrorBanner message={error ?? undefined} />

      {/* ── Header ── */}
      <RecordActionBar
        backHref="/inventory"
        title={part.name}
        status={
          !part.isActive ? { label: "Switched off", tone: "neutral" }
            : isOut ? { label: "Out of stock", tone: "danger" }
              : isLow ? { label: "Running low", tone: "warning" }
                : { label: "In stock", tone: "success" }
        }
        primary={canManage ? (
          orderFirst ? (
            <Link href={orderMoreHref} className="btn-premium rounded-lg px-4 py-1.5 text-[0.8125rem] font-semibold">Order more</Link>
          ) : (
            <StockAdjustModal partId={part.id} currentQty={part.qtyOnHand} action={adjustStockAction} defaultOpen={sp.adjust === "1"} trackSerials={part.trackSerials} />
          )
        ) : undefined}
        secondary={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              {orderFirst ? (
                <StockAdjustModal quiet partId={part.id} currentQty={part.qtyOnHand} action={adjustStockAction} defaultOpen={sp.adjust === "1"} trackSerials={part.trackSerials} />
              ) : part.isActive ? (
                <Link href={orderMoreHref} className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-[0.75rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">
                  Order more
                </Link>
              ) : null}
              {part.isActive && !part.group ? (
                <AddVariantsModal partId={part.id} optionNames={[]} taken={[]} action={addVariantsAction} triggerClassName={quietButton} />
              ) : null}
              {part.isActive ? <PrintLabelsModal itemIds={[part.id]} hasPack={Boolean(part.packBarcode)} triggerClassName={quietButton} /> : null}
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
                    Switch back on
                  </SubmitButton>
                </form>
              ) : null}
            </div>
          ) : undefined
        }
        overflow={canManage && part.isActive ? (
          <OverflowDangerAction
            label="Switch off"
            action={togglePartActiveAction}
            fields={{ partId: part.id, next: "0" }}
            confirm={{ title: "Switch off this item?", description: "It stops appearing when selling or adding parts to a job. Its history is kept and you can switch it back on.", confirmLabel: "Switch off" }}
          />
        ) : undefined}
      />
      {stockNote ? (
        <p role="status" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-2.5 text-[0.8125rem] font-medium text-[var(--ink)]">{stockNote}</p>
      ) : null}

      {/* The same two columns as an invoice: the figure and the facts on the
          left, what happened on the right. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {editMode ? (
            <section className={cardClass}>
              <h2 className={cardHeadClass}>Edit item</h2>
              <div className="max-w-2xl">
              <form action={updatePartAction} className="space-y-4 p-4">
                <input type="hidden" name="partId" value={part.id} />

                <FormField label="Name" name="name" defaultValue={part.name} required />
                <div>
                  <label htmlFor="barcode" className={formFieldClasses().label}>Barcode</label>
                  <CodeInput id="barcode" name="barcode" defaultValue={part.barcode ?? ""} className={formFieldClasses().input} />
                </div>
                <FormRow>
                  {can.changePrices(user) ? <FormField label={`Selling price (${org.baseCurrency})`} name="sellingPrice" defaultValue={String(part.sellingPrice ?? "")} inputMode="decimal" /> : null}
                  {canSeeCost ? <FormField label={`Cost each (${org.baseCurrency})`} name="unitCost" defaultValue={String(part.unitCost ?? "")} inputMode="decimal" /> : null}
                </FormRow>
                <FormField label="Order more when it falls to" name="reorderLevel" defaultValue={String(part.reorderLevel)} inputMode="numeric" />

                <details className="rounded-lg border border-[var(--line)]" open={Boolean(error)}>
                  <summary className="cursor-pointer px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)]">More: wholesale, packs, serial numbers, maker, tax</summary>
                  <div className="space-y-3 border-t border-[var(--line)] p-3">
                    <ItemSellingFields idPrefix="edit" currency={org.baseCurrency} labelClass={formFieldClasses().label} inputClass={formFieldClasses().input} defaults={part} prices={can.changePrices(user)} />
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
              </div>
            </section>
          ) : null}
          {part.description && !editMode ? (
            <section className={cardClass}>
              <h2 className={cardHeadClass}>Description</h2>
              <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink)]">{part.description}</p>
            </section>
          ) : null}
          {/* Reservations */}
          {part.reservations.length > 0 && (
            <div className={cardClass}>
              <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
                <h2 className="text-[0.8125rem] font-bold text-[var(--ink)]">Reserved for jobs</h2>
                <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[0.6875rem] font-bold text-amber-700">
                  {part.reservations.length}
                </span>
              </div>
              <ul className="divide-y divide-[var(--line)]">
                {part.reservations.map((res) => (
                  <li key={res.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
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
                          {shownDeviceName(res.job.device.brand, res.job.device.model) || "Device"}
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


      {part.group ? (
        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
            <h2 className="text-[0.8125rem] font-bold text-[var(--ink)]">{part.group.optionNames.join(" and ")}</h2>
            {canManage ? (
              <div className="flex items-center gap-2">
                <PrintLabelsModal itemIds={variants.filter((v) => v.isActive).map((v) => v.id)} triggerLabel="Print all labels" triggerClassName={quietButton} />
                <AddVariantsModal partId={part.id} optionNames={part.group.optionNames} taken={variants.map((v) => v.variantLabel ?? "")} action={addVariantsAction} triggerClassName={quietButton} />
              </div>
            ) : null}
          </div>
          <DataTable
            frameless
            dense
            rows={variants}
            getRowKey={(v) => v.id}
            empty="None yet."
            renderMobileCard={(v) => (
              <div className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-[0.8125rem]">
                {v.id === part.id ? <span className="font-semibold text-[var(--ink)]">{v.variantLabel}</span> : (
                  <Link href={`/inventory/${linkRef(v.sku, v.id)}`} className="font-semibold text-[var(--accent)] hover:underline">{v.variantLabel}</Link>
                )}
                <span className="shrink-0 tabular-nums text-[var(--ink-muted)]">{v.sellingPrice != null ? `${formatMoney(v.sellingPrice, homeCurrency)}, ` : ""}{v.isActive ? `${v.qtyOnHand} in stock` : "Switched off"}</span>
              </div>
            )}
            columns={[
              {
                key: "label",
                header: part.group.name,
                className: "font-semibold text-[var(--ink)]",
                cell: (v) => (v.id === part.id ? v.variantLabel : (
                  <Link href={`/inventory/${linkRef(v.sku, v.id)}`} className="text-[var(--accent)] hover:underline">{v.variantLabel}</Link>
                )),
              },
              { key: "price", header: "Selling price", align: "right", className: "tabular-nums text-[var(--ink)] whitespace-nowrap", cell: (v) => (v.sellingPrice != null ? formatMoney(v.sellingPrice, homeCurrency) : "—") },
              { key: "qty", header: "In stock", align: "right", className: "font-semibold tabular-nums text-[var(--ink)] whitespace-nowrap", cell: (v) => (v.isActive ? v.qtyOnHand : "Switched off") },
            ]}
          />
        </section>
      ) : null}

      {serials ? (
        <ItemSerialsCard
          partId={part.id}
          rows={serials.rows}
          total={serials.total}
          missing={serials.missing}
          canManage={canManage}
          recordAction={recordSerialsAction}
          forgetAction={forgetSerialAction}
          writeOffAction={writeOffSerialAction}
        />
      ) : null}

      {/* ── What went in and out ── */}
      <section className={cardClass}>
        <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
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
                    {txn.serials.length ? <span className="mono block text-[0.6875rem]">{txn.serials.join(", ")}</span> : null}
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
                  cell: (txn) => {
                    if (!txn.reason) return <span className="text-[var(--ink-muted)]/30">—</span>;
                    const href = txn.sourceType === "GRN" && !can.manageBuying(user) ? null : movementHref(txn);
                    return (
                      <>
                        {href ? <Link href={href} className="hover:text-[var(--accent)] hover:underline">{txn.reason}</Link> : txn.reason}
                        {txn.serials.length ? <span className="mono block text-[0.6875rem] [overflow-wrap:anywhere]">{txn.serials.join(", ")}</span> : null}
                      </>
                    );
                  },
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
        <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
          <RecordSummaryRail
            headline={{ label: "In stock", value: String(part.qtyOnHand), tone: isOut ? "crit" : isLow ? "warn" : "ink" }}
            rows={[
              { label: "Kept for jobs", value: part.qtyReserved },
              { label: "Free to use", value: available },
              ...(canSeeCost ? [{ label: "Worth", value: formatMoney(stockValue, homeCurrency) }] : []),
              { label: "Selling price", value: part.sellingPrice != null ? formatMoney(part.sellingPrice, homeCurrency) : "—" },
              ...(canSeeCost ? [{ label: "Cost each", value: part.unitCost != null ? formatMoney(part.unitCost, homeCurrency) : "—" }] : []),
              ...(part.wholesalePrice != null ? [{
                label: "Wholesale price",
                value: `${formatMoney(part.wholesalePrice, homeCurrency)}${part.wholesaleMinQty ? `, from ${part.wholesaleMinQty}` : ""}`,
              }] : []),
              ...(part.packSize ? [{ label: part.packName || "Pack", value: `${part.packSize} in one` }] : []),
              { label: "Tax", value: part.taxable ? `VAT ${part.taxRate ?? 0}%` : "Not taxed" },
              { label: "Order more at", value: part.reorderLevel > 0 ? part.reorderLevel : "—" },
              { label: "Maker", value: part.manufacturer || "—" },
              { label: "Category", value: part.category || "—" },
              { label: "Code", value: <span className="mono">{part.sku}</span> },
              ...(part.barcode ? [{ label: "Barcode", value: <span className="mono">{part.barcode}</span> }] : []),
            ]}
          />
        </div>
      </div>
    </div>
  );
}
