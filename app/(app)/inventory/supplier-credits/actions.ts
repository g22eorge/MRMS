"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchForNewRecord, branchWhere } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { realSuppliers } from "@/lib/inventory/purchase-details";
import { assertOrgCanMutate } from "@/lib/org-write";
import { flash, flashError } from "@/lib/flash";
import { readCurrencyAndRate } from "@/lib/currency";
import { cleanSupplierRef } from "@/lib/procurement/supplier-ref";
import {
  issueSupplierCredit, recordSupplierRefund, SupplierCreditRefused, applySupplierCredit, type CreditLine,
} from "@/lib/procurement/supplier-credits";

async function requireInventoryManager() {
  const ctx = await requireOrgSession();
  await assertModule(ctx.orgId, "PURCHASE_ORDERS");
  if (!can.manageInventory(ctx.user)) redirect("/inventory");
  assertOrgCanMutate({ access: ctx.org.access, userRole: ctx.user.role, userAccessMode: ctx.user.accessMode, kind: "GENERAL" });
  return ctx;
}

function parseLines(raw: FormDataEntryValue | null): CreditLine[] | null {
  try {
    const parsed = JSON.parse(String(raw ?? "[]")) as CreditLine[];
    if (!Array.isArray(parsed)) return null;
    return parsed.map((line) => ({
      description: String(line.description ?? "").trim(),
      quantity: Math.max(0, Math.floor(Number(line.quantity))),
      unitCost: Number(line.unitCost),
      grnItemId: line.grnItemId ? String(line.grnItemId) : null,
      serials: Array.isArray(line.serials) ? line.serials.map(String) : [],
    }));
  } catch {
    return null;
  }
}

export async function createSupplierCreditAction(formData: FormData): Promise<{ id?: string; error?: string }> {
  const { orgId, session, org, user } = await requireInventoryManager();
  const billId = String(formData.get("billId") ?? "").trim() || null;
  let supplierId = String(formData.get("supplierId") ?? "").trim();
  const supplierRef = cleanSupplierRef(formData.get("supplierRef"));
  const reason = String(formData.get("reason") ?? "").trim() || null;
  const issuedAtRaw = String(formData.get("issuedAt") ?? "").trim();
  const taxAmount = Math.max(0, Number(String(formData.get("taxAmount") ?? "0").trim()) || 0);
  const lines = parseLines(formData.get("items"));
  if (!lines?.length) return { error: "Add at least one line." };
  if (lines.some((line) => !line.description || line.quantity < 1 || !Number.isFinite(line.unitCost) || line.unitCost < 0)) {
    return { error: "Every line needs a description, a quantity and a cost." };
  }

  // On a bill: its supplier, currency, rate and branch. A bill of another branch is treated as not there (ADR-012).
  let currency: string;
  let exchangeRateToBase: number | null;
  let sourceBranchId: string | null = null;
  if (billId) {
    const bill = await prisma.supplierBill.findFirst({
      where: { id: billId, orgId, ...branchWhere(user) },
      select: { supplierId: true, currency: true, exchangeRateToBase: true, branchId: true },
    });
    if (!bill) return { error: "Bill not found." };
    supplierId = bill.supplierId;
    currency = bill.currency;
    exchangeRateToBase = bill.exchangeRateToBase;
    sourceBranchId = bill.branchId;
  } else {
    const money = readCurrencyAndRate({
      currency: String(formData.get("currency") ?? org.baseCurrency).trim().toUpperCase() || org.baseCurrency,
      exchangeRate: formData.get("exchangeRate"),
      baseCurrency: org.baseCurrency,
    });
    if (money.error) return { error: money.error };
    currency = money.currency;
    exchangeRateToBase = money.exchangeRateToBase;
  }
  if (!supplierId) return { error: "Choose the supplier." };
  const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, orgId, ...realSuppliers }, select: { id: true, name: true } });
  if (!supplier) return { error: "Supplier not found." };

  let created: { id: string; usedOnBill: number; creditNumber: string } | null = null;
  for (let attempt = 0; attempt < 3 && !created; attempt += 1) {
    const creditNumber = await nextUniversalNumber(orgId, "SCN", {
      taken: async (candidate) => Boolean(await prisma.supplierCredit.findFirst({ where: { creditNumber: candidate }, select: { id: true } })),
    });
    try {
      const result = await prisma.$transaction(async (tx) =>
        issueSupplierCredit(tx, {
          orgId,
          userId: session.user.id,
          branchId: await branchForNewRecord(tx, orgId, user, sourceBranchId),
          creditNumber,
          supplierId,
          billId,
          supplierRef,
          currency,
          exchangeRateToBase,
          taxAmount,
          reason,
          issuedAt: issuedAtRaw ? new Date(issuedAtRaw) : new Date(),
          lines,
        }),
      );
      created = { ...result, creditNumber };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && attempt < 2) continue;
      if (error instanceof SupplierCreditRefused) return { error: error.message };
      throw error;
    }
  }
  if (!created) return { error: "Could not number the credit note. Please try again." };

  const total = lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0) + taxAmount;
  await writeSystemAuditEvent({
    orgId,
    actorUserId: session.user.id,
    entityType: "SupplierCredit",
    entityId: created.id,
    action: "SUPPLIER_CREDIT_ISSUED",
    summary: `${created.creditNumber}: ${currency} ${total.toLocaleString()} from ${supplier.name}${created.usedOnBill > 0 ? `, ${currency} ${created.usedOnBill.toLocaleString()} used on its bill` : ""}`,
  });
  revalidatePath("/inventory/supplier-credits");
  revalidatePath("/inventory/supplier-bills");
  return { id: created.id };
}

/** Use what is left of a credit note on one of the supplier's open bills. */
export async function applySupplierCreditAction(formData: FormData): Promise<void> {
  const { orgId, session, user } = await requireInventoryManager();
  const creditId = String(formData.get("creditId") ?? "").trim();
  const billId = String(formData.get("billId") ?? "").trim();
  const amount = Number(String(formData.get("amount") ?? "").replace(/,/g, "").trim());
  const back = String(formData.get("back") ?? "") || `/inventory/supplier-credits/${creditId}`;
  const safeBack = back.startsWith("/inventory/") ? back : "/inventory/supplier-credits";

  // Both of this person's branch, or treated as not there (ADR-012).
  const [credit, bill] = await Promise.all([
    prisma.supplierCredit.findFirst({ where: { id: creditId, orgId, ...branchWhere(user) }, select: { id: true, creditNumber: true } }),
    prisma.supplierBill.findFirst({ where: { id: billId, orgId, ...branchWhere(user) }, select: { id: true, billNumber: true, currency: true } }),
  ]);
  if (!credit || !bill) redirect(flashError(safeBack, "Choose a credit note and an open bill."));
  try {
    await prisma.$transaction((tx) => applySupplierCredit(tx, { orgId, userId: session.user.id, creditId: credit.id, billId: bill.id, amount }));
  } catch (error) {
    if (error instanceof SupplierCreditRefused) redirect(flashError(safeBack, error.message));
    throw error;
  }
  await writeSystemAuditEvent({
    orgId, actorUserId: session.user.id, entityType: "SupplierCredit", entityId: credit.id,
    action: "SUPPLIER_CREDIT_USED", summary: `${bill.currency} ${amount.toLocaleString()} of ${credit.creditNumber} used on bill ${bill.billNumber}`,
  });
  revalidatePath("/inventory/supplier-credits/[id]", "page");
  revalidatePath("/inventory/supplier-bills/[id]", "page");
  revalidatePath("/inventory/supplier-bills");
  redirect(flash(safeBack, "Credit used on the bill"));
}

/** The supplier paid back what is left on a credit note. */
export async function recordSupplierRefundAction(formData: FormData): Promise<void> {
  const { orgId, session, org, user } = await requireInventoryManager();
  const creditId = String(formData.get("creditId") ?? "").trim();
  const amount = Number(String(formData.get("amount") ?? "").replace(/,/g, "").trim());
  const method = String(formData.get("method") ?? "CASH").trim().toUpperCase();
  const reference = String(formData.get("reference") ?? "").trim() || null;
  const receivedRaw = String(formData.get("receivedAt") ?? "").trim();
  const back = `/inventory/supplier-credits/${creditId}`;

  const credit = await prisma.supplierCredit.findFirst({ where: { id: creditId, orgId, ...branchWhere(user) }, select: { id: true, creditNumber: true, currency: true } });
  if (!credit) redirect(flashError("/inventory/supplier-credits", "Credit note not found."));
  try {
    await prisma.$transaction((tx) => recordSupplierRefund(tx, {
      orgId, userId: session.user.id, creditId: credit.id, amount, baseCurrency: org.baseCurrency,
      method, reference, receivedAt: receivedRaw ? new Date(receivedRaw) : undefined,
    }));
  } catch (error) {
    if (error instanceof SupplierCreditRefused) redirect(flashError(back, error.message));
    throw error;
  }
  await writeSystemAuditEvent({
    orgId, actorUserId: session.user.id, entityType: "SupplierCredit", entityId: credit.id,
    action: "SUPPLIER_REFUND_RECEIVED", summary: `${credit.currency} ${amount.toLocaleString()} refunded on ${credit.creditNumber}`,
  });
  revalidatePath("/inventory/supplier-credits/[id]", "page");
  revalidatePath("/inventory/supplier-credits");
  redirect(flash(back, "Refund saved"));
}
