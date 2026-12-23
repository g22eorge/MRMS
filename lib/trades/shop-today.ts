/**
 * The dashboard's Today cards for a trade that sells goods and takes no jobs
 * (ADR-015): sales, stock to reorder, and what clients owe. Server only.
 */
import { loadReceivableDocuments } from "@/lib/finance/aged-receivables";
import { startOfDayIn } from "@/lib/date-ranges";
import { docNo } from "@/lib/document-number-display";
import { prisma } from "@/lib/prisma";
import { linkRef, shortId } from "@/lib/routing/short-ref";
import type { TodayCardResult } from "./today";
import type { ShopCard, TodayCard } from "./workspace";

const SHOWN = 3;
const MODULE_OF = { salesToday: "POS", lowStock: "INVENTORY", outOfStock: "INVENTORY", owing: "INVOICING", overLimit: "INVOICING", toReceive: "PURCHASE_ORDERS" } as const;
const isShopCard = (card: TodayCard): card is ShopCard => card.kind in MODULE_OF;

export async function loadShopCards(params: {
  orgId: string;
  baseCurrency: string;
  zone: string;
  cards: readonly TodayCard[];
  modules: ReadonlySet<string>;
  /** The branch the dashboard covers; stock is the whole business's. */
  branch: { branchId?: string };
}): Promise<TodayCardResult[]> {
  const { orgId, branch } = params;
  const cards = params.cards.filter(isShopCard).filter((card) => params.modules.has(MODULE_OF[card.kind]));
  const wants = (...kinds: ShopCard["kind"][]) => cards.some((card) => kinds.includes(card.kind));

  const today = { ...branch, status: { not: "VOID" as const }, totalAmount: { gt: 0 }, createdAt: { gte: startOfDayIn(new Date(), params.zone) } };
  const [salesToday, sales, items, debts, orders] = await Promise.all([
    wants("salesToday") ? prisma.sale.count({ where: { orgId, ...today } }) : 0,
    wants("salesToday") ? prisma.sale.findMany({ where: { orgId, ...today }, orderBy: { createdAt: "desc" }, take: SHOWN, select: { id: true, saleNumber: true } }) : [],
    wants("lowStock", "outOfStock")
      ? prisma.part.findMany({
          where: { orgId, isActive: true, OR: [{ qtyOnHand: { lte: 0 } }, { reorderLevel: { gt: 0 } }] },
          select: { id: true, sku: true, name: true, qtyOnHand: true, reorderLevel: true },
          orderBy: [{ qtyOnHand: "asc" }, { name: "asc" }],
        })
      : [],
    wants("owing", "overLimit") ? loadDebts(orgId, params.baseCurrency, branch.branchId) : [],
    wants("toReceive")
      ? prisma.purchaseOrder.findMany({ where: { orgId, status: { in: ["ORDERED", "PARTIAL"] } }, select: { id: true, supplier: { select: { name: true } } }, orderBy: { createdAt: "asc" } })
      : [],
  ]);

  const itemLinks = (rows: typeof items) => rows.slice(0, SHOWN).map((row) => ({ href: `/inventory/${linkRef(row.sku, row.id)}`, label: row.name }));
  const clientLinks = (rows: typeof debts) => rows.slice(0, SHOWN).map((row) => ({ href: `/clients/${shortId(row.clientId)}`, label: row.name }));

  return cards.map((card) => {
    const result = (count: number, links: { href: string; label: string }[]): TodayCardResult => ({ title: card.title, count, jobs: [], links });
    switch (card.kind) {
      case "salesToday":
        return result(salesToday, sales.map((sale) => ({ href: `/pos/${linkRef(sale.saleNumber, sale.id)}`, label: docNo(sale.saleNumber) })));
      case "lowStock": {
        const low = items.filter((item) => item.qtyOnHand > 0 && item.reorderLevel > 0 && item.qtyOnHand <= item.reorderLevel);
        return result(low.length, itemLinks(low));
      }
      case "outOfStock": {
        const out = items.filter((item) => item.qtyOnHand <= 0);
        return result(out.length, itemLinks(out));
      }
      case "owing":
        return result(debts.length, clientLinks(debts));
      case "overLimit": {
        const over = debts.filter((row) => row.limit != null && row.owed > row.limit);
        return result(over.length, clientLinks(over));
      }
      case "toReceive":
        return result(orders.length, orders.slice(0, SHOWN).map((order) => ({ href: `/inventory/purchase-orders/${shortId(order.id)}`, label: order.supplier.name })));
    }
  });
}

/** Each client who owes, the biggest debt first. */
async function loadDebts(orgId: string, baseCurrency: string, branchId?: string) {
  const owed = new Map<string, { clientId: string; name: string; owed: number; limit: number | null }>();
  for (const doc of await loadReceivableDocuments({ orgId, baseCurrency, branchId })) {
    if (!doc.clientId) continue;
    const row = owed.get(doc.clientId) ?? { clientId: doc.clientId, name: doc.clientName, owed: 0, limit: null };
    row.owed += doc.owed;
    owed.set(doc.clientId, row);
  }
  const limits = await prisma.client.findMany({ where: { orgId, id: { in: [...owed.keys()] }, creditLimit: { not: null } }, select: { id: true, creditLimit: true } });
  for (const client of limits) owed.get(client.id)!.limit = client.creditLimit;
  return [...owed.values()].sort((a, b) => b.owed - a.owed);
}
