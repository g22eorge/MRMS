import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { apiModuleDenied } from "@/lib/module-access";
import { resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { NOT_FINAL, renderLpoHtml } from "@/lib/procurement/lpo-document";
import { amount, docDate, renderProcurementHtml, type ProcurementCompany } from "@/lib/procurement/procurement-document";

export const dynamic = "force-dynamic";

type Kind = "purchase-request" | "purchase-order" | "goods-received" | "supplier-bill";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { user, orgId, org } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "PURCHASE_ORDERS");
  if (moduleDenied) return moduleDenied;
  if (!can.manageInventory(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { kind, id } = await params;
  const documentKind = kind as Kind;
  // A document of another branch is treated as not there (ADR-012).
  const branch = branchWhere(user);

  // Resolve org branding so each tenant's procurement PDFs carry their own name,
  // not a hardcoded "Eagle Info" header.
  const branding = await getDocumentBrandingSettings(orgId).catch(() => null);
  const companyName = branding?.companyName?.trim() || org.name?.trim() || "";
  // One letterhead for all four documents, logo included.
  const company: ProcurementCompany = {
    name: companyName,
    addressLines: [branding?.companyAddressLine1 ?? "", branding?.companyAddressLine2 ?? ""],
    phone: branding?.companyContacts?.trim() ?? "",
    email: branding?.companyEmail?.trim() ?? "",
    taxId: branding?.companyTaxId?.trim() ?? "",
    logoDataUri: await resolveInvoiceLogo(orgId).catch(() => undefined),
  };
  const pretty = (value: string) => value.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

  if (documentKind === "purchase-request") {
    const request = await prisma.purchaseRequest.findFirst({
      where: { id, orgId, ...branch },
      include: {
        supplier: { select: { name: true } },
        requestedBy: { select: { name: true, email: true } },
        reviewedBy: { select: { name: true, email: true } },
        convertedPo: { select: { id: true, reference: true } },
        items: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!request) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const lines = request.items.map((item) => ({
      description: item.description,
      quantity: item.quantity,
      rate: item.estimatedUnitCost ?? null,
      amount: item.quantity * (item.estimatedUnitCost ?? 0),
    }));
    const total = lines.reduce((sum, line) => sum + line.amount, 0);
    const currency = org.baseCurrency;
    return new NextResponse(renderProcurementHtml({
      company,
      title: "PURCHASE REQUEST",
      number: request.requestNumber,
      banner: request.status === "DRAFT" ? "Draft: not yet submitted" : request.status === "REJECTED" ? "Rejected" : request.status === "CANCELLED" ? "Cancelled" : null,
      headline: { label: "ESTIMATED VALUE", value: `${currency} ${amount(total)}` },
      panels: [
        {
          heading: "REQUEST",
          fields: [
            ["Requested By", request.requestedBy.name ?? request.requestedBy.email],
            ["Request Date", docDate(request.createdAt)],
            ["Needed By", docDate(request.neededBy)],
            ["Priority", pretty(request.priority)],
          ],
        },
        {
          heading: "STATUS",
          fields: [
            ["Status", pretty(request.status)],
            ["Suggested Supplier", request.supplier?.name ?? null],
            ["Reviewed By", request.reviewedBy ? request.reviewedBy.name ?? request.reviewedBy.email : null],
            ["Purchase Order", request.convertedPo ? request.convertedPo.reference ?? `PO-${request.convertedPo.id.slice(-6).toUpperCase()}` : null],
          ],
        },
      ],
      intro: "Please approve the purchase of the items listed below.",
      currency,
      lines,
      quantityLabel: "QTY",
      rateLabel: "EST. UNIT COST",
      totals: [{ label: "ESTIMATED TOTAL", value: `${currency} ${amount(total)}`, grand: true }],
      wordsAmount: total > 0 ? total : null,
      notes: [
        request.reason ? `Reason: ${request.reason}` : null,
        request.notes,
        request.reviewNote ? `Review note: ${request.reviewNote}` : null,
      ].filter(Boolean).join("\n\n") || null,
      signatures: ["REQUESTED BY", "APPROVED BY"],
      footerLabel: "Purchase Request",
    }), { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  if (documentKind === "purchase-order") {
    const order = await prisma.purchaseOrder.findFirst({
      where: { id, orgId, ...branch },
      include: {
        supplier: { select: { name: true, contactName: true, email: true, phone: true, address: true } },
        items: { orderBy: { createdAt: "asc" } },
        purchaseRequests: { select: { requestNumber: true } },
      },
    });
    if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return new NextResponse(renderLpoHtml({
      company,
      number: order.reference ?? `PO-${order.id.slice(-6).toUpperCase()}`,
      status: order.status,
      currency: order.currency || org.baseCurrency,
      lpoDate: order.orderedAt ?? order.createdAt,
      deliveryDate: order.expectedAt,
      requisitionRefs: order.purchaseRequests.map((r) => r.requestNumber),
      supplier: order.supplier,
      lines: order.items.map((item) => ({ description: item.description, quantity: item.qtyOrdered, rate: item.unitCost })),
      notes: order.notes,
    }), { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  if (documentKind === "goods-received") {
    const grn = await prisma.goodsReceived.findFirst({
      where: { id, orgId, ...branch },
      include: {
        supplier: { select: { name: true, contactName: true, email: true, phone: true } },
        po: { select: { id: true, reference: true, currency: true } },
        location: { select: { name: true, code: true } },
        createdBy: { select: { name: true, email: true } },
        items: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!grn) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const lines = grn.items.map((item) => ({ description: item.description, quantity: item.quantity, rate: item.unitCost, amount: item.quantity * item.unitCost }));
    const total = lines.reduce((sum, line) => sum + line.amount, 0);
    const currency = grn.po?.currency || org.baseCurrency;
    return new NextResponse(renderProcurementHtml({
      company,
      title: "GOODS RECEIVED NOTE",
      number: grn.grnNumber,
      banner: grn.status === "CANCELLED" ? "Cancelled" : null,
      headline: { label: "VALUE RECEIVED", value: `${currency} ${amount(total)}` },
      panels: [
        {
          heading: "SUPPLIER",
          fields: [
            ["Supplier / Company", grn.supplier.name],
            ["Contact Person", grn.supplier.contactName],
            ["Email / Telephone", [grn.supplier.email, grn.supplier.phone].filter(Boolean).join(" / ")],
            ["Delivery Note No.", null],
          ],
        },
        {
          heading: "RECEIPT DETAILS",
          fields: [
            ["Date Received", docDate(grn.receivedAt)],
            ["Purchase Order", grn.po ? grn.po.reference ?? `PO-${grn.po.id.slice(-6).toUpperCase()}` : null],
            ["Received Into", `${grn.location.name}${grn.location.code ? ` (${grn.location.code})` : ""}`],
            ["Recorded By", grn.createdBy.name ?? grn.createdBy.email],
          ],
        },
      ],
      intro: "The goods listed below were received and checked into stock.",
      currency,
      lines,
      quantityLabel: "QTY RECEIVED",
      rateLabel: "UNIT COST",
      totals: [{ label: "TOTAL VALUE RECEIVED", value: `${currency} ${amount(total)}`, grand: true }],
      wordsAmount: total,
      notes: grn.note,
      noteFields: [["Condition / discrepancies", null]],
      signatures: ["RECEIVED BY", "CHECKED BY", "DELIVERED BY (SUPPLIER)"],
      footerLabel: "Goods Received Note",
    }), { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  if (documentKind === "supplier-bill") {
    const bill = await prisma.supplierBill.findFirst({
      where: { id, orgId, ...branch },
      include: {
        supplier: { select: { name: true, contactName: true, email: true, phone: true } },
        po: { select: { id: true, reference: true } },
        grn: { select: { grnNumber: true } },
        items: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!bill) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const currency = bill.currency || org.baseCurrency;
    const balance = Math.max(0, bill.totalAmount - bill.paidAmount);
    return new NextResponse(renderProcurementHtml({
      company,
      title: "SUPPLIER BILL",
      number: bill.billNumber,
      banner: NOT_FINAL[bill.status] ?? null,
      headline: { label: balance > 0 ? "BALANCE DUE" : "AMOUNT PAID", value: `${currency} ${amount(balance > 0 ? balance : bill.paidAmount)}` },
      panels: [
        {
          heading: "SUPPLIER",
          fields: [
            ["Supplier / Company", bill.supplier.name],
            ["Supplier Invoice No.", bill.supplierRef],
            ["Contact Person", bill.supplier.contactName],
            ["Email / Telephone", [bill.supplier.email, bill.supplier.phone].filter(Boolean).join(" / ")],
          ],
        },
        {
          heading: "BILL DETAILS",
          fields: [
            ["Bill Date", docDate(bill.issuedAt)],
            ["Due Date", docDate(bill.dueAt)],
            ["Purchase Order", bill.po ? bill.po.reference ?? `PO-${bill.po.id.slice(-6).toUpperCase()}` : null],
            ["Goods Received", bill.grn?.grnNumber ?? null],
          ],
        },
      ],
      currency,
      lines: bill.items.map((item) => ({ description: item.description, quantity: item.quantity, rate: item.unitCost, amount: item.lineTotal })),
      rateLabel: "UNIT COST",
      totals: [
        { label: "Sub Total", value: amount(bill.subtotal) },
        { label: "VAT / Taxes", value: bill.taxAmount > 0 ? amount(bill.taxAmount) : "-" },
        { label: "Total", value: amount(bill.totalAmount) },
        { label: "Paid", value: amount(bill.paidAmount) },
        { label: "BALANCE DUE", value: `${currency} ${amount(balance)}`, grand: true },
      ],
      wordsAmount: bill.totalAmount,
      notes: bill.notes,
      signatures: ["PREPARED BY", "APPROVED FOR PAYMENT"],
      footerLabel: "Supplier Bill",
    }), { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  return NextResponse.json({ error: "Invalid document kind" }, { status: 400 });
}
