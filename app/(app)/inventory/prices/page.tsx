import Link from "next/link";
import { redirect } from "next/navigation";
import type { ItemCondition, Prisma } from "@prisma/client";

import { DocListToolbar, sortChoice } from "@/app/(app)/documents/invoices/DocListToolbar";
import { HubTabs } from "@/components/shared/HubTabs";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { DataTable } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { formatMoney } from "@/lib/currency";
import { realSuppliers } from "@/lib/inventory/purchase-details";
import { INVENTORY_TABS } from "@/lib/inventory/routes";
import {
  CONDITION_LABELS,
  SOURCE_LABELS,
  daysPriceHolds,
  isPriceFresh,
  parseCondition,
  priceAgeDays,
} from "@/lib/inventory/supplier-price-facts";
import { getOrgModules, OrgModule } from "@/lib/module-access";
import { pageAdmits } from "@/lib/nav/page-guards";
import { requireOrgSession } from "@/lib/org-context";
import { prisma } from "@/lib/prisma";
import { shortId } from "@/lib/routing/short-ref";
import { addQuickPriceAction } from "./actions";

export const dynamic = "force-dynamic";

const SHOWN = 100;
const fieldLabel = "block text-[0.8125rem] font-medium text-[var(--ink)]";
const fieldInput =
  "mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";

function ageText(days: number) {
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${days} days ago`;
}

/**
 * The Price finder: every current offer from every supplier in one search,
 * with Eagle's own stock above it, so an inquiry can be answered at once.
 */
export default async function PriceFinderPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; condition?: string; sort?: string }>;
}) {
  const { user, orgId } = await requireOrgSession();
  if (!pageAdmits("/inventory/prices", user)) redirect("/inventory");

  const params = await searchParams;
  const q = (params.q ?? "").trim().slice(0, 120);
  const condition = parseCondition(params.condition);
  const sort = params.sort === "cheapest" ? "cheapest" : "newest";
  const words = q.split(/\s+/).filter(Boolean).slice(0, 6);
  const now = new Date();

  const priceWhere: Prisma.SupplierPriceWhereInput = {
    orgId,
    OR: [{ validTo: null }, { validTo: { gte: now } }],
    ...(condition ? { condition } : {}),
    AND: words.map((w) => ({
      OR: [
        { description: { contains: w, mode: "insensitive" as const } },
        { specs: { contains: w, mode: "insensitive" as const } },
        { sku: { contains: w, mode: "insensitive" as const } },
        { sourceNote: { contains: w, mode: "insensitive" as const } },
      ],
    })),
  };

  // Supplier pages belong to the purchase orders module; without it the name is plain text.
  const supplierPagesOpen = (await getOrgModules(orgId)).has(OrgModule.PURCHASE_ORDERS);

  const [prices, priceCount, stock, suppliers] = await Promise.all([
    prisma.supplierPrice.findMany({
      where: priceWhere,
      orderBy: sort === "cheapest" ? [{ unitCost: "asc" }, { validFrom: "desc" }] : [{ validFrom: "desc" }, { unitCost: "asc" }],
      take: SHOWN,
    }),
    prisma.supplierPrice.count({ where: priceWhere }),
    words.length
      ? prisma.part.findMany({
          where: {
            orgId,
            isActive: true,
            AND: words.map((w) => ({
              OR: (["name", "sku", "manufacturer", "category", "shortDescription"] as const).map((f) => ({
                [f]: { contains: w, mode: "insensitive" as const },
              })),
            })),
          },
          orderBy: { name: "asc" },
          take: 20,
          select: { id: true, name: true, qtyOnHand: true, qtyReserved: true, sellingPrice: true },
        })
      : Promise.resolve([]),
    prisma.supplier.findMany({
      where: { orgId, isActive: true, ...realSuppliers },
      orderBy: { name: "asc" },
      take: 1000,
      select: { id: true, name: true, phone: true },
    }),
  ]);

  const supplierIds = [...new Set(prices.map((p) => p.supplierId))];
  const known = new Map(suppliers.map((s) => [s.id, s]));
  const missing = supplierIds.filter((id) => !known.has(id));
  if (missing.length) {
    for (const s of await prisma.supplier.findMany({ where: { orgId, id: { in: missing } }, select: { id: true, name: true, phone: true } })) {
      known.set(s.id, s);
    }
  }
  type PriceRow = (typeof prices)[number];

  const listHref = (next: { q?: string; condition?: ItemCondition | null; sort?: string }) => {
    const sp = new URLSearchParams();
    const nq = next.q ?? q;
    const nc = next.condition === undefined ? condition : next.condition;
    const ns = next.sort ?? sort;
    if (nq) sp.set("q", nq);
    if (nc) sp.set("condition", nc);
    if (ns !== "newest") sp.set("sort", ns);
    const text = sp.toString();
    return text ? `/inventory/prices?${text}` : "/inventory/prices";
  };

  const priceCell = (p: PriceRow) => (
    <span className="whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]">{formatMoney(p.unitCost, p.currency)}</span>
  );
  const ageCell = (p: PriceRow) => {
    const days = priceAgeDays(p.validFrom, now);
    return isPriceFresh(p, now) ? (
      <span className="whitespace-nowrap text-[var(--ink-muted)]">{ageText(days)}</span>
    ) : (
      <span className="whitespace-nowrap">
        <span className="text-[var(--ink-muted)]">{ageText(days)}</span>{" "}
        <StatusBadge tone="warning" title={`Older than ${daysPriceHolds(p.source)} days`}>Check first</StatusBadge>
      </span>
    );
  };
  const fromCell = (p: PriceRow) => {
    const s = known.get(p.supplierId);
    return (
      <div className="min-w-0">
        {supplierPagesOpen ? (
          <Link href={`/inventory/suppliers/${shortId(p.supplierId)}`} className="block truncate font-semibold text-[var(--ink)] hover:underline">
            {s?.name ?? "Supplier"}
          </Link>
        ) : (
          <p className="truncate font-semibold text-[var(--ink)]">{s?.name ?? "Supplier"}</p>
        )}
        {s?.phone ? <PhoneLinks phone={s.phone} /> : null}
      </div>
    );
  };
  const itemCell = (p: PriceRow) => (
    <div className="min-w-0">
      <p className="font-semibold text-[var(--ink)]">{p.description}</p>
      {p.specs ? <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">{p.specs}</p> : null}
      {p.source || p.sourceNote ? (
        <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
          {[p.source ? SOURCE_LABELS[p.source] : null, p.sourceNote].filter(Boolean).join(", ")}
        </p>
      ) : null}
    </div>
  );

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      <HubTabs items={INVENTORY_TABS} />

      <DocListToolbar
        action="/inventory/prices"
        q={q}
        hidden={{ condition: condition ?? "", sort: sort !== "newest" ? sort : "" }}
        clearHref={listHref({ q: "" })}
        label="Search prices"
        placeholder="Search an item, such as iPhone 13 128GB or EliteBook 840"
        phonePlaceholder="Search prices"
        navLabel="Show prices by condition"
        tabs={[
          { key: "", label: "All" },
          ...(Object.keys(CONDITION_LABELS) as ItemCondition[]).map((c) => ({ key: c, label: CONDITION_LABELS[c] })),
        ].map((t) => ({
          key: t.key || "all",
          label: t.label,
          href: listHref({ condition: (t.key || null) as ItemCondition | null }),
          active: (condition ?? "") === t.key,
        }))}
        filters={[sortChoice({
          path: "/inventory/prices",
          keep: { q, condition: condition ?? "" },
          active: sort,
          defaultKey: "newest",
          options: [{ key: "newest", label: "Newest first" }, { key: "cheapest", label: "Cheapest first" }],
        })]}
      />

      {stock.length > 0 ? (
        <section className={cardClass}>
          <p className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">In our stock</p>
          <DataTable
            frameless
            rows={stock}
            getRowKey={(part) => part.id}
            columns={[
              {
                key: "name",
                header: "Item",
                cell: (part) => (
                  <Link href={`/inventory/${shortId(part.id)}`} className="font-semibold text-[var(--ink)] hover:underline">{part.name}</Link>
                ),
              },
              {
                key: "available",
                header: "Available",
                align: "right",
                className: "tabular-nums",
                cell: (part) => Math.max(0, Number(part.qtyOnHand) - part.qtyReserved),
              },
              {
                key: "sell",
                header: "Selling price",
                align: "right",
                className: "whitespace-nowrap tabular-nums",
                cell: (part) => (part.sellingPrice ? formatMoney(part.sellingPrice) : "—"),
              },
            ]}
          />
        </section>
      ) : null}

      <section className={cardClass}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
          <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Supplier prices</p>
          <p className="text-[0.75rem] text-[var(--ink-muted)]">
            {priceCount > SHOWN ? `Newest ${SHOWN} of ${priceCount}` : `${priceCount} ${priceCount === 1 ? "price" : "prices"}`}
          </p>
        </div>

        <details className="border-b border-[var(--line)]">
          <summary className="cursor-pointer px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)] hover:text-[var(--accent)]">
            Add a price
          </summary>
          <form action={addQuickPriceAction} className="grid gap-3 border-t border-[var(--line)] p-4 sm:grid-cols-2 xl:grid-cols-3">
            <label className={fieldLabel}>Item <span className="text-red-500">*</span>
              <input name="description" required placeholder="iPhone 13 128GB" className={fieldInput} />
            </label>
            <label className={fieldLabel}>Price in UGX <span className="text-red-500">*</span>
              <input name="unitCost" required inputMode="decimal" placeholder="1,850,000" className={fieldInput} />
            </label>
            <label className={fieldLabel}>Condition
              <select name="condition" className={fieldInput} defaultValue="">
                <option value="">Not stated</option>
                {(Object.keys(CONDITION_LABELS) as ItemCondition[]).map((c) => <option key={c} value={c}>{CONDITION_LABELS[c]}</option>)}
              </select>
            </label>
            <label className={fieldLabel}>Specs
              <input name="specs" placeholder="Battery 88%, blue" className={fieldInput} />
            </label>
            <label className={fieldLabel}>Who sent it
              <select name="supplierId" className={fieldInput} defaultValue="">
                <option value="">Someone new</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className={fieldLabel}>New supplier name
              <input name="newSupplier" placeholder="Only when someone new" className={fieldInput} />
            </label>
            <label className={fieldLabel}>New supplier phone
              <input name="supplierPhone" inputMode="tel" className={fieldInput} />
            </label>
            <label className={fieldLabel}>How it came
              <select name="source" className={fieldInput} defaultValue="WHATSAPP">
                {(Object.keys(SOURCE_LABELS) as (keyof typeof SOURCE_LABELS)[]).map((s) => <option key={s} value={s}>{SOURCE_LABELS[s]}</option>)}
              </select>
            </label>
            <label className={fieldLabel}>Note
              <input name="sourceNote" placeholder="Status post, group, or list name" className={fieldInput} />
            </label>
            <div className="sm:col-span-2 xl:col-span-3">
              <SubmitButton bare className="btn-premium-secondary rounded-lg px-4 py-2 text-[0.8125rem] font-semibold">Add price</SubmitButton>
            </div>
          </form>
        </details>

        <DataTable
          frameless
          rows={prices}
          getRowKey={(p) => p.id}
          empty={
            q || condition ? (
              <>No current prices match. <Link href="/inventory/prices" className="text-[var(--accent)] hover:underline">Show all prices</Link></>
            ) : (
              "No supplier prices yet."
            )
          }
          columns={[
            { key: "item", header: "Item", className: "min-w-[220px]", cell: itemCell },
            {
              key: "condition",
              header: "Condition",
              className: "whitespace-nowrap",
              cell: (p) => (p.condition ? <StatusBadge tone={p.condition === "NEW" ? "success" : "neutral"}>{CONDITION_LABELS[p.condition]}</StatusBadge> : "—"),
            },
            { key: "price", header: "Price", align: "right", cell: priceCell },
            { key: "from", header: "From", className: "min-w-[160px]", cell: fromCell },
            { key: "age", header: "When", cell: ageCell },
          ]}
          renderMobileCard={(p) => (
            <div className="space-y-1 px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">{itemCell(p)}</div>
                {priceCell(p)}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.75rem]">
                {p.condition ? <StatusBadge tone={p.condition === "NEW" ? "success" : "neutral"}>{CONDITION_LABELS[p.condition]}</StatusBadge> : null}
                {ageCell(p)}
              </div>
              {fromCell(p)}
            </div>
          )}
        />
      </section>
    </section>
  );
}
