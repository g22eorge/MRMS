/**
 * The daily overdue check (owner decision 2026-12-07): it replaces the
 * background worker's alerts, which nothing ever queued.
 *
 * - Repairs past their promised time (lib/jobs/overdue.ts): each manager gets
 *   one note listing the overdue repairs they can see, and each technician one
 *   listing their own.
 * - Purchase orders ordered and still not fully received after their expected
 *   date: each manager gets one note listing them.
 * - Items at or below their reorder level, however the stock went out (sales,
 *   invoices, job parts, transfers): each manager whose stock alerts are on
 *   gets one list (owner 2026-12-08, finding 8). Stock is the whole
 *   business's, so the list is not split by branch.
 *
 * One note of each kind per person per day, however often it runs. Someone
 * limited to a branch hears about their branch only (ADR-012). Notes carry the
 * job number and device, never the client's name or a price, so an outside
 * technician learns nothing they could not already see.
 */
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { orgsWithModule } from "@/lib/module-where";
import type { NotificationType, Prisma } from "@prisma/client";

import { branchLimit } from "@/lib/branches/scope";
import { startOfDayIn } from "@/lib/date-ranges";
import { overdueJobWhere } from "@/lib/jobs/overdue";
import { alertUsers } from "@/lib/notifications/staff-alerts";
import { loadOrgZone } from "@/lib/org-zone";
import { prisma } from "@/lib/prisma";
import { shownDeviceName } from "@/lib/jobs/device-name";

/** Who hears about every overdue repair and late order in their reach. */
const MANAGER_ROLES = ["ADMIN", "MANAGER", "OPS", "TECH_MANAGER"] as const;
/** How many items a note names before it says "and N more". */
const LISTED = 8;

export type OverdueOutcome = { overdueJobs: number; latePurchaseOrders: number; lowStock: number; alerted: number };

type Recipient = { id: string; role: string; branchId: string | null };

/** "2 repairs past their promised time: J-1 (HP 840); J-2 (iPhone 12)." */
function digest(lines: string[], one: string, many: string): string {
  const head = `${lines.length} ${lines.length === 1 ? one : many}`;
  const listed = lines.slice(0, LISTED).join("; ");
  const more = lines.length > LISTED ? `; and ${lines.length - LISTED} more` : "";
  return `${head}: ${listed}${more}.`;
}

export async function runOverdueChecksForOrg(orgId: string, now = new Date()): Promise<OverdueOutcome> {
  const zone = await loadOrgZone(orgId);
  const startOfDay = startOfDayIn(now, zone);

  const scope: Prisma.JobWhereInput = { orgId };
  const [jobs, orders, managers, stocked] = await Promise.all([
    overdueJobWhere(prisma, scope, now).then((where) =>
      prisma.job.findMany({
        where: { AND: [scope, where, { org: orgsWithModule("JOBS") }] },
        select: { jobNumber: true, brand: true, model: true, branchId: true, assignedToId: true },
        orderBy: { receivedAt: "asc" },
        take: 500,
      }),
    ),
    prisma.purchaseOrder.findMany({
      where: { orgId, org: orgsWithModule("PURCHASE_ORDERS"), status: { in: ["ORDERED", "PARTIAL"] }, expectedAt: { lt: startOfDay } },
      select: { reference: true, branchId: true, expectedAt: true, supplier: { select: { name: true } } },
      orderBy: { expectedAt: "asc" },
      take: 500,
    }),
    prisma.user.findMany({
      where: { orgId, isActive: true, role: { in: [...MANAGER_ROLES] } },
      select: { id: true, role: true, branchId: true, notificationPreferences: { select: { notifyStockAlert: true } } },
    }),
    prisma.part.findMany({
      where: { orgId, org: orgsWithModule("INVENTORY"), isActive: true, reorderLevel: { gt: 0 } },
      select: { name: true, qtyOnHand: true, reorderLevel: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const lowStock = stocked.filter((p) => p.qtyOnHand <= p.reorderLevel).sort((a, b) => a.qtyOnHand - b.qtyOnHand);

  const inReach = <T extends { branchId: string }>(user: Recipient, rows: T[]) => {
    const limit = branchLimit(user);
    return limit ? rows.filter((r) => r.branchId === limit) : rows;
  };
  // A trade (lib/trades) names its jobs and their item in its own words.
  const tradeJobs = (await loadOrgTrade(orgId).catch(() => null))?.stages != null;
  const w = tradeJobs ? { Works: "Jobs", works: "jobs", work: "job" } : { Works: "Repairs", works: "repairs", work: "repair" };
  const jobLine = (j: (typeof jobs)[number]) =>
    tradeJobs ? `${j.jobNumber}${j.model ? ` (${j.model})` : ""}` : `${j.jobNumber} (${shownDeviceName(j.brand, j.model) || "Device"})`;
  const orderLine = (o: (typeof orders)[number]) =>
    `${o.reference ?? "an order"} from ${o.supplier?.name ?? "a supplier"}`;
  const stockLine = (p: (typeof lowStock)[number]) =>
    p.qtyOnHand <= 0 ? `${p.name} (out of stock)` : `${p.name} (${p.qtyOnHand} left, reorder at ${p.reorderLevel})`;

  // Everyone's notes, gathered first so each person gets one of each kind.
  const notes = new Map<string, { type: NotificationType; title: string; message: string }[]>();
  const add = (userId: string, type: NotificationType, title: string, message: string) =>
    notes.set(userId, [...(notes.get(userId) ?? []), { type, title, message }]);

  for (const manager of managers) {
    const mine = inReach(manager, jobs);
    if (mine.length) add(manager.id, "JOB_OVERDUE", `${w.Works} overdue`, digest(mine.map(jobLine), `${w.work} past its promised time`, `${w.works} past their promised time`));
    const late = inReach(manager, orders);
    if (late.length) add(manager.id, "PO_OVERDUE", "Orders not delivered", digest(late.map(orderLine), "order past its expected date", "orders past their expected date"));
    if (lowStock.length && manager.notificationPreferences?.notifyStockAlert !== false) {
      add(manager.id, "STOCK_LOW", "Stock to reorder", digest(lowStock.map(stockLine), "item at or below its reorder level", "items at or below their reorder level"));
    }
  }
  const managerIds = new Set(managers.map((m) => m.id));
  const byTechnician = new Map<string, typeof jobs>();
  for (const job of jobs) {
    if (!job.assignedToId || managerIds.has(job.assignedToId)) continue;
    byTechnician.set(job.assignedToId, [...(byTechnician.get(job.assignedToId) ?? []), job]);
  }
  if (byTechnician.size) {
    const active = await prisma.user.findMany({
      where: { orgId, isActive: true, id: { in: [...byTechnician.keys()] } },
      select: { id: true },
    });
    for (const { id } of active) {
      add(id, "JOB_OVERDUE", `Your ${w.works} are overdue`, digest((byTechnician.get(id) ?? []).map(jobLine), `of your ${w.works} is past its promised time`, `of your ${w.works} are past their promised time`));
    }
  }

  let alerted = 0;
  for (const [userId, list] of notes) {
    for (const note of list) {
      const already = await prisma.notification.findFirst({
        // By title too: a hand adjustment's own low-stock alert is not this list.
        where: { orgId, userId, type: note.type, title: note.title, createdAt: { gte: startOfDay } },
        select: { id: true },
      });
      if (already) continue;
      alerted += await alertUsers(orgId, [userId], note).catch(() => 0);
    }
  }
  return { overdueJobs: jobs.length, latePurchaseOrders: orders.length, lowStock: lowStock.length, alerted };
}
