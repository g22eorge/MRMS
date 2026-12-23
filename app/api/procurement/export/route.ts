import { needsDetailsWhere } from "@/lib/inventory/purchase-details";
import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { csvDate, csvDateTime, csvMoney, csvResponse, csvWords, toCsv } from "@/lib/csv";
import { normalizeCurrency } from "@/lib/currency";
import { icontains } from "@/lib/db/search";
import { apiModuleDenied } from "@/lib/module-access";
import { branchAbout, resolveBranchView } from "@/lib/reports/branch-view";
import { zoneOrDefault } from "@/lib/zoned-time";

export const dynamic = "force-dynamic";

type ExportType = "purchase-requests" | "purchase-orders" | "goods-received" | "supplier-bills";

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** The one currency every row is in, or null when they differ: a total across currencies means nothing. */
function oneCurrency(rows: Array<{ currency: string }>): string | null {
  const currencies = new Set(rows.map((row) => row.currency));
  return currencies.size === 1 ? [...currencies][0] : null;
}

const poNumber = (po: { id: string; reference: string | null }) => po.reference ?? `PO-${po.id.slice(-6).toUpperCase()}`;

/**
 * The four purchasing lists as spreadsheet files. Each follows the status and
 * search its list page is showing (`status`, `q`), by the same rules as the
 * page, so the file holds the rows on screen and not every row there is.
 */
export async function GET(request: NextRequest) {
  const { user, orgId, org } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "PURCHASE_ORDERS");
  if (moduleDenied) return moduleDenied;
  if (!can.manageBuying(user) || !can.exportData(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const params = request.nextUrl.searchParams;
  const type = params.get("type") as ExportType | null;
  const q = (params.get("q") ?? "").trim();
  const status = (params.get("status") ?? "all").trim().toLowerCase();
  const now = new Date();
  const zone = zoneOrDefault(org.timezone);
  const baseCurrency = org.baseCurrency;
  const today = csvDate(now, zone);
  const date = (value: Date | null | undefined) => csvDate(value, zone);
  // ADR-012: the person's branch if they are limited to one, else the branch
  // picked with ?branch=<id> (checked against this business's branches).
  const branchView = await resolveBranchView(orgId, user, params.get("branch"));
  const branch = branchView.where;
  // What is true of the whole file, said once at its top.
  // `shown` is the statuses this list can be narrowed to; anything else in
  // `status` was not applied, so it is not claimed.
  const about = (report: string, single: string | null | undefined, count: number, shown: string[]): Array<[string, string]> => [
    ["Business", org.name ?? ""],
    ...branchAbout(branchView),
    ["Report", report],
    ...(shown.includes(status) ? [["Status shown", csvWords(status)] as [string, string]] : []),
    ...(q ? [["Search", q] as [string, string]] : []),
    ...(single ? [["Currency", single] as [string, string]] : []),
    ...(single === null && count > 0 ? [["Totals", "Not added up: the rows are in more than one currency"] as [string, string]] : []),
    ["Exported at", csvDateTime(now, zone)],
  ];

  if (type === "purchase-requests") {
    const found = await prisma.purchaseRequest.findMany({
      where: {
        orgId,
        ...branch,
        ...(status !== "all" && ["draft", "submitted", "approved", "rejected", "converted", "cancelled"].includes(status)
          ? { status: status.toUpperCase() as never }
          : {}),
        ...(q ? { OR: [{ requestNumber: icontains(q) }, { reason: icontains(q) }, { supplier: { name: icontains(q) } }] } : {}),
      },
      include: {
        supplier: { select: { name: true } },
        requestedBy: { select: { name: true } },
        items: { select: { quantity: true, estimatedUnitCost: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    // A request is worth what its lines with an estimated cost add up to; one
    // with no estimate on any line has no value to show.
    const valueOf = (row: (typeof found)[number]) =>
      row.items.some((item) => item.estimatedUnitCost != null)
        ? sum(row.items.map((item) => item.quantity * (item.estimatedUnitCost ?? 0)))
        : null;
    const rows = found.map((row) => ({
      requestNumber: row.requestNumber,
      status: csvWords(row.status),
      priority: csvWords(row.priority),
      supplier: row.supplier?.name ?? "",
      neededBy: date(row.neededBy),
      requestedBy: row.requestedBy.name ?? "",
      items: row.items.length,
      estimatedValue: csvMoney(valueOf(row)),
      createdAt: date(row.createdAt),
      reason: row.reason ?? "",
    }));
    return csvResponse(
      toCsv(rows, [
        { key: "requestNumber", label: "Request number" },
        { key: "status", label: "Status" },
        { key: "priority", label: "Priority" },
        { key: "supplier", label: "Supplier" },
        { key: "neededBy", label: "Needed by" },
        { key: "requestedBy", label: "Requested by" },
        { key: "items", label: "Number of lines" },
        { key: "estimatedValue", label: "Estimated value" },
        { key: "createdAt", label: "Created" },
        { key: "reason", label: "Reason" },
      ], {
        about: about("Purchase requests", baseCurrency, rows.length, ["draft", "submitted", "approved", "rejected", "converted", "cancelled"]),
        totals: { estimatedValue: csvMoney(sum(found.map((row) => valueOf(row) ?? 0))) },
      }),
      `purchase-requests-${today}.csv`,
    );
  }

  if (type === "purchase-orders") {
    const found = await prisma.purchaseOrder.findMany({
      where: {
        orgId,
        ...branch,
        ...(status === "overdue"
          ? { status: { in: ["ORDERED", "PARTIAL"] as never }, expectedAt: { lt: now } }
          : status === "needs-cost"
            ? { AND: [needsDetailsWhere] }
          : status !== "all" && ["draft", "ordered", "partial", "received", "cancelled"].includes(status)
            ? { status: status.toUpperCase() as never }
            : {}),
        ...(q ? { OR: [{ reference: icontains(q) }, { supplier: { name: icontains(q) } }, { items: { some: { description: icontains(q) } } }] } : {}),
      },
      include: { supplier: { select: { name: true } }, items: { select: { qtyOrdered: true, qtyReceived: true, unitCost: true } } },
      orderBy: { createdAt: "desc" },
    });
    const valueOf = (row: (typeof found)[number]) => sum(row.items.map((item) => item.qtyOrdered * item.unitCost));
    const rows = found.map((row) => ({
      reference: poNumber(row),
      status: csvWords(row.status),
      supplier: row.supplier.name,
      orderedAt: date(row.orderedAt),
      expectedAt: date(row.expectedAt),
      receivedAt: date(row.receivedAt),
      items: row.items.length,
      currency: normalizeCurrency(row.currency, baseCurrency),
      orderedValue: csvMoney(valueOf(row)),
      outstandingQty: sum(row.items.map((item) => Math.max(0, item.qtyOrdered - item.qtyReceived))),
      notes: row.notes ?? "",
    }));
    const single = rows.length ? oneCurrency(rows) : undefined;
    return csvResponse(
      toCsv(rows, [
        { key: "reference", label: "Purchase order number" },
        { key: "status", label: "Status" },
        { key: "supplier", label: "Supplier" },
        { key: "orderedAt", label: "Ordered" },
        { key: "expectedAt", label: "Expected" },
        { key: "receivedAt", label: "Received" },
        { key: "items", label: "Number of lines" },
        { key: "currency", label: "Currency" },
        { key: "orderedValue", label: "Ordered value" },
        { key: "outstandingQty", label: "Quantity still to receive" },
        { key: "notes", label: "Notes" },
      ], {
        about: about("Purchase orders", single, rows.length, ["overdue", "needs-cost", "draft", "ordered", "partial", "received", "cancelled"]),
        ...(single ? { totals: { orderedValue: csvMoney(sum(found.map(valueOf))), outstandingQty: sum(rows.map((row) => row.outstandingQty)) } } : {}),
      }),
      `purchase-orders-${today}.csv`,
    );
  }

  if (type === "goods-received") {
    const found = await prisma.goodsReceived.findMany({
      where: {
        orgId,
        ...branch,
        ...(status !== "all" && ["posted", "cancelled"].includes(status) ? { status: status.toUpperCase() as never } : {}),
        ...(q ? { OR: [{ grnNumber: icontains(q) }, { supplier: { name: icontains(q) } }, { po: { reference: icontains(q) } }] } : {}),
      },
      include: {
        supplier: { select: { name: true } },
        po: { select: { id: true, reference: true, currency: true } },
        location: { select: { name: true, code: true } },
        items: { select: { quantity: true, unitCost: true } },
      },
      orderBy: { receivedAt: "desc" },
    });
    const valueOf = (row: (typeof found)[number]) => sum(row.items.map((item) => item.quantity * item.unitCost));
    const rows = found.map((row) => ({
      grnNumber: row.grnNumber,
      status: csvWords(row.status),
      supplier: row.supplier.name,
      purchaseOrder: row.po ? poNumber(row.po) : "",
      location: `${row.location.name}${row.location.code ? ` (${row.location.code})` : ""}`,
      receivedAt: date(row.receivedAt),
      items: row.items.length,
      // A goods received note keeps no currency of its own: it is priced in
      // its purchase order's, or the home currency when it has no order.
      currency: normalizeCurrency(row.po?.currency, baseCurrency),
      value: csvMoney(valueOf(row)),
      note: row.note ?? "",
    }));
    const single = rows.length ? oneCurrency(rows) : undefined;
    return csvResponse(
      toCsv(rows, [
        { key: "grnNumber", label: "Goods received number" },
        { key: "status", label: "Status" },
        { key: "supplier", label: "Supplier" },
        { key: "purchaseOrder", label: "Purchase order number" },
        { key: "location", label: "Received into" },
        { key: "receivedAt", label: "Received" },
        { key: "items", label: "Number of lines" },
        { key: "currency", label: "Currency" },
        { key: "value", label: "Value" },
        { key: "note", label: "Note" },
      ], {
        about: about("Goods received", single, rows.length, ["posted", "cancelled"]),
        ...(single ? { totals: { value: csvMoney(sum(found.map(valueOf))) } } : {}),
      }),
      `goods-received-${today}.csv`,
    );
  }

  if (type === "supplier-bills") {
    const found = await prisma.supplierBill.findMany({
      where: {
        orgId,
        ...branch,
        ...(status === "overdue"
          ? { dueAt: { lt: now }, status: { notIn: ["PAID", "CANCELLED"] as never } }
          : status !== "all" && ["draft", "posted", "part_paid", "paid", "cancelled"].includes(status)
            ? { status: status.toUpperCase() as never }
            : {}),
        ...(q ? { OR: [{ billNumber: icontains(q) }, { supplierRef: icontains(q) }, { supplier: { name: icontains(q) } }] } : {}),
      },
      include: { supplier: { select: { name: true, tin: true } }, po: { select: { id: true, reference: true } }, grn: { select: { grnNumber: true } } },
      orderBy: { issuedAt: "desc" },
    });
    const balanceOf = (row: (typeof found)[number]) => Math.max(0, row.totalAmount - row.paidAmount);
    const rows = found.map((row) => ({
      billNumber: row.billNumber,
      supplierRef: row.supplierRef ?? "",
      status: csvWords(row.status),
      supplier: row.supplier.name,
      supplierTin: row.supplier.tin ?? "",
      linkedPo: row.po ? poNumber(row.po) : "",
      linkedGrn: row.grn?.grnNumber ?? "",
      issuedAt: date(row.issuedAt),
      dueAt: date(row.dueAt),
      currency: normalizeCurrency(row.currency, baseCurrency),
      subtotal: csvMoney(row.subtotal),
      vat: csvMoney(row.taxAmount),
      total: csvMoney(row.totalAmount),
      paid: csvMoney(row.paidAmount),
      balance: csvMoney(balanceOf(row)),
    }));
    const single = rows.length ? oneCurrency(rows) : undefined;
    return csvResponse(
      toCsv(rows, [
        { key: "billNumber", label: "Bill number" },
        { key: "supplierRef", label: "Supplier's own number" },
        { key: "status", label: "Status" },
        { key: "supplier", label: "Supplier" },
        { key: "supplierTin", label: "Supplier TIN" },
        { key: "linkedPo", label: "Purchase order number" },
        { key: "linkedGrn", label: "Goods received number" },
        { key: "issuedAt", label: "Issued" },
        { key: "dueAt", label: "Due" },
        { key: "currency", label: "Currency" },
        { key: "subtotal", label: "Subtotal" },
        { key: "vat", label: "VAT" },
        { key: "total", label: "Total" },
        { key: "paid", label: "Paid" },
        { key: "balance", label: "Balance" },
      ], {
        about: about("Supplier bills", single, rows.length, ["overdue", "draft", "posted", "part_paid", "paid", "cancelled"]),
        ...(single ? {
          totals: {
            subtotal: csvMoney(sum(found.map((row) => row.subtotal))),
            vat: csvMoney(sum(found.map((row) => row.taxAmount))),
            total: csvMoney(sum(found.map((row) => row.totalAmount))),
            paid: csvMoney(sum(found.map((row) => row.paidAmount))),
            balance: csvMoney(sum(found.map(balanceOf))),
          },
        } : {}),
      }),
      `supplier-bills-${today}.csv`,
    );
  }

  return NextResponse.json({ error: "Invalid export type" }, { status: 400 });
}
