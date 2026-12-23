import { termsLabel } from "@/lib/procurement/supplier-terms";
import { BOOKED_BILL_STATUSES, OWED_BILL_STATUSES } from "@/lib/procurement/bill-status";
import { linkRef, shortId } from "@/lib/routing/short-ref";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { DataTable } from "@/components/ui/DataTable";
import { toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { formatMoney } from "@/lib/currency";
import { billHistoryLine } from "@/lib/inventory/doc-lines";
import { prisma, toClientSafe } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { RowActionsMenu, MenuActionButton, MenuActionLink, MenuDestructiveRow, MenuSection } from "@/components/shared/RowActionsMenu";
import { EditDialog } from "@/components/ui/EditDialog";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import { creditLeft } from "@/lib/procurement/supplier-credits";
import { plainCode } from "@/lib/ui/plain-words";
import { SupplierEditForm } from "./SupplierEditForm";
import { SupplierActivityFeed, type SupplierActivityItem } from "./SupplierActivityFeed";
import { createSupplierPriceAction, deleteSupplierPriceAction, updateSupplierPriceAction } from "../actions";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { CONDITION_LABELS, SOURCE_LABELS } from "@/lib/inventory/supplier-price-facts";
import type { ItemCondition } from "@prisma/client";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { readFailed } from "@/lib/read-failed";
export const dynamic = "force-dynamic";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const fieldLabel = "block text-[0.8125rem] font-medium text-[var(--ink)]";
const fieldInput =
  "mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

const PO_STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT: "neutral",
  ORDERED: "info",
  PARTIAL: "warning",
  RECEIVED: "success",
  CANCELLED: "danger",
};

const BILL_STATUS_TONES: Record<string, BadgeTone> = {
  POSTED: "sky",
  PART_PAID: "warning",
  PAID: "success",
  CANCELLED: "danger",
};

const REQUEST_STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT: "neutral",
  SUBMITTED: "sky",
  APPROVED: "success",
  REJECTED: "danger",
  CANCELLED: "neutral",
  CONVERTED: "info",
};

const GRN_STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT: "neutral",
  POSTED: "success",
  CANCELLED: "danger",
};

export default async function SupplierDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id: ref } = await params;
  const qs = (((await searchParams?.catch(() => ({}))) ?? {}) as Record<string, string | string[] | undefined>);
  const priceId = typeof qs.price === "string" ? qs.price.trim() : "";
  const editing = String(qs.edit ?? "") === "1";
  const { user, orgId, org } = await requireOrgSession();
  // The business's own currency, not a fixed one.
  const homeCurrency = org.baseCurrency;
  const id = await recordId("supplier", ref, orgId);
  if (!can.manageInventory(user)) redirect("/inventory");

  // The supplier is one for the whole business; its orders, requests, bills
  // and receipts are branch records, so a staff member with a branch sees
  // only that branch's (ADR-012).
  const branch = branchWhere(user);
  const supplier = await prisma.supplier.findFirst({
    where: { id, orgId },
    include: {
      _count: {
        select: {
          purchaseOrders: { where: branch },
          purchaseRequests: { where: branch },
          supplierBills: { where: branch },
          goodsReceivedNotes: { where: branch },
        },
      },
      purchaseOrders: {
        where: branch,
        orderBy: { createdAt: "desc" },
        take: 12,
        select: {
          id: true,
          reference: true,
          status: true,
          orderedAt: true,
          expectedAt: true,
          createdAt: true,
          items: { select: { qtyOrdered: true, qtyReceived: true, unitCost: true } },
          _count: { select: { items: true } },
        },
      },
      purchaseRequests: {
        where: branch,
        orderBy: { createdAt: "desc" },
        take: 6,
        select: {
          id: true,
          requestNumber: true,
          status: true,
          priority: true,
          neededBy: true,
          createdAt: true,
          _count: { select: { items: true } },
        },
      },
      supplierBills: {
        where: branch,
        orderBy: { issuedAt: "desc" },
        take: 8,
        select: {
          id: true,
          billNumber: true,
          status: true,
          totalAmount: true,
          paidAmount: true,
          issuedAt: true,
          dueAt: true,
          currency: true,
        },
      },
      goodsReceivedNotes: {
        where: branch,
        orderBy: { receivedAt: "desc" },
        take: 6,
        select: {
          id: true,
          grnNumber: true,
          status: true,
          receivedAt: true,
          _count: { select: { items: true } },
        },
      },
    },
  }).catch(readFailed("(app)/inventory/suppliers/[id]/page.tsx", null));

  if (!supplier) notFound();

  const [prices, parts, billTotals, overdueBillCount, openPoCount, credits] = await Promise.all([
    prisma.supplierPrice.findMany({ where: { orgId, supplierId: supplier.id }, orderBy: { validFrom: "desc" } }),
    prisma.part.findMany({ where: { orgId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, sku: true, name: true } }),
    prisma.supplierBill.groupBy({
      by: ["currency"],
      where: { orgId, ...branch, supplierId: supplier.id, status: { in: BOOKED_BILL_STATUSES } },
      _sum: { totalAmount: true, paidAmount: true },
    }),
    prisma.supplierBill.count({
      where: { orgId, ...branch, supplierId: supplier.id, dueAt: { lt: new Date() }, status: { in: OWED_BILL_STATUSES } },
    }),
    prisma.purchaseOrder.count({
      where: { orgId, ...branch, supplierId: supplier.id, status: { in: ["DRAFT", "ORDERED", "PARTIAL"] } },
    }),
    prisma.supplierCredit.findMany({
      where: { orgId, ...branch, supplierId: supplier.id },
      select: { currency: true, totalAmount: true, usedAmount: true },
    }).catch(readFailed("(app)/inventory/suppliers/[id]/page.tsx", [])),
  ]);
  // Credit this supplier still holds for the business, per currency.
  const creditByCurrency = new Map<string, number>();
  for (const c of credits) creditByCurrency.set(c.currency, (creditByCurrency.get(c.currency) ?? 0) + creditLeft(c));
  const creditLabel = [...creditByCurrency].filter(([, left]) => left > 0).map(([currency, left]) => formatMoney(left, currency)).join(" + ");

  type PriceRow = (typeof prices)[number];
  const partLabel = new Map(parts.map((part) => [part.id, part.name]));

  // Price-edit dialog target: loaded only when ?price= is set.
  const editPrice = priceId
    ? await prisma.supplierPrice.findFirst({
        where: { id: priceId, orgId, supplierId: supplier.id },
      }).catch(readFailed("(app)/inventory/suppliers/[id]/page.tsx", null))
    : null;
  // Balances are per-currency — never sum UGX and USD bills into one figure.
  const balancesByCurrency = billTotals
    .map((row) => ({
      currency: row.currency ?? "UGX",
      balance: Math.max(0, (row._sum.totalAmount ?? 0) - (row._sum.paidAmount ?? 0)),
    }))
    .filter((row) => row.balance > 0);
  const supplierBalance = balancesByCurrency.reduce((sum, row) => sum + row.balance, 0);
  const supplierBalanceLabel = balancesByCurrency.length === 0
    ? formatMoney(0, homeCurrency)
    : balancesByCurrency.map((row) => formatMoney(row.balance, row.currency)).join(" + ");
  const leadTimes = prices.map((price) => price.leadTimeDays).filter((days): days is number => days != null);
  const averageLeadDays = leadTimes.length > 0 ? Math.round(leadTimes.reduce((sum, days) => sum + days, 0) / leadTimes.length) : null;
  const recentPoValue = supplier.purchaseOrders.reduce(
    (sum, po) => sum + po.items.reduce((lineSum, item) => lineSum + item.qtyOrdered * item.unitCost, 0),
    0,
  );
  const lastActivityAt = [
    supplier.updatedAt,
    ...supplier.purchaseOrders.map((po) => po.createdAt),
    ...supplier.purchaseRequests.map((request) => request.createdAt),
    ...supplier.supplierBills.map((bill) => bill.issuedAt),
    ...supplier.goodsReceivedNotes.map((grn) => grn.receivedAt),
  ].sort((a, b) => b.getTime() - a.getTime())[0];

  const fmt = (d: Date | null) =>
    d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "—";

  // One time-ordered history across orders, bills, requests and goods received.
  const activityItems: SupplierActivityItem[] = [
    ...supplier.purchaseOrders.map((po) => {
      const ordered = po.items.reduce((sum, item) => sum + item.qtyOrdered, 0);
      const received = po.items.reduce((sum, item) => sum + item.qtyReceived, 0);
      return {
        key: `po-${po.id}`,
        type: "PO" as const,
        label: po.reference ?? po.id.slice(-6).toUpperCase(),
        href: `/inventory/purchase-orders/${shortId(po.id)}`,
        dateMs: (po.orderedAt ?? po.createdAt).getTime(),
        dateLabel: fmt(po.orderedAt ?? po.createdAt),
        status: plainCode(po.status),
        tone: toneFor(PO_STATUS_TONES, po.status),
        amount: formatMoney(po.items.reduce((sum, item) => sum + item.qtyOrdered * item.unitCost, 0)),
        sub: `${received} of ${ordered} received`,
      };
    }),
    ...supplier.supplierBills.map((bill) => ({
      key: `bill-${bill.id}`,
      type: "BILL" as const,
      label: bill.billNumber,
      href: `/inventory/supplier-bills/${linkRef(bill.billNumber, bill.id)}`,
      dateMs: bill.issuedAt.getTime(),
      dateLabel: fmt(bill.issuedAt),
      status: plainCode(bill.status),
      tone: toneFor(BILL_STATUS_TONES, bill.status, "sky"),
      amount: formatMoney(bill.totalAmount, bill.currency),
      sub: billHistoryLine(bill, fmt),
    })),
    ...supplier.purchaseRequests.map((request) => ({
      key: `req-${request.id}`,
      type: "REQUEST" as const,
      label: request.requestNumber,
      href: `/inventory/purchase-requests/${linkRef(request.requestNumber, request.id)}`,
      dateMs: request.createdAt.getTime(),
      dateLabel: fmt(request.createdAt),
      status: plainCode(request.status),
      tone: toneFor(REQUEST_STATUS_TONES, request.status, "sky"),
      sub: `${plainCode(request.priority)} priority, needed ${fmt(request.neededBy)}, ${request._count.items} ${request._count.items === 1 ? "line" : "lines"}`,
    })),
    ...supplier.goodsReceivedNotes.map((grn) => ({
      key: `grn-${grn.id}`,
      type: "GRN" as const,
      label: grn.grnNumber,
      href: `/inventory/goods-received/${linkRef(grn.grnNumber, grn.id)}`,
      dateMs: grn.receivedAt.getTime(),
      dateLabel: fmt(grn.receivedAt),
      status: plainCode(grn.status),
      tone: toneFor(GRN_STATUS_TONES, grn.status, "success"),
      sub: `${grn._count.items} ${grn._count.items === 1 ? "line" : "lines"}`,
    })),
  ].sort((a, b) => b.dateMs - a.dateMs);

  const supplierHref = `/inventory/suppliers/${shortId(supplier.id)}`;
  const quietButton = "btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium";
  const dash = <span className="text-[var(--ink-muted)]">—</span>;
  const priceName = (price: PriceRow) => (price.partId ? partLabel.get(price.partId) ?? price.description : price.description);
  const priceFacts = (price: PriceRow) =>
    [
      price.condition ? CONDITION_LABELS[price.condition] : null,
      price.specs,
      price.sku ? `Code ${price.sku}` : null,
      price.source ? SOURCE_LABELS[price.source] : null,
      `from ${fmt(price.validFrom)}`,
    ].filter(Boolean).join(", ");

  const renderPriceActions = (price: PriceRow) => (
    <RowActionsMenu label={`Price for ${price.description}`}>
      <MenuActionLink href={`${supplierHref}?price=${price.id}`} icon="edit">Edit price</MenuActionLink>
      <MenuSection label="Danger zone" />
      <MenuDestructiveRow>
        <form action={deleteSupplierPriceAction}>
          <input type="hidden" name="id" value={price.id} />
          <input type="hidden" name="supplierId" value={supplier.id} />
          <MenuActionButton icon="delete" tone="danger">Delete price</MenuActionButton>
        </form>
      </MenuDestructiveRow>
    </RowActionsMenu>
  );

  return (
    <div className="space-y-4">
      <RecordAddress kind="supplier" id={id} orgId={orgId} />
      <FormErrorBanner message={typeof qs.error === "string" ? qs.error : undefined} />
      {String(qs.priceCreated ?? "") === "1" ? <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-[0.8125rem] text-emerald-700 dark:text-emerald-400">Price added.</div> : null}
      {String(qs.priceSaved ?? "") === "1" ? <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-[0.8125rem] text-emerald-700 dark:text-emerald-400">Price saved.</div> : null}

      <RecordActionBar
        backHref="/inventory/suppliers"
        title={supplier.name}
        status={{ label: supplier.isActive ? "Active" : "Inactive", tone: supplier.isActive ? "success" : "neutral" }}
        secondary={
          <>
            <Link href={`${supplierHref}?edit=1`} className={quietButton}>Edit</Link>
          </>
        }
        primary={
          supplier.isActive ? (
            <Link href={`/inventory/purchase-orders/new?supplierId=${supplier.id}&fast=1`} className="btn-premium rounded-lg px-3 py-1.5 text-[0.75rem] font-semibold">Buy and receive</Link>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <section id="price-list" className={cardClass}>
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
              <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Price list</p>
              <p className="text-[0.75rem] text-[var(--ink-muted)]">
                {prices.length} {prices.length === 1 ? "price" : "prices"}
                {averageLeadDays != null ? `, about ${averageLeadDays} ${averageLeadDays === 1 ? "day" : "days"} to arrive` : ""}
              </p>
            </div>

            <details className="border-b border-[var(--line)]">
              <summary className="cursor-pointer px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)] hover:text-[var(--accent)]">
                Add a price
              </summary>
              <form action={createSupplierPriceAction} className="grid gap-3 border-t border-[var(--line)] p-4 sm:grid-cols-2 xl:grid-cols-3">
                <input type="hidden" name="supplierId" value={supplier.id} />
                <label className={fieldLabel}>Item in your stock
                  <select name="partId" className={fieldInput}>
                    <option value="">Not in stock yet</option>
                    {parts.map((part) => <option key={part.id} value={part.id}>{part.name}</option>)}
                  </select>
                </label>
                <label className={fieldLabel}>What the supplier calls it <span className="text-red-500">*</span>
                  <input name="description" required className={fieldInput} />
                </label>
                <label className={fieldLabel}>Supplier&apos;s item code
                  <input name="sku" className={fieldInput} />
                </label>
                <label className={fieldLabel}>Cost each <span className="text-red-500">*</span>
                  <input name="unitCost" required inputMode="decimal" className={fieldInput} />
                </label>
                <label className={fieldLabel}>Condition
                  <select name="condition" defaultValue="" className={fieldInput}>
                    <option value="">Not stated</option>
                    {(Object.keys(CONDITION_LABELS) as ItemCondition[]).map((c) => <option key={c} value={c}>{CONDITION_LABELS[c]}</option>)}
                  </select>
                </label>
                <label className={fieldLabel}>Specs
                  <input name="specs" className={fieldInput} />
                </label>
                <label className={fieldLabel}>Smallest order
                  <input name="minQuantity" inputMode="numeric" className={fieldInput} />
                </label>
                <label className={fieldLabel}>Days to arrive
                  <input name="leadTimeDays" inputMode="numeric" className={fieldInput} />
                </label>
                <div className="sm:col-span-2 xl:col-span-3">
                  <SubmitButton bare className="btn-premium-secondary rounded-lg px-4 py-2 text-[0.8125rem] font-semibold">Add price</SubmitButton>
                </div>
              </form>
            </details>

            <DataTable
              frameless
              dense
              rows={prices}
              getRowKey={(price) => price.id}
              rowClassName={() => "align-top"}
              empty="No prices from this supplier yet."
              columns={[
                {
                  key: "item",
                  header: "Item",
                  cell: (price) => (
                    <>
                      <p className="font-semibold text-[var(--ink)]">{priceName(price)}</p>
                      <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">{priceFacts(price)}</p>
                    </>
                  ),
                },
                { key: "unitCost", header: "Cost each", align: "right", className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]", cell: (price) => formatMoney(price.unitCost, price.currency) },
                { key: "moq", header: "Smallest order", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (price) => price.minQuantity ?? "—" },
                { key: "lead", header: "Days to arrive", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (price) => price.leadTimeDays ?? "—" },
              ]}
              actions={renderPriceActions}
              renderMobileCard={(price) => (
                <div className="relative px-4 py-3 pr-14">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="line-clamp-2 text-[0.875rem] font-semibold text-[var(--ink)]">{priceName(price)}</p>
                    <p className="shrink-0 text-[0.875rem] font-bold tabular-nums text-[var(--ink)]">{formatMoney(price.unitCost, price.currency)}</p>
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
                    {[
                      price.minQuantity != null ? `smallest order ${price.minQuantity}` : null,
                      price.leadTimeDays != null ? `${price.leadTimeDays} ${price.leadTimeDays === 1 ? "day" : "days"} to arrive` : null,
                      priceFacts(price),
                    ].filter(Boolean).join(", ")}
                  </p>
                  <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderPriceActions(price)}</div>
                </div>
              )}
            />
          </section>

          <SupplierActivityFeed
            items={activityItems}
            newPoHref={`/inventory/purchase-orders/new?supplierId=${supplier.id}`}
            newBillHref={`/inventory/supplier-bills/new?supplierId=${supplier.id}`}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-4 lg:order-first lg:self-start">
          <RecordSummaryRail
            headline={{
              label: "You owe this supplier",
              value: supplierBalanceLabel,
              tone: overdueBillCount > 0 ? "crit" : supplierBalance > 0 ? "warn" : "good",
            }}
            rows={[
              { label: "Contact person", value: supplier.contactName || dash },
              { label: "Phone", value: supplier.phone ? <a href={`tel:${supplier.phone}`} className="hover:text-[var(--accent)]">{supplier.phone}</a> : dash },
              { label: "Email", value: supplier.email ? <a href={`mailto:${supplier.email}`} className="break-all hover:text-[var(--accent)]">{supplier.email}</a> : dash },
              { label: "Address", value: supplier.address ? <span className="whitespace-pre-wrap">{supplier.address}</span> : dash },
              { label: "TIN", value: supplier.tin || dash },
              { label: "Payment terms", value: termsLabel(supplier.paymentTermsDays) ?? dash },
              { label: "Supplier since", value: fmt(supplier.createdAt) },
              { label: "Open orders", value: openPoCount.toLocaleString() },
              { label: "Bills overdue", value: overdueBillCount.toLocaleString() },
              ...(creditLabel ? [{ label: "Credit to use", value: <Link href="/inventory/supplier-credits" className="hover:text-[var(--accent)]">{creditLabel}</Link> }] : []),
              { label: "Spent on the last 12 orders", value: formatMoney(recentPoValue, homeCurrency) },
              { label: "Goods received", value: `${supplier._count.goodsReceivedNotes.toLocaleString()} ${supplier._count.goodsReceivedNotes === 1 ? "time" : "times"}` },
              { label: "Last activity", value: fmt(lastActivityAt) },
            ]}
          />
          {supplier.notes ? (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
              <p className="mb-2 text-[0.65625rem] font-bold text-[var(--ink-muted)]">Notes</p>
              <p className="whitespace-pre-wrap text-[0.8125rem] text-[var(--ink)]">{supplier.notes}</p>
            </div>
          ) : null}
        </div>
      </div>

      {editing ? (
        <EditDialog title="Edit supplier" closeHref={supplierHref}>
          <SupplierEditForm supplier={toClientSafe(supplier)} />
        </EditDialog>
      ) : null}

      {editPrice ? (
        <EditDialog title="Edit price" closeHref={supplierHref}>
          <form action={updateSupplierPriceAction} className="space-y-3">
            <input type="hidden" name="id" value={editPrice.id} />
            <input type="hidden" name="supplierId" value={supplier.id} />
            <label className={fieldLabel}>Item in your stock
              <select name="partId" defaultValue={editPrice.partId ?? ""} className={fieldInput}>
                <option value="">Not in stock yet</option>
                {parts.map((part) => <option key={part.id} value={part.id}>{part.name}</option>)}
              </select>
            </label>
            <label className={fieldLabel}>What the supplier calls it <span className="text-red-500">*</span>
              <input name="description" defaultValue={editPrice.description} required className={fieldInput} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className={fieldLabel}>Supplier&apos;s item code
                <input name="sku" defaultValue={editPrice.sku ?? ""} className={fieldInput} />
              </label>
              <label className={fieldLabel}>Cost each <span className="text-red-500">*</span>
                <input name="unitCost" defaultValue={editPrice.unitCost} required inputMode="decimal" className={fieldInput} />
              </label>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className={fieldLabel}>Smallest order
                <input name="minQuantity" defaultValue={editPrice.minQuantity ?? ""} inputMode="numeric" className={fieldInput} />
              </label>
              <label className={fieldLabel}>Days to arrive
                <input name="leadTimeDays" defaultValue={editPrice.leadTimeDays ?? ""} inputMode="numeric" className={fieldInput} />
              </label>
              <label className={fieldLabel}>Currency
                <input name="currency" defaultValue={editPrice.currency} className={fieldInput} />
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={fieldLabel}>Condition
                <select name="condition" defaultValue={editPrice.condition ?? ""} className={fieldInput}>
                  <option value="">Not stated</option>
                  {(Object.keys(CONDITION_LABELS) as ItemCondition[]).map((c) => <option key={c} value={c}>{CONDITION_LABELS[c]}</option>)}
                </select>
              </label>
              <label className={fieldLabel}>Specs
                <input name="specs" defaultValue={editPrice.specs ?? ""} className={fieldInput} />
              </label>
            </div>
            <SubmitButton bare className="btn-premium w-full rounded-lg px-3 py-2 text-sm font-bold">Save price</SubmitButton>
          </form>
        </EditDialog>
      ) : null}
    </div>
  );
}
