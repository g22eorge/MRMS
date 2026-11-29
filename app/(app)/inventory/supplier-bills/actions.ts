"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { effectiveRateFromSettlement, readCurrencyAndRate, rowToBase, toBaseAmount } from "@/lib/currency";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { postSupplierPayment, postSupplierTransferFee } from "@/lib/accounting/post";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { assertOrgCanMutate } from "@/lib/org-write";

import { findRecentDuplicate } from "@/lib/dedup";
import { flashError } from "@/lib/flash";

// Thrown inside a payment transaction so the whole payment rolls back.
class SupplierPaymentRefused extends Error {}
async function requireInventoryManager() {
  const ctx = await requireOrgSession();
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

export async function createSupplierBillAction(formData: FormData): Promise<{ id?: string; error?: string }> {
  const { orgId, session, org } = await requireInventoryManager();

  const supplierId = String(formData.get("supplierId") ?? "").trim();
  const poId = String(formData.get("poId") ?? "").trim() || null;
  const grnId = String(formData.get("grnId") ?? "").trim() || null;
  const supplierRef = String(formData.get("supplierRef") ?? "").trim() || null;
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

  if (!supplierId) return { error: "Supplier is required" };
  if (!lines?.length) return { error: "Add at least one bill line" };
  if (lines.some((line) => !line.description || line.quantity < 1 || !Number.isFinite(line.unitCost) || line.unitCost < 0)) {
    return { error: "Every bill line needs a description, positive quantity, and valid unit cost" };
  }

  const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, orgId }, select: { id: true } });
  if (!supplier) return { error: "Supplier not found" };

  if (poId) {
    const po = await prisma.purchaseOrder.findFirst({ where: { id: poId, orgId, supplierId }, select: { id: true } });
    if (!po) return { error: "Purchase order not found for this supplier" };
  }
  if (grnId) {
    const grn = await prisma.goodsReceived.findFirst({ where: { id: grnId, orgId, supplierId }, select: { id: true, poId: true } });
    if (!grn) return { error: "Goods received note not found for this supplier" };
    if (poId && grn.poId && grn.poId !== poId) return { error: "GRN does not belong to the selected purchase order" };
  }

  const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0);
  const totalAmount = subtotal + taxAmount;

  // M4: over-/double-billing guard (basic 3-way match).
  if (grnId) {
    const dup = await prisma.supplierBill.findFirst({
      where: { orgId, grnId, status: { not: "CANCELLED" } },
      select: { billNumber: true },
    });
    if (dup) return { error: `This goods-received note is already billed on ${dup.billNumber}` };
  }
  if (poId) {
    const [po, poItems, priorBills] = await Promise.all([
      prisma.purchaseOrder.findUnique({ where: { id: poId }, select: { currency: true, exchangeRateToBase: true } }),
      prisma.purchaseOrderItem.findMany({ where: { poId }, select: { qtyOrdered: true, unitCost: true } }),
      prisma.supplierBill.findMany({
        where: { orgId, poId, status: { not: "CANCELLED" } },
        select: { subtotal: true, currency: true, exchangeRateToBase: true },
      }),
    ]);
    // Everything converted to base before comparing. These three figures can
    // each be in a different currency — a shilling PO, an earlier USD bill and
    // this AED one — and the old check added them together as bare numbers,
    // then labelled the result with whichever currency happened to be current.
    const base = org.baseCurrency;
    const poValue = toBaseAmount({
      amount: poItems.reduce((sum, i) => sum + i.qtyOrdered * i.unitCost, 0),
      currency: po?.currency ?? base, baseCurrency: base, exchangeRateToBase: po?.exchangeRateToBase ?? null,
    });
    const alreadyBilled = priorBills.reduce((sum, b) => sum + rowToBase({ amount: b.subtotal, currency: b.currency, exchangeRateToBase: b.exchangeRateToBase }, base), 0);
    const thisBillBase = toBaseAmount({ amount: subtotal, currency, baseCurrency: base, exchangeRateToBase: money.exchangeRateToBase });
    if (poValue > 0 && alreadyBilled + thisBillBase > poValue + 0.01) {
      return {
        error: `Billing ${base} ${(alreadyBilled + thisBillBase).toLocaleString()} would exceed the PO value of ${base} ${poValue.toLocaleString()} (already billed ${base} ${alreadyBilled.toLocaleString()})`,
      };
    }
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
        return tx.supplierBill.create({
          data: {
            orgId,
            billNumber,
            supplierRef,
            supplierId,
            poId,
            grnId,
            currency,
            exchangeRateToBase: money.exchangeRateToBase,
            subtotal,
            taxAmount,
            totalAmount,
            issuedAt: issuedAtRaw ? new Date(issuedAtRaw) : new Date(),
            dueAt: dueAtRaw ? new Date(dueAtRaw) : null,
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
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && attempt < 2) continue;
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
    action: "SUPPLIER_BILL_CREATED",
    summary: `${currency} ${totalAmount.toLocaleString()} from supplier ${supplierId}`,
  });

  revalidatePath("/inventory/supplier-bills");
  revalidatePath(`/inventory/suppliers/${supplierId}`);
  return { id: bill.id };
}

export async function cancelSupplierBillAction(formData: FormData): Promise<void> {
  const { orgId, session } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;

  const result = await prisma.supplierBill.updateMany({
    where: { id, orgId, paidAmount: 0 },
    data: { status: "CANCELLED" },
  });
  if (result.count > 0) {
    await writeSystemAuditEvent({ orgId, actorUserId: session.user.id, entityType: "SupplierBill", entityId: id, action: "SUPPLIER_BILL_CANCELLED", summary: `Supplier bill ${id} cancelled` });
  }

  revalidatePath("/inventory/supplier-bills");
  revalidatePath(`/inventory/supplier-bills/${id}`);
}

function nextBillStatus(totalAmount: number, paidAmount: number) {
  if (paidAmount <= 0) return "POSTED" as const;
  if (paidAmount >= totalAmount) return "PAID" as const;
  return "PART_PAID" as const;
}

export async function createSupplierPaymentAction(formData: FormData): Promise<void> {
  const { orgId, session, org } = await requireInventoryManager();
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
    redirect(`/inventory/supplier-bills?error=${encodeURIComponent("Enter a payment amount greater than zero.")}`);
  }

  // postSupplierPayment writes to the C5 ledger inside the txn — ensure schema first.

  const billPath = `/inventory/supplier-bills/${billId}`;
  let paid: { currency: string } | null;
  try {
    paid = await prisma.$transaction(async (tx) => {
      const bill = await tx.supplierBill.findFirst({
        where: { id: billId, orgId, status: { not: "CANCELLED" } },
        select: { id: true, totalAmount: true, paidAmount: true, currency: true },
      });
      if (!bill) return null;

      const balance = bill.totalAmount - bill.paidAmount;
      if (amount > balance) {
        throw new SupplierPaymentRefused("That payment is more than the balance still owed on this bill.");
      }

      // Paying a supplier bill twice overstates what we have paid out and throws
      // the bill's balance off, so the same amount arriving twice in seconds is
      // treated as one submission.
      const dup = await findRecentDuplicate(tx.supplierPayment, {
        orgId, billId, amount, createdById: session.user.id,
      });
      if (dup) throw new SupplierPaymentRefused("This payment was already recorded a moment ago.");

      const payCurrency = bill.currency || org.baseCurrency;

      // The rate is derived from the settlement, never typed and never fetched:
      // what a transfer actually costs is the bank's rate plus a spread that no
      // public feed publishes, and it is already implied by what left the account.
      const settledRate = payCurrency === org.baseCurrency
        ? null
        : effectiveRateFromSettlement({ amount, baseAmountSent, feeAmount });
      // Base value of the goods themselves, excluding the charge.
      const goodsBase = payCurrency === org.baseCurrency
        ? amount
        : settledRate
          ? amount * settledRate
          : Math.max(0, (baseAmountSent ?? 0) - (feeAmount ?? 0));

      const supplierPayment = await tx.supplierPayment.create({
        data: {
          orgId,
          billId,
          currency: payCurrency,
          exchangeRateToBase: settledRate,
          amount,
          feeAmount: Number.isFinite(feeAmount as number) && (feeAmount as number) > 0 ? feeAmount : null,
          baseAmountSent: Number.isFinite(baseAmountSent as number) && (baseAmountSent as number) > 0 ? baseAmountSent : null,
          method: method as never,
          reference,
          paidAt: paidAtRaw ? new Date(paidAtRaw) : new Date(),
          note,
          createdById: session.user.id,
        },
        select: { id: true, paidAt: true },
      });
      // Atomic increment, then re-check: a second concurrent payment waits on
      // the row lock, sees the first one's total, and is refused on overpay.
      const updated = await tx.supplierBill.update({
        where: { id: billId },
        data: { paidAmount: { increment: amount } },
        select: { paidAmount: true, totalAmount: true },
      });
      if (updated.paidAmount > updated.totalAmount + 0.005) {
        throw new SupplierPaymentRefused("That payment is more than the balance still owed on this bill.");
      }
      await tx.supplierBill.update({
        where: { id: billId },
        data: { status: nextBillStatus(updated.totalAmount, updated.paidAmount) },
      });
      // C5: cash-basis ledger post — Dr Cost of Sales, Cr Cash.
      // The ledger is kept in base currency. Posting `amount` directly put AED
      // 1,000 into the books as 1,000 shillings.
      await postSupplierPayment(tx, {
        orgId,
        userId: session.user.id,
        amount: goodsBase,
        method,
        date: supplierPayment.paidAt ?? undefined,
        reference: `supplier-pay:${supplierPayment.id}`,
        description: `Supplier payment on bill ${billId}`,
      });
      // The charge is a finance cost, posted apart from the goods so cost of
      // sales stays the cost of what was bought.
      if (feeAmount && feeAmount > 0) {
        await postSupplierTransferFee(tx, {
          orgId,
          userId: session.user.id,
          amount: feeAmount,
          method,
          date: supplierPayment.paidAt ?? undefined,
          reference: `supplier-fee:${supplierPayment.id}`,
          description: `Transfer charge on bill ${billId}`,
        });
      }
      return { currency: bill.currency || org.baseCurrency };
    });
  } catch (err) {
    if (err instanceof SupplierPaymentRefused) redirect(flashError(billPath, err.message));
    throw err;
  }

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
  const { orgId, session } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  const billId = String(formData.get("billId") ?? "").trim();
  if (!id || !billId) return;

  const deleted = await prisma.$transaction(async (tx) => {
    const payment = await tx.supplierPayment.findFirst({ where: { id, orgId, billId }, select: { id: true, amount: true } });
    if (!payment) return false;

    const bill = await tx.supplierBill.findFirst({ where: { id: billId, orgId }, select: { id: true, totalAmount: true, paidAmount: true, status: true } });
    if (!bill || bill.status === "CANCELLED") return false;

    await tx.supplierPayment.delete({ where: { id: payment.id } });
    const nextPaid = Math.max(0, bill.paidAmount - payment.amount);
    await tx.supplierBill.update({
      where: { id: billId },
      data: {
        paidAmount: nextPaid,
        status: nextBillStatus(bill.totalAmount, nextPaid),
      },
    });
    // Reverse this payment's ledger post (and its fee post, same key family)
    // or the P&L keeps money that no longer exists.
    const { reverseJournalEntry } = await import("@/lib/accounting/post");
    await reverseJournalEntry(tx, {
      orgId,
      userId: session.user.id,
      originalReference: `supplier-pay:${payment.id}`,
      description: `Reversal — supplier payment deleted (bill ${billId})`,
    });
    await reverseJournalEntry(tx, {
      orgId,
      userId: session.user.id,
      originalReference: `supplier-fee:${payment.id}`,
      description: `Reversal — transfer charge deleted (bill ${billId})`,
    });
    return true;
  });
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
