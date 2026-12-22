"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { readCurrencyAndRate, rowToBase, toBaseAmount } from "@/lib/currency";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { bookSupplierBill } from "@/lib/accounting/stock-books";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { deleteSupplierPayment, recordSupplierPayment, SupplierPaymentOverBalance } from "@/lib/commercial/supplier-payments";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchForNewRecord, branchWhere } from "@/lib/branches/scope";
import { withBranchParam } from "@/lib/branches/keep-branch";
import { can } from "@/lib/permissions";
import { realSuppliers } from "@/lib/inventory/purchase-details";
import { assertOrgCanMutate } from "@/lib/org-write";

import { flashError } from "@/lib/flash";
import { deleteBlobObject } from "@/lib/blob-storage";
import { dueDateFromTerms } from "@/lib/procurement/supplier-terms";
import { billEditable } from "@/lib/procurement/bill-status";
import { billWithSupplierRef, cleanSupplierRef, duplicateSupplierRefMessage, DuplicateSupplierRef } from "@/lib/procurement/supplier-ref";

async function requireInventoryManager() {
  const ctx = await requireOrgSession();
  await assertModule(ctx.orgId, "PURCHASE_ORDERS");
  if (!can.manageInventory(ctx.user)) redirect("/inventory");
  assertOrgCanMutate({ access: ctx.org.access, userRole: ctx.user.role, userAccessMode: ctx.user.accessMode, kind: "GENERAL" });
  return ctx;
}

async function generateBillNumber(orgId: string): Promise<string> {
  return nextUniversalNumber(orgId, "BILL", {
    taken: async (candidate) =>
      Boolean(await prisma.supplierBill.findFirst({ where: { billNumber: candidate }, select: { id: true } })),
  });
}

type BillLine = { description: string; quantity: number; unitCost: number };

function parseLines(raw: FormDataEntryValue | null): BillLine[] | null {
  try {
    const parsed = JSON.parse(String(raw ?? "[]")) as BillLine[];
    if (!Array.isArray(parsed)) return null;
    return parsed.map((line) => ({
      description: String(line.description ?? "").trim(),
      quantity: Math.max(0, Math.floor(Number(line.quantity))),
      unitCost: Number(line.unitCost),
    }));
  } catch {
    return null;
  }
}

/**
 * Basic 3-way match: what is billed on an order may not pass what has been
 * received on it. Everything converted to base before comparing. These figures
 * can each be in a different currency (a shilling PO, an earlier USD bill and
 * this AED one). Capped at what has been received so far, not what was
 * ordered: goods not yet delivered are not owed (owner 2026-12-08, finding 57).
 * The bill being edited is left out of what is already billed.
 */
async function poOverbillError(input: {
  orgId: string; poId: string; baseCurrency: string; subtotal: number; currency: string;
  exchangeRateToBase: number | null; exceptBillId?: string;
}): Promise<string | null> {
  const { orgId, poId, subtotal, currency } = input;
  const base = input.baseCurrency;
  const [po, poItems, priorBills] = await Promise.all([
    prisma.purchaseOrder.findFirst({ where: { id: poId, orgId }, select: { currency: true, exchangeRateToBase: true } }),
    prisma.purchaseOrderItem.findMany({ where: { poId }, select: { qtyReceived: true, unitCost: true } }),
    prisma.supplierBill.findMany({
      where: { orgId, poId, status: { not: "CANCELLED" }, ...(input.exceptBillId ? { id: { not: input.exceptBillId } } : {}) },
      select: { subtotal: true, currency: true, exchangeRateToBase: true },
    }),
  ]);
  const receivedValue = toBaseAmount({
    amount: poItems.reduce((sum, i) => sum + i.qtyReceived * i.unitCost, 0),
    currency: po?.currency ?? base, baseCurrency: base, exchangeRateToBase: po?.exchangeRateToBase ?? null,
  });
  const alreadyBilled = priorBills.reduce((sum, b) => sum + rowToBase({ amount: b.subtotal, currency: b.currency, exchangeRateToBase: b.exchangeRateToBase }, base), 0);
  const thisBillBase = toBaseAmount({ amount: subtotal, currency, baseCurrency: base, exchangeRateToBase: input.exchangeRateToBase });
  if (alreadyBilled + thisBillBase <= receivedValue + 0.01) return null;
  return receivedValue <= 0
    ? "Nothing has been received on this order yet, so there is nothing to bill. Receive the goods first."
    : `Billing ${base} ${(alreadyBilled + thisBillBase).toLocaleString()} would exceed the ${base} ${receivedValue.toLocaleString()} received on this order (already billed ${base} ${alreadyBilled.toLocaleString()})`;
}

export async function createSupplierBillAction(formData: FormData): Promise<{ id?: string; error?: string }> {
  const { orgId, session, org, user } = await requireInventoryManager();

  const supplierId = String(formData.get("supplierId") ?? "").trim();
  const poId = String(formData.get("poId") ?? "").trim() || null;
  const grnId = String(formData.get("grnId") ?? "").trim() || null;
  const supplierRef = cleanSupplierRef(formData.get("supplierRef"));
  // Validated, not trusted. This was free text, so "usdollar" would have been
  // stored as a currency and every conversion against it silently scored zero.
  const money = readCurrencyAndRate({
    currency: String(formData.get("currency") ?? org.baseCurrency).trim().toUpperCase() || org.baseCurrency,
    exchangeRate: formData.get("exchangeRate"),
    baseCurrency: org.baseCurrency,
  });
  if (money.error) return { error: money.error };
  const currency = money.currency;
  const taxAmount = Math.max(0, Number(String(formData.get("taxAmount") ?? "0").trim()) || 0);
  const issuedAtRaw = String(formData.get("issuedAt") ?? "").trim();
  const dueAtRaw = String(formData.get("dueAt") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const lines = parseLines(formData.get("items"));
  // "Save as draft": kept, but not owed or payable until it is posted.
  const draft = String(formData.get("intent") ?? "") === "draft";

  if (!supplierId) return { error: "Supplier is required" };
  if (!lines?.length) return { error: "Add at least one bill line" };
  if (lines.some((line) => !line.description || line.quantity < 1 || !Number.isFinite(line.unitCost) || line.unitCost < 0)) {
    return { error: "Every bill line needs a description, positive quantity, and valid unit cost" };
  }

  const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, orgId, ...realSuppliers }, select: { id: true, paymentTermsDays: true } });
  if (!supplier) return { error: "Supplier not found" };

  // A supplier's invoice is billed once (owner, 2026-12-23).
  const sameRef = await billWithSupplierRef(prisma, { orgId, supplierId, supplierRef });
  if (sameRef && supplierRef) return { error: duplicateSupplierRefMessage(supplierRef, sameRef.billNumber) };

  // The bill takes the branch of the goods received, else of the order
  // (ADR-012). An order or receipt of another branch is treated as not there.
  let sourceBranchId: string | null = null;
  if (poId) {
    const po = await prisma.purchaseOrder.findFirst({ where: { id: poId, orgId, ...branchWhere(user), supplierId }, select: { id: true, branchId: true } });
    if (!po) return { error: "Purchase order not found for this supplier" };
    sourceBranchId = po.branchId;
  }
  if (grnId) {
    const grn = await prisma.goodsReceived.findFirst({ where: { id: grnId, orgId, ...branchWhere(user), supplierId }, select: { id: true, poId: true, branchId: true } });
    if (!grn) return { error: "Goods received note not found for this supplier" };
    sourceBranchId = grn.branchId ?? sourceBranchId;
    if (poId && grn.poId && grn.poId !== poId) return { error: "GRN does not belong to the selected purchase order" };
  }

  const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0);
  const totalAmount = subtotal + taxAmount;
  const issuedAt = issuedAtRaw ? new Date(issuedAtRaw) : new Date();
  // No date typed: due on the supplier's terms, when it has some.
  const dueAt = dueAtRaw ? new Date(dueAtRaw) : dueDateFromTerms(issuedAt, supplier.paymentTermsDays);

  // A bill for nothing would mark the goods as billed while their cost is still to come.
  if ((poId || grnId) && subtotal <= 0) return { error: "Add what these goods cost first." };

  // M4: over-/double-billing guard (basic 3-way match).
  if (grnId) {
    const dup = await prisma.supplierBill.findFirst({
      where: { orgId, grnId, status: { not: "CANCELLED" } },
      select: { billNumber: true },
    });
    if (dup) return { error: `This goods-received note is already billed on ${dup.billNumber}` };
  }
  if (poId) {
    const over = await poOverbillError({ orgId, poId, baseCurrency: org.baseCurrency, subtotal, currency, exchangeRateToBase: money.exchangeRateToBase });
    if (over) return { error: over };
  }

  // Create inside a transaction with the guards rechecked beside the write:
  // pre-txn checks race, and two concurrent posts double-billed the same GRN.
  // Bill numbers allocate read-max, so retry on collision.
  let bill: { id: string } | null = null;
  for (let attempt = 0; attempt < 3 && !bill; attempt += 1) {
    const billNumber = await generateBillNumber(orgId);
    try {
      bill = await prisma.$transaction(async (tx) => {
        if (grnId) {
          const raced = await tx.supplierBill.findFirst({
            where: { orgId, grnId, status: { not: "CANCELLED" } },
            select: { billNumber: true },
          });
          if (raced) throw new Error(`This goods-received note is already billed on ${raced.billNumber}`);
        }
        const racedRef = await billWithSupplierRef(tx, { orgId, supplierId, supplierRef });
        if (racedRef && supplierRef) throw new DuplicateSupplierRef(duplicateSupplierRefMessage(supplierRef, racedRef.billNumber));
        const created = await tx.supplierBill.create({
          data: {
            orgId,
            branchId: await branchForNewRecord(tx, orgId, user, sourceBranchId),
            billNumber,
            status: draft ? "DRAFT" : "POSTED",
            supplierRef,
            supplierId,
            poId,
            grnId,
            currency,
            exchangeRateToBase: money.exchangeRateToBase,
            subtotal,
            taxAmount,
            totalAmount,
            issuedAt,
            dueAt,
            notes,
            createdById: session.user.id,
            items: {
              create: lines.map((line) => ({
                description: line.description,
                quantity: line.quantity,
                unitCost: line.unitCost,
                lineTotal: line.quantity * line.unitCost,
              })),
            },
          },
          select: { id: true },
        });
        // Stock books (ADR-014): stock, VAT and money owed, once posted.
        if (!draft) await bookSupplierBill(tx, { orgId, userId: session.user.id, billId: created.id });
        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && attempt < 2) continue;
      if (error instanceof DuplicateSupplierRef) return { error: error.message };
      if (error instanceof Error && error.message.startsWith("This goods-received note is already billed")) {
        return { error: error.message };
      }
      throw error;
    }
  }
  if (!bill) return { error: "Could not number the bill. Please try again." };

  await writeSystemAuditEvent({
    orgId,
    actorUserId: session.user.id,
    entityType: "SupplierBill",
    entityId: bill.id,
    action: draft ? "SUPPLIER_BILL_DRAFTED" : "SUPPLIER_BILL_CREATED",
    summary: `${draft ? "Draft: " : ""}${currency} ${totalAmount.toLocaleString()} from supplier ${supplierId}`,
  });

  revalidatePath("/inventory/supplier-bills");
  revalidatePath(`/inventory/suppliers/${supplierId}`);
  return { id: bill.id };
}

/**
 * Change a bill that nothing has been paid on: its lines, tax, dates, currency,
 * the supplier's invoice number and notes. The supplier, order and goods
 * received stay as they are; a bill entered against the wrong one is cancelled
 * and entered again. Rechecked inside the transaction, so a payment recorded at
 * the same moment is never edited underneath.
 */
export async function updateSupplierBillAction(formData: FormData): Promise<{ id?: string; error?: string }> {
  const { orgId, session, org, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  const NOT_EDITABLE = "This bill has a payment or is cancelled, so it can no longer be changed.";

  // A bill of another branch is treated as not there (ADR-012).
  const bill = await prisma.supplierBill.findFirst({
    where: { id, orgId, ...branchWhere(user) },
    select: { id: true, billNumber: true, status: true, paidAmount: true, totalAmount: true, currency: true, supplierId: true, poId: true, grnId: true },
  });
  if (!bill) return { error: "Bill not found" };
  if (!billEditable(bill)) return { error: NOT_EDITABLE };

  const supplierRef = cleanSupplierRef(formData.get("supplierRef"));
  const money = readCurrencyAndRate({
    currency: String(formData.get("currency") ?? org.baseCurrency).trim().toUpperCase() || org.baseCurrency,
    exchangeRate: formData.get("exchangeRate"),
    baseCurrency: org.baseCurrency,
  });
  if (money.error) return { error: money.error };
  const currency = money.currency;
  const taxAmount = Math.max(0, Number(String(formData.get("taxAmount") ?? "0").trim()) || 0);
  const issuedAtRaw = String(formData.get("issuedAt") ?? "").trim();
  const dueAtRaw = String(formData.get("dueAt") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const lines = parseLines(formData.get("items"));
  if (!lines?.length) return { error: "Add at least one bill line" };
  if (lines.some((line) => !line.description || line.quantity < 1 || !Number.isFinite(line.unitCost) || line.unitCost < 0)) {
    return { error: "Every bill line needs a description, positive quantity, and valid unit cost" };
  }
  if (!issuedAtRaw) return { error: "Enter the bill date." };

  const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0);
  const totalAmount = subtotal + taxAmount;
  if ((bill.poId || bill.grnId) && subtotal <= 0) return { error: "Add what these goods cost first." };
  const issuedAt = new Date(issuedAtRaw);
  const dueAt = dueAtRaw ? new Date(dueAtRaw) : null;

  const sameRef = await billWithSupplierRef(prisma, { orgId, supplierId: bill.supplierId, supplierRef, exceptBillId: bill.id });
  if (sameRef && supplierRef) return { error: duplicateSupplierRefMessage(supplierRef, sameRef.billNumber) };
  if (bill.poId) {
    const over = await poOverbillError({ orgId, poId: bill.poId, baseCurrency: org.baseCurrency, subtotal, currency, exchangeRateToBase: money.exchangeRateToBase, exceptBillId: bill.id });
    if (over) return { error: over };
  }

  try {
    await prisma.$transaction(async (tx) => {
      const racedRef = await billWithSupplierRef(tx, { orgId, supplierId: bill.supplierId, supplierRef, exceptBillId: bill.id });
      if (racedRef && supplierRef) throw new DuplicateSupplierRef(duplicateSupplierRefMessage(supplierRef, racedRef.billNumber));
      const claimed = await tx.supplierBill.updateMany({
        where: { id: bill.id, orgId, status: { in: ["DRAFT", "POSTED"] }, paidAmount: 0 },
        data: { supplierRef, currency, exchangeRateToBase: money.exchangeRateToBase, subtotal, taxAmount, totalAmount, issuedAt, dueAt, notes },
      });
      if (claimed.count === 0) throw new BillNotEditable(NOT_EDITABLE);
      await tx.supplierBillItem.deleteMany({ where: { billId: bill.id } });
      await tx.supplierBillItem.createMany({
        data: lines.map((line) => ({
          billId: bill.id,
          description: line.description,
          quantity: line.quantity,
          unitCost: line.unitCost,
          lineTotal: line.quantity * line.unitCost,
        })),
      });
      await bookSupplierBill(tx, { orgId, userId: session.user.id, billId: bill.id, replace: true });
    });
  } catch (error) {
    if (error instanceof DuplicateSupplierRef || error instanceof BillNotEditable) return { error: error.message };
    throw error;
  }

  await writeSystemAuditEvent({
    orgId,
    actorUserId: session.user.id,
    entityType: "SupplierBill",
    entityId: bill.id,
    action: "SUPPLIER_BILL_EDITED",
    summary: `Bill ${bill.billNumber} changed from ${bill.currency} ${bill.totalAmount.toLocaleString()} to ${currency} ${totalAmount.toLocaleString()}`,
  });
  revalidatePath("/inventory/supplier-bills");
  revalidatePath("/inventory/supplier-bills/[id]", "page");
  return { id: bill.id };
}

class BillNotEditable extends Error {}

/** Post a draft: from now it is owed, payable and in the VAT return. */
export async function postSupplierBillAction(formData: FormData): Promise<void> {
  const { orgId, session, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;
  const posted = await prisma.$transaction(async (tx) => {
    const claimed = await tx.supplierBill.updateMany({
      where: { id, orgId, ...branchWhere(user), status: "DRAFT" },
      data: { status: "POSTED" },
    });
    if (claimed.count > 0) await bookSupplierBill(tx, { orgId, userId: session.user.id, billId: id });
    return claimed;
  });
  if (posted.count > 0) {
    await writeSystemAuditEvent({ orgId, actorUserId: session.user.id, entityType: "SupplierBill", entityId: id, action: "SUPPLIER_BILL_POSTED", summary: `Supplier bill ${id} posted` });
  }
  revalidatePath("/inventory/supplier-bills");
  revalidatePath("/inventory/supplier-bills/[id]", "page");
}

export async function cancelSupplierBillAction(formData: FormData): Promise<void> {
  const { orgId, session, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;

  // A bill of another branch is treated as not there (ADR-012).
  const result = await prisma.$transaction(async (tx) => {
    const claimed = await tx.supplierBill.updateMany({
      where: { id, orgId, ...branchWhere(user), paidAmount: 0 },
      data: { status: "CANCELLED" },
    });
    // What it booked to stock and money owed comes out again.
    if (claimed.count > 0) await bookSupplierBill(tx, { orgId, userId: session.user.id, billId: id, replace: true });
    return claimed;
  });
  if (result.count > 0) {
    await writeSystemAuditEvent({ orgId, actorUserId: session.user.id, entityType: "SupplierBill", entityId: id, action: "SUPPLIER_BILL_CANCELLED", summary: `Supplier bill ${id} cancelled` });
  }

  revalidatePath("/inventory/supplier-bills");
  revalidatePath(`/inventory/supplier-bills/${id}`);
}

export async function createSupplierPaymentAction(formData: FormData): Promise<void> {
  const { orgId, session, org, user } = await requireInventoryManager();
  const billId = String(formData.get("billId") ?? "").trim();
  const amount = Number(String(formData.get("amount") ?? "0").trim());
  const method = String(formData.get("method") ?? "CASH").trim().toUpperCase();
  const reference = String(formData.get("reference") ?? "").trim() || null;
  const paidAtRaw = String(formData.get("paidAt") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim() || null;
  // What actually left the bank, and what the charges were. Both in base
  // currency, because that is what the statement shows.
  const feeRaw = String(formData.get("feeAmount") ?? "").replace(/,/g, "").trim();
  const sentRaw = String(formData.get("baseAmountSent") ?? "").replace(/,/g, "").trim();
  const feeAmount = feeRaw ? Number(feeRaw) : null;
  const baseAmountSent = sentRaw ? Number(sentRaw) : null;

  if (!billId) return;
  if (!Number.isFinite(amount) || amount <= 0) {
    redirect(withBranchParam(`/inventory/supplier-bills?error=${encodeURIComponent("Enter a payment amount greater than zero.")}`, formData));
  }

  const billPath = `/inventory/supplier-bills/${billId}`;
  const NOT_THERE = "This bill is cancelled or no longer exists, so the payment was not recorded.";
  // A bill of another branch is treated as not there (ADR-012).
  const ownBill = await prisma.supplierBill.findFirst({ where: { id: billId, orgId, ...branchWhere(user) }, select: { id: true } });
  if (!ownBill) redirect(flashError(billPath, NOT_THERE));
  const OVER = "That payment is more than the balance still owed on this bill.";
  const result = await prisma
    .$transaction((tx) =>
      recordSupplierPayment(tx, {
        orgId,
        userId: session.user.id,
        billId,
        amount,
        baseCurrency: org.baseCurrency,
        method,
        reference,
        paidAt: paidAtRaw ? new Date(paidAtRaw) : undefined,
        note,
        feeAmount,
        baseAmountSent,
        actor: user,
      }),
    )
    .catch((err) => {
      if (err instanceof SupplierPaymentOverBalance) return { status: "OVER_BALANCE" as const, balance: 0, currency: "" };
      throw err;
    });
  if (result.status === "NOT_FOUND") redirect(flashError(billPath, NOT_THERE));
  if (result.status === "OVER_BALANCE") redirect(flashError(billPath, OVER));
  if (result.status === "DUPLICATE") redirect(flashError(billPath, "This payment was already recorded a moment ago."));
  const paid = result.status === "RECORDED" ? result : null;

  if (paid) {
    await writeSystemAuditEvent({
      orgId,
      actorUserId: session.user.id,
      entityType: "SupplierBill",
      entityId: billId,
      action: "SUPPLIER_PAYMENT_RECORDED",
      summary: `Supplier payment ${paid.currency} ${amount.toLocaleString()} on bill ${billId}`,
    });
  }

  revalidatePath("/inventory/supplier-bills");
  revalidatePath(`/inventory/supplier-bills/${billId}`);
}

export async function deleteSupplierPaymentAction(formData: FormData): Promise<void> {
  const { orgId, session, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  const billId = String(formData.get("billId") ?? "").trim();
  if (!id || !billId) return;
  // A bill of another branch is treated as not there (ADR-012).
  const ownBill = await prisma.supplierBill.findFirst({ where: { id: billId, orgId, ...branchWhere(user) }, select: { id: true } });
  if (!ownBill) return;

  const deleted = await prisma.$transaction((tx) => deleteSupplierPayment(tx, { orgId, userId: session.user.id, billId, paymentId: id }));
  // Only audit a deletion that actually happened.
  if (deleted) await writeSystemAuditEvent({
    orgId,
    actorUserId: session.user.id,
    entityType: "SupplierPayment",
    entityId: id,
    action: "SUPPLIER_PAYMENT_DELETED",
    summary: `Supplier payment deleted on bill ${billId}`,
  }).catch(() => {});

  revalidatePath("/inventory/supplier-bills");
  revalidatePath(`/inventory/supplier-bills/${billId}`);
}

/** Remove a paper kept with a bill, and the stored file with it. */
export async function deleteSupplierBillFileAction(formData: FormData): Promise<void> {
  const { orgId, session, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "");
  const file = await prisma.supplierBillFile.findFirst({
    where: { id, orgId, bill: { orgId, ...branchWhere(user) } },
    select: { id: true, billId: true, url: true, storageKey: true, fileName: true, bill: { select: { billNumber: true } } },
  });
  if (!file) return;
  await prisma.supplierBillFile.deleteMany({ where: { id: file.id, orgId } });
  await deleteBlobObject(file.storageKey || file.url).catch(() => undefined);
  await writeSystemAuditEvent({
    orgId, actorUserId: session.user.id, entityType: "SupplierBill", entityId: file.billId,
    action: "SUPPLIER_BILL_FILE_REMOVED", summary: `${file.fileName} removed from bill ${file.bill.billNumber}`,
  });
  revalidatePath("/inventory/supplier-bills/[id]", "page");
}
