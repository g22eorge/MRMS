import type { PaymentMethod } from "@prisma/client";
import { recordInvoicePayment } from "@/lib/commercial/invoice-payments";
import { WITHHOLDING_RATE } from "@/lib/finance/expense-books";
import { paidOnFromInput } from "@/lib/commercial/payment-date";
import { overBalanceMessage } from "@/lib/commercial/payment-refusals";
import { prisma } from "@/lib/prisma";
import { orgDb } from "@/lib/db";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { can } from "@/lib/permissions";

const PAYMENT_METHODS: PaymentMethod[] = ["CASH", "MOBILE_MONEY", "BANK_TRANSFER", "CARD", "OTHER"];
import { revalidatePath } from "next/cache";
import { apiModuleDenied } from "@/lib/module-access";
import { branchLimit, branchWhere } from "@/lib/branches/scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { user, org: orgSession } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(user?.orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  if (!(can.approveInvoices(user) || ["ADMIN", "OPS", "FINANCE"].includes(user.role))) {
    return new Response("Unauthorized", { status: 403 });
  }
  try {
    assertOrgCanMutate({ access: orgSession.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Workspace is read-only.";
    return new Response(message, { status: 403 });
  }
  const orgId = user.orgId;
  if (!orgId) return new Response("No organization", { status: 400 });

  const body = await request.json();
  const invoiceId = body.invoiceId;
  const rawAmount = String(body.amount ?? "").replace(/,/g, "").trim();
  const amount = Number(rawAmount);
  const methodRaw = String(body.method ?? "CASH").trim();
  const reference = String(body.reference ?? "").trim().slice(0, 120) || null;
  // Tax the client withheld (6% WHT): no cash, no receipt, posts to Other Receivables.
  const taxWithheld = body.taxWithheld === true;

  if (!invoiceId || !amount || amount <= 0) {
    return new Response("Invalid input", { status: 400 });
  }
  const paidOn = paidOnFromInput(typeof body.paidOn === "string" ? body.paidOn : "");
  if (!paidOn.ok) return new Response(paidOn.error, { status: 400 });

  // More than the tax rate is a discount under another name (ADR-016).
  if (taxWithheld && !can.changePrices(user)) {
    const invoice = await prisma.invoice.findFirst({ where: { id: String(invoiceId), orgId }, select: { totalAmount: true, payments: { where: { kind: "ADJUSTMENT" }, select: { amount: true } } } });
    const already = invoice?.payments.reduce((sum, payment) => sum + payment.amount, 0) ?? 0;
    if (invoice && already + amount > invoice.totalAmount * WITHHOLDING_RATE + 1) {
      return new Response("Tax withheld cannot be more than 6% of the invoice.", { status: 403 });
    }
  }

  // Staff limited to a branch take payments on that branch's invoices only
  // (ADR-012); one of another branch is "not found", like one of another business.
  if (branchLimit(user)) {
    const seen = await prisma.invoice.findFirst({ where: { id: String(invoiceId), orgId, ...branchWhere(user) }, select: { id: true } });
    if (!seen) return new Response("Invoice not found", { status: 404 });
  }

  const db = orgDb(orgId);
  const org = await db.organization.findFirst({ where: { id: orgId }, select: { baseCurrency: true } });
  const baseCurrency = org?.baseCurrency ?? "UGX";

  const methodUpper = methodRaw.toUpperCase();
  const method: PaymentMethod = (PAYMENT_METHODS as string[]).includes(methodUpper)
    ? (methodUpper as PaymentMethod)
    : "OTHER";
  const rawRate = String(body.exchangeRateToBase ?? "").replace(/,/g, "").trim();

  try {
    // Lock, balance check, duplicate check, receipt and paid state:
    // lib/commercial/invoice-payments.ts.
    const result = await prisma.$transaction((tx) =>
      recordInvoicePayment(tx, {
        orgId,
        userId: user.id,
        baseCurrency,
        invoiceId,
        amount,
        exchangeRateToBase: rawRate ? Number(rawRate) : null,
        method,
        reference,
        receivedAt: paidOn.at,
        taxWithheld,
      }),
    );
    if (result.status === "NOT_FOUND") return new Response("Invoice not found", { status: 404 });
    if (result.status === "RATE_REQUIRED") return new Response("Exchange rate is required for a foreign-currency payment", { status: 400 });
    if (result.status === "OVER_BALANCE") return new Response(overBalanceMessage(result), { status: 400 });

    revalidatePath(`/documents/invoices/${invoiceId}`);
    revalidatePath("/documents/invoices");

    return Response.json({ ok: true, redirect: `/documents/invoices/${invoiceId}` });
  } catch (err) {
    console.error("Payment failed:", err);
    return new Response("Failed to process payment", { status: 500 });
  }
}