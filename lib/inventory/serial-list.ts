import { canSeeBranch } from "@/lib/branches/scope";
import { clientDisplayName } from "@/lib/client-name";
import { formatEATDate } from "@/lib/date-eat";
import { docNo } from "@/lib/document-number-display";
import type { Db } from "@/lib/prisma";
import { linkRef } from "@/lib/routing/short-ref";

export type SerialRow = { id: string; serial: string; inStock: boolean; where: string; href: string | null; since: string };

/**
 * One item's serial numbers in words: in which store, or on which sale,
 * invoice, job or transfer. Client names only for someone who may see them,
 * and nothing about another branch's records to someone limited to a branch
 * (ADR-012).
 */
export async function loadSerials(
  db: Db,
  input: { orgId: string; partId: string; viewer: { role: string; branchId?: string | null }; seeClients: boolean; take?: number },
): Promise<{ rows: SerialRow[]; total: number; missing: Array<{ locationId: string; locationName: string; count: number }> }> {
  const { orgId, partId, seeClients } = input;
  const [units, total, stocks, named] = await Promise.all([
    db.itemSerial.findMany({
      where: { orgId, partId },
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      take: input.take ?? 100,
      select: {
        id: true, serial: true, status: true, locationId: true, receivedAt: true, outAt: true, invoiceLineId: true, jobId: true, transferId: true,
        saleItem: { select: { sale: { select: { id: true, saleNumber: true, branchId: true, client: { select: { fullName: true, organization: true } } } } } },
      },
    }),
    db.itemSerial.count({ where: { orgId, partId } }),
    db.partLocationStock.findMany({ where: { orgId, partId, qtyOnHand: { gt: 0 } }, select: { locationId: true, qtyOnHand: true } }),
    db.itemSerial.groupBy({ by: ["locationId"], where: { orgId, partId, status: "IN_STOCK" }, _count: { _all: true } }),
  ]);
  const ids = (key: "invoiceLineId" | "jobId" | "transferId") => [...new Set(units.map((u) => u[key]).filter((v): v is string => Boolean(v)))];
  const [lines, jobs, transfers, locations] = await Promise.all([
    db.invoiceLine.findMany({
      where: { orgId, id: { in: ids("invoiceLineId") } },
      select: { id: true, invoice: { select: { id: true, invoiceNumber: true, branchId: true, client: { select: { fullName: true, organization: true } } } } },
    }),
    db.job.findMany({ where: { orgId, id: { in: ids("jobId") } }, select: { id: true, jobNumber: true, branchId: true } }),
    db.stockTransfer.findMany({ where: { orgId, id: { in: ids("transferId") } }, select: { id: true, transferNumber: true } }),
    db.stockLocation.findMany({ where: { orgId }, select: { id: true, name: true, branchId: true } }),
  ]);
  const by = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));
  const [line, job, transfer, location] = [by(lines), by(jobs), by(transfers), by(locations)];
  const to = (client: { fullName: string; organization: string | null } | null | undefined) =>
    seeClients && client ? ` to ${clientDisplayName(client)}` : "";

  const rows = units.map((u): SerialRow => {
    const base = { id: u.id, serial: u.serial, inStock: u.status === "IN_STOCK", since: formatEATDate(u.outAt ?? u.receivedAt) };
    if (u.status === "IN_STOCK") return { ...base, where: `In stock, ${location.get(u.locationId ?? "")?.name ?? "store"}`, href: null };
    const sale = u.saleItem?.sale;
    if (sale && !canSeeBranch(input.viewer, sale.branchId)) return { ...base, where: "Sold at another branch", href: null };
    if (sale) return { ...base, where: `Sold${to(sale.client)}, ${docNo(sale.saleNumber)}`, href: `/pos/${linkRef(sale.saleNumber, sale.id)}` };
    const invoice = line.get(u.invoiceLineId ?? "")?.invoice;
    if (invoice && !canSeeBranch(input.viewer, invoice.branchId)) return { ...base, where: "Sold at another branch", href: null };
    if (invoice) return { ...base, where: `Sold${to(invoice.client)}, ${docNo(invoice.invoiceNumber)}`, href: `/documents/invoices/${linkRef(invoice.invoiceNumber, invoice.id)}` };
    const work = job.get(u.jobId ?? "");
    if (work && !canSeeBranch(input.viewer, work.branchId)) return { ...base, where: "Used at another branch", href: null };
    if (work) return { ...base, where: `Used on job ${docNo(work.jobNumber ?? "")}`, href: `/jobs/${linkRef(work.jobNumber, work.id)}` };
    const moving = transfer.get(u.transferId ?? "");
    if (u.status === "IN_TRANSIT") return { ...base, where: `On the way${moving ? `, ${docNo(moving.transferNumber)}` : ""}`, href: "/inventory/transfers" };
    const words = { SOLD: "Sold", USED: "Used on a job", SUPPLIER_RETURN: "Sent back to the supplier", WRITTEN_OFF: "Written off" } as const;
    return { ...base, where: words[u.status as keyof typeof words] ?? "Out of stock", href: null };
  });

  const namedAt = new Map(named.map((n) => [n.locationId, n._count._all]));
  const missing = stocks
    .filter((s) => canSeeBranch(input.viewer, location.get(s.locationId)?.branchId))
    .map((s) => ({ locationId: s.locationId, locationName: location.get(s.locationId)?.name ?? "store", count: Math.floor(s.qtyOnHand - (namedAt.get(s.locationId) ?? 0) + 1e-9) }))
    .filter((m) => m.count > 0);
  return { rows, total, missing };
}
