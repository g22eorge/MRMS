// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { formatPaymentMethodLabel } from "@/lib/constants/payment-methods";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import type { PaymentMethod } from "@prisma/client";

import { formatMoney, normalizeCurrency, roundMoney } from "@/lib/currency";
import { formatEATDate, formatEATDateTime } from "@/lib/date-eat";
import { prisma, type TxClient, toClientSafe } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchForNewRecord, branchLimit, branchWhere } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { flashError } from "@/lib/flash";
import { assertOrgCanMutate } from "@/lib/org-write";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { PosAddItemFields } from "@/components/pos/PosAddItemFields";
import { SaleClientBox } from "@/components/pos/SaleClientBox";
import { SaleScanBox } from "@/components/pos/SaleScanBox";
import { DataTable } from "@/components/ui/DataTable";
import { Button, buttonClasses } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail, type SummaryRow } from "@/components/record/RecordSummaryRail";
import { RecordPreviewButton } from "@/components/record/RecordPreviewButton";
import { issueRefund, refundLimitMessage, RefundOverLimit } from "@/lib/commercial/refunds";
import { creditNoteRefusalMessage, issueCreditNote, receiveReturnedItems } from "@/lib/commercial/credit-notes";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { isBelowCost } from "@/lib/commercial/margin-guard";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { voidSale } from "@/lib/commercial/void-sale";
import { createReceiptForPayment } from "@/lib/commercial/document-workflow";
import { syncSalePaymentState } from "@/lib/commercial/payment-sync";
import { findRecentDuplicate } from "@/lib/dedup";
import { creditAllowedSummary, creditLimitMessage, overCreditLimit } from "@/lib/commercial/credit-limit";
import { clientDisplayName } from "@/lib/client-name";
import { findItems } from "@/lib/inventory/find-items";
import { findItemByCode } from "@/lib/inventory/item-code";
import { findSellingLocation } from "@/lib/inventory/locations";
import { tidyClientNames } from "@/lib/names/tidy";
import { normalizePhoneForStorage, phoneLookupVariants } from "@/lib/phone";
import { sanitizeOptionalText } from "@/lib/sanitize";

import { flash } from "@/lib/flash";
import { createSaleAction } from "../new-sale";
import { parseSerials } from "@/lib/inventory/serials";
import { addToSale, changeSaleLine, deleteOpenSale, isPaidSale, removeSaleLine, SaleRefused, setPaidSaleClient, setSaleClient } from "@/lib/pos/sale-lines";
import { recalcSaleTotals } from "@/lib/pos/sale-totals";
import { PrintReceiptButton } from "@/components/pos/PrintReceiptButton";
import { OverflowDangerAction } from "@/components/shared/OverflowDangerAction";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { plainCode } from "@/lib/ui/plain-words";
import { docNo } from "@/lib/document-number-display";
import { readFailed } from "@/lib/read-failed";
const METHODS: PaymentMethod[] = ["CASH", "MOBILE_MONEY", "BANK_TRANSFER", "CARD", "OTHER"];

/**
 * Send the cashier back to the sale with the reason instead of silently
 * no-op'ing a rejected POS action (short stock, over-refund, closed sale, …).
 * The reason travels as a flash message: shown once, then stripped from the
 * address, so it is not still on screen after the next action succeeds.
 * `redirect` throws, so this returns `never` and short-circuits the action.
 */
function posReject(saleId: string, message: string): never {
  redirect(flashError(`/pos/${saleId}`, message));
}

/**
 * Is this sale one the person may act on? A sale of another branch is treated
 * like one of another business: not found (ADR-012).
 */
async function saleInReach(user: { role: string; branchId?: string | null }, orgId: string, saleId: string): Promise<boolean> {
  return Boolean(await prisma.sale.findFirst({ where: { id: saleId, orgId, ...branchWhere(user) }, select: { id: true } }));
}

/** Run a change to the sale's lines; a refusal goes back to the till as a message. */
async function changeLines(saleId: string, change: (tx: TxClient) => Promise<unknown>): Promise<void> {
  await prisma.$transaction(change).catch((error) => {
    if (error instanceof SaleRefused) posReject(saleId, error.message);
    throw error;
  });
}

/**
 * A part-paid sale cannot be edited down below what was already paid: the
 * money would be owed back with nothing to say so (finding 53). Throws the
 * page's refusal, which rolls the edit back.
 */
async function refuseBelowPaid(tx: TxClient, saleId: string, orgId: string, baseCurrency: string): Promise<void> {
  const sale = await tx.sale.findFirst({ where: { id: saleId, orgId }, select: { totalAmount: true, paidAmount: true, currency: true } });
  if (sale && sale.paidAmount > sale.totalAmount + 0.005) {
    posReject(saleId, `${formatMoney(sale.paidAmount, normalizeCurrency(sale.currency, baseCurrency))} has been paid on this sale, so its total cannot go below that. Refund the difference first.`);
  }
}

export default async function SalePage({ params }: { params: Promise<{ id: string }> }) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "POS");
  if (!canOpenPage("/pos", user)) {
    redirect("/dashboard");
  }
  const canDiscount = can.applyPosDiscount(user);
  const canRefund = can.processRefunds(user);
  const canToggleVat = can.overrideDiscount(user);

  const { id: ref } = await params;
  const id = await recordId("sale", ref, orgId);

  let sale: {
    id: string;
    saleNumber: string;
    name: string | null;
    status: string;
    billingMode: "CASH" | "INVOICE";
    invoiceNumber: string | null;
    invoicedAt: Date | null;
    exchangeRateToBase: number | null;
    currency: string | null;
    subtotal: number;
    discountAmount: number;
    vatAmount: number;
    taxApplicable: boolean;
    totalAmount: number;
    paidAmount: number;
    paidAt: Date | null;
    createdAt: Date;
    notes: string | null;
    creditAt: Date | null;
    client: { id: string; fullName: string; organization: string | null; phone: string; wholesale: boolean } | null;
    branchId: string;
    branch: { name: string } | null;
    items: Array<{ id: string; partId: string | null; description: string; quantity: number; unitPrice: number; lineTotal: number; saleUomFactor: number | null; serials: Array<{ serial: string }> }>;
    payments: Array<{ id: string; amount: number; method: PaymentMethod; reference: string | null; receivedAt: Date; currency: string | null }>;
    _count: { payments: number; creditNotes: number; refunds: number };
  } | null = null;

  let creditNotes: Array<{
    id: string;
    creditNoteNumber: string;
    currency: string;
    exchangeRateToBase: number | null;
    totalAmount: number;
    issuedAt: Date;
    reason: string | null;
    itemsReceivedBackAt: Date | null;
    itemsReceivedBackNote: string | null;
    items: Array<{ id: string; description: string; quantity: number; unitPrice: number; lineTotal: number; partId: string | null }>;
  }> = [];

  let refunds: Array<{
    id: string;
    amount: number;
    currency: string;
    exchangeRateToBase: number | null;
    method: PaymentMethod;
    reference: string | null;
    refundedAt: Date;
    creditNoteId: string | null;
  }> = [];

  sale = await prisma.sale.findFirst({
    // A sale of another branch is "not found" (ADR-012).
    where: { id, orgId, ...branchWhere(user) },
    select: {
      id: true,
      saleNumber: true,
      name: true,
      status: true,
      billingMode: true,
      invoiceNumber: true,
      invoicedAt: true,
      currency: true,
      exchangeRateToBase: true,
      subtotal: true,
      discountAmount: true,
      vatAmount: true,
      taxApplicable: true,
      totalAmount: true,
      paidAmount: true,
      paidAt: true,
      createdAt: true,
      notes: true,
      creditAt: true,
      client: { select: { id: true, fullName: true, organization: true, phone: true, wholesale: true } },
      branchId: true,
      branch: { select: { name: true } },
      items: { select: { id: true, partId: true, description: true, quantity: true, unitPrice: true, lineTotal: true, saleUomFactor: true, serials: { select: { serial: true }, orderBy: { serial: "asc" } } }, orderBy: { createdAt: "asc" } },
      payments: { select: { id: true, amount: true, method: true, reference: true, receivedAt: true, currency: true }, orderBy: { receivedAt: "desc" } },
      _count: { select: { payments: true, creditNotes: true, refunds: true } },
    },
  });
  // A missing table is not an empty sale: the schema reaches the database only
  // through prisma migrate deploy, so failing here means the deployment is
  // broken and the route's error boundary should say so.

  if (!sale) {
    notFound();
  }

  const saleCurrency = normalizeCurrency(sale.currency, org.baseCurrency);
  // Someone limited to a branch keeps their sales on it: the box offers only it.
  const ownBranch = branchLimit(user);
  const branches = await prisma.branch.findMany({
    // The sale's own branch stays in the box even if it was switched off, so
    // saving the name does not move the sale to another branch.
    where: { orgId, ...(ownBranch ? { id: ownBranch } : { OR: [{ isActive: true }, { id: sale.branchId }] }) },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    select: { id: true, name: true },
    }).catch(readFailed("(app)/pos/[id]/page.tsx", []));

  // Credit notes / refunds are optional features; keep page working if tables are missing.
  try {
    creditNotes = await prisma.creditNote.findMany({
      where: { orgId, saleId: sale.id },
      orderBy: { issuedAt: "desc" },
      select: {
        id: true,
        creditNoteNumber: true,
        currency: true,
        exchangeRateToBase: true,
        totalAmount: true,
        issuedAt: true,
        reason: true,
        itemsReceivedBackAt: true,
        itemsReceivedBackNote: true,
        items: { select: { id: true, description: true, quantity: true, unitPrice: true, lineTotal: true, partId: true }, orderBy: { createdAt: "asc" } },
      },
    });
  } catch {
    creditNotes = [];
  }

  try {
    refunds = await prisma.refund.findMany({
      where: { orgId, saleId: sale.id },
      orderBy: { refundedAt: "desc" },
      select: {
        id: true,
        amount: true,
        currency: true,
        exchangeRateToBase: true,
        method: true,
        reference: true,
        refundedAt: true,
        creditNoteId: true,
      },
    });
  } catch {
    refunds = [];
  }

  // The branch's own shelf, which is what this till sells from (ADR-015).
  const sellingLocationId = await findSellingLocation(prisma, orgId, sale.branchId);
  const parts = (await prisma.part.findMany({
    where: { orgId, isActive: true },
    orderBy: [{ name: "asc" }],
    select: {
      id: true, name: true, sellingPrice: true, wholesalePrice: true, wholesaleMinQty: true, packName: true, packSize: true, trackSerials: true,
      locationStocks: { where: { locationId: sellingLocationId ?? "" }, select: { qtyOnHand: true } },
    },
    take: 300,
  }).catch(readFailed("(app)/pos/[id]/page.tsx", []))).map(({ locationStocks, ...part }) => ({ ...part, here: locationStocks[0]?.qtyOnHand ?? 0 }));

  async function updateSaleAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "POS");
    if (!canOpenPage("/pos", user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    const branchId = String(formData.get("branchId") ?? "").trim() || null;
    // Bounded + whitespace-collapsed, like every other free-text write in the app.
    const name = sanitizeOptionalText(String(formData.get("name") ?? ""))?.slice(0, 80) ?? null;
    const notes = sanitizeOptionalText(String(formData.get("notes") ?? ""))?.slice(0, 500) ?? null;
    if (!saleId) return;

    // A voided sale is a historical record: its details and its receipt are frozen.
    const target = await prisma.sale.findFirst({ where: { id: saleId, orgId, ...branchWhere(user) }, select: { id: true, status: true, branchId: true } });
    if (!target) return;
    if (target.status === "VOID") posReject(saleId, "This sale is void, so its details can no longer be edited.");

    // A person limited to a branch cannot move a sale off it (ADR-012): the
    // branch box is ignored for them and the sale keeps its branch.
    // A sale always has a branch: an empty box, or its own branch, keeps it.
    const mayMoveBranch = branchLimit(user) === null && !!branchId && branchId !== target.branchId;
    if (mayMoveBranch) {
      const branch = await prisma.branch.findFirst({ where: { id: branchId, orgId, isActive: true }, select: { id: true } });
      if (!branch) posReject(saleId, "That branch is not available in this workspace.");
    }

    await prisma.sale.updateMany({
      where: { id: saleId, orgId },
      data: { name, notes, ...(mayMoveBranch && branchId ? { branchId } : {}) },
    });
    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "Sale", entityId: saleId, action: "POS_SALE_UPDATED", summary: `POS sale details updated${name ? ` (name: ${name})` : ""}` });

    revalidatePath(`/pos/${saleId}`);
    revalidatePath("/pos");
  }

  async function deleteSaleAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "POS");
    if (user.role !== "ADMIN") redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    if (!saleId) return;

    const sale = await prisma.sale.findFirst({
      where: { id: saleId, orgId, ...branchWhere(user) },
      select: {
        id: true,
        status: true,
        creditAt: true,
        invoicedAt: true,
        payments: { select: { id: true }, take: 1 },
        creditNotes: { select: { id: true }, take: 1 },
        refunds: { select: { id: true }, take: 1 },
      },
    });
    if (!sale) return;
    if (sale.status !== "OPEN" || sale.creditAt || sale.invoicedAt || sale.payments.length || sale.creditNotes.length || sale.refunds.length) {
      // Deleting a sale that has been invoiced, paid, credited or refunded would
      // destroy the record of that money. Void it instead.
      posReject(saleId, "This sale has already been invoiced, paid or returned, so it can't be deleted. A manager can void it from the sale's menu instead.");
    }

    await prisma.$transaction((tx) => deleteOpenSale(tx, { orgId, userId: user.id, saleId: sale.id, baseCurrency: org.baseCurrency }));
    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "Sale", entityId: sale.id, action: "POS_SALE_DELETED", summary: "Open POS sale deleted" });

    revalidatePath("/pos");
    redirect(flash("/pos", "Sale deleted"));
  }

  async function updateItemAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "POS");
    if (!canOpenPage("/pos", user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    const itemId = String(formData.get("itemId") ?? "").trim();
    const description = String(formData.get("description") ?? "").trim();
    const quantity = Math.max(1, Math.floor(Number(String(formData.get("quantity") ?? "1").trim())));
    const unitPrice = Number(String(formData.get("unitPrice") ?? "0").trim());
    if (!saleId || !itemId) return;
    if (!description) posReject(saleId, "Give the line a description before saving it.");
    if (!Number.isFinite(quantity)) posReject(saleId, "Enter a whole-number quantity.");
    if (!Number.isFinite(unitPrice) || unitPrice < 0) posReject(saleId, "Enter a price of zero or more.");

    if (!(await saleInReach(user, orgId, saleId))) return;
    await changeLines(saleId, async (tx) => {
      await changeSaleLine(tx, { orgId, userId: user.id, saleId, baseCurrency: org.baseCurrency, ownPricesOnly: !can.changePrices(user), hidesCosts: !can.viewCosts(user) }, { lineId: itemId, description, quantity, unitPrice });
      await refuseBelowPaid(tx, saleId, orgId, org.baseCurrency);
    });
    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "SaleItem", entityId: itemId, action: "POS_ITEM_UPDATED", summary: "POS sale item updated" });

    revalidatePath(`/pos/${saleId}`);
  }

  async function deleteItemAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "POS");
    if (!canOpenPage("/pos", user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    const itemId = String(formData.get("itemId") ?? "").trim();
    if (!saleId || !itemId) return;

    if (!(await saleInReach(user, orgId, saleId))) return;
    await changeLines(saleId, async (tx) => {
      await removeSaleLine(tx, { orgId, userId: user.id, saleId, baseCurrency: org.baseCurrency }, itemId);
      await refuseBelowPaid(tx, saleId, orgId, org.baseCurrency);
    });
    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "SaleItem", entityId: itemId, action: "POS_ITEM_DELETED", summary: "POS sale item deleted" });

    revalidatePath(`/pos/${saleId}`);
  }

  async function addItemAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "POS");
    if (!canOpenPage("/pos", user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    const partId = String(formData.get("partId") ?? "").trim() || null;
    const description = String(formData.get("description") ?? "").trim();
    const qty = Number(String(formData.get("quantity") ?? "1").trim());
    // Price is optional when a product is chosen — it defaults to the product's
    // selling price (falling back to cost). A custom item still needs a price.
    const priceRaw = String(formData.get("unitPrice") ?? "").trim();
    const priceProvided = priceRaw !== "";
    const unitPrice = priceProvided ? Number(priceRaw) : 0;

    if (!saleId) return;
    if (!partId && !description) posReject(saleId, "Choose a product or enter an item description.");
    if (!Number.isFinite(qty) || qty <= 0) posReject(saleId, "Enter a valid quantity.");
    // SaleItem.quantity is an Int — reject fractions cleanly instead of a
    // Prisma validation 500 after stock already moved.
    if (!Number.isInteger(qty)) posReject(saleId, "Quantity must be a whole number.");
    if (priceProvided && (!Number.isFinite(unitPrice) || unitPrice < 0)) posReject(saleId, "Enter a valid unit price.");
    if (!priceProvided && !partId) posReject(saleId, "Enter a unit price for a custom item.");

    if (!(await saleInReach(user, orgId, saleId))) return;

    const who = { orgId, userId: user.id, saleId, baseCurrency: org.baseCurrency, ownPricesOnly: !can.changePrices(user), hidesCosts: !can.viewCosts(user) };
    await changeLines(saleId, (tx) =>
      partId
        ? addToSale(tx, who, {
            partId,
            quantity: qty,
            pack: String(formData.get("pack") ?? "") === "1",
            unitPrice: priceProvided ? unitPrice : null,
            serials: parseSerials(String(formData.get("serials") ?? "")),
          })
        : addToSale(tx, who, { partId: null, description, quantity: qty, unitPrice }),
    );

    revalidatePath(`/pos/${saleId}`);
  }

  // One scan, or one tap on a found item: one more of it on the sale.
  async function scanItemAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "POS");
    if (!canOpenPage("/pos", user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    const code = String(formData.get("code") ?? "").trim().slice(0, 80);
    const picked = String(formData.get("partId") ?? "").trim();
    const target = await prisma.sale.findFirst({ where: { id: saleId, orgId, ...branchWhere(user) }, select: { branchId: true } });
    if (!target || (!code && !picked)) return;

    let match = picked ? { partId: picked, pack: false, serial: null as string | null } : null;
    if (!match) {
      const locationId = await findSellingLocation(prisma, orgId, target.branchId);
      match = await findItemByCode(prisma, orgId, code, { locationId });
      if (!match) {
        const named = await findItems(prisma, { orgId, query: code, locationId, take: 2 });
        if (named.length > 1) posReject(saleId, `More than one item matches "${code}". Tap the one being sold.`);
        if (named.length === 1) match = { partId: named[0].id, pack: false, serial: null };
      }
    }
    if (!match) posReject(saleId, `Nothing has the code "${code}".`);
    const item = match;
    await changeLines(saleId, (tx) =>
      addToSale(tx, { orgId, userId: user.id, saleId, baseCurrency: org.baseCurrency }, {
        partId: item.partId, quantity: 1, pack: item.pack, unitPrice: null, serials: item.serial ? [item.serial] : [],
      }),
    );
    revalidatePath(`/pos/${saleId}`);
  }

  // Who is buying: one already kept, a new one, or nobody.
  async function setClientAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "POS");
    if (!canOpenPage("/pos", user) || !can.viewClientInfo(user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    if (!saleId || !(await saleInReach(user, orgId, saleId))) return;
    const clientId = String(formData.get("clientId") ?? "").trim();
    const fullName = sanitizeOptionalText(String(formData.get("fullName") ?? ""));
    const phone = normalizePhoneForStorage(String(formData.get("phone") ?? ""));
    if (fullName && !phone) posReject(saleId, "Enter the client's phone number.");

    const target = await prisma.sale.findFirst({ where: { id: saleId, orgId, ...branchWhere(user) }, select: { status: true, invoicedAt: true } });
    const paid = Boolean(target && isPaidSale(target));
    let changed: string | null = null;
    await changeLines(saleId, async (tx) => {
      let chosen: string | null = clientId || null;
      if (!chosen && fullName && phone) {
        // The same number is the same person, however it was typed.
        const known = await tx.client.findFirst({ where: { orgId, phone: { in: phoneLookupVariants(phone) } }, orderBy: { createdAt: "asc" }, select: { id: true } });
        chosen = known?.id ?? (await tx.client.create({ data: { orgId, ...tidyClientNames({ fullName, organization: null }), phone }, select: { id: true } })).id;
      }
      const who = { orgId, userId: user.id, saleId, baseCurrency: org.baseCurrency };
      if (paid) changed = await setPaidSaleClient(tx, who, chosen, can.processRefunds(user));
      else await setSaleClient(tx, who, chosen);
    });
    if (changed) {
      await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "Sale", entityId: saleId, action: "POS_SALE_UPDATED", summary: changed });
    }
    revalidatePath(`/pos/${saleId}`);
  }

  // Let the client take the goods and pay later, within what they may owe.
  async function sellOnCreditAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "POS");
    if (!canOpenPage("/pos", user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    const target = await prisma.sale.findFirst({
      where: { id: saleId, orgId, ...branchWhere(user) },
      select: { id: true, saleNumber: true, status: true, creditAt: true, clientId: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT } },
    });
    if (!target) return;
    if (String(formData.get("cancel") ?? "") === "1") {
      if (!target.creditAt) return;
      await prisma.sale.updateMany({ where: { id: saleId, orgId }, data: { creditAt: null } });
      await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "Sale", entityId: saleId, action: "POS_CREDIT_CANCELLED", summary: `Sale ${target.saleNumber} taken off credit` });
      revalidatePath(`/pos/${saleId}`);
      return;
    }
    if (target.status !== "OPEN" || target.creditAt) posReject(saleId, "This sale is no longer open.");
    if (!target.clientId) posReject(saleId, "Add the client before selling on credit.");
    const owing = documentOwed(target, org.baseCurrency).base.owed;
    if (!(owing > 0)) posReject(saleId, "There is nothing left to pay on this sale.");
    const over = await overCreditLimit({ orgId, baseCurrency: org.baseCurrency, clientId: target.clientId, adding: owing, except: { saleId } });
    const allowed = user.role === "ADMIN" && String(formData.get("allow") ?? "") === "1";
    if (over && !allowed) posReject(saleId, creditLimitMessage(over, org.baseCurrency));

    // Only the sale that was checked: a line or payment added meanwhile is refused.
    const done = await prisma.sale.updateMany({
      where: { id: saleId, orgId, status: "OPEN", creditAt: null, clientId: target.clientId, totalAmount: target.totalAmount, paidAmount: target.paidAmount },
      data: { creditAt: new Date() },
    });
    if (!done.count) posReject(saleId, "The sale changed while you were saving. Try again.");
    await writeSystemAuditEvent({
      orgId, actorUserId: user.id, entityType: "Sale", entityId: saleId,
      action: over ? "CREDIT_LIMIT_ALLOWED" : "POS_SOLD_ON_CREDIT",
      summary: over ? creditAllowedSummary(over, org.baseCurrency, `Sale ${target.saleNumber}`) : `Sale ${target.saleNumber} sold on credit, ${formatMoney(owing, org.baseCurrency)} to pay`,
    });
    revalidatePath(`/pos/${saleId}`);
  }

  // Flip VAT on/off for this specific sale (overrides the org default per-sale).
  async function toggleSaleVatAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "POS");
    // Switching VAT off undercharges and under-reports tax: same bar as till
    // price overrides, not every cashier.
    if (!can.overrideDiscount(user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    const next = String(formData.get("next") ?? "") === "true";
    if (!saleId) return;

    const existingSale = await prisma.sale.findFirst({ where: { id: saleId, orgId, ...branchWhere(user) }, select: { id: true, status: true, creditAt: true } });
    if (!existingSale || existingSale.status !== "OPEN" || existingSale.creditAt) return;

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${saleId} AND "orgId" = ${orgId} FOR UPDATE`;
      await recalcSaleTotals(tx, saleId, orgId, next);
      await refuseBelowPaid(tx, saleId, orgId, org.baseCurrency);
    });

    revalidatePath(`/pos/${saleId}`);
  }

  async function addPaymentAction(formData: FormData) {
    "use server";
    const { user, orgId, session, org } = await requireOrgSession();
    await assertModule(orgId, "POS");
    if (!canOpenPage("/pos", user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    const rawAmount = String(formData.get("amount") ?? "").trim();
    const method = String(formData.get("method") ?? "CASH").trim();
    const reference = String(formData.get("reference") ?? "").trim();
    if (!saleId) return;

    const amount = Number(rawAmount);
    if (!Number.isFinite(amount) || amount <= 0) posReject(saleId, "Enter a valid payment amount.");

    const existingSale = await prisma.sale.findFirst({ where: { id: saleId, orgId, ...branchWhere(user) }, select: { id: true, totalAmount: true, status: true, currency: true } });
    if (!existingSale || existingSale.status === "VOID") posReject(saleId, "This sale is void — no payment can be recorded.");

    const saleCurrency = normalizeCurrency(existingSale.currency, org.baseCurrency);
    if (saleCurrency !== org.baseCurrency) {
      // POS currently assumes sale totals and payments are in org base currency.
      // Surface this instead of silently dropping the payment (money received but
      // never recorded). When enabling non-base POS currencies, collect the FX rate.
      posReject(saleId, `This sale is in ${saleCurrency}. Payments are only supported in the base currency (${org.baseCurrency}) for now.`);
    }

    const safeMethod: PaymentMethod = METHODS.includes(method as PaymentMethod)
      ? (method as PaymentMethod)
      : "OTHER" as PaymentMethod;

    // Receipt + C5 ledger post run inside the txn; ensure their schema exists first.

    await prisma.$transaction(async (tx) => {
      // Locked, then re-read: status, items and paid total must be true at
      // write time, and two payments at once must not both fit one balance.
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${saleId} AND "orgId" = ${orgId} FOR UPDATE`;
      const liveSale = await tx.sale.findFirst({
        where: { id: saleId, orgId },
        select: {
          id: true, status: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true,
          creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
        },
      });
      if (!liveSale || liveSale.status === "VOID") posReject(saleId, "This sale is void — no payment can be recorded.");
      const lineCount = await tx.saleItem.count({ where: { saleId } });
      if (lineCount === 0 || !(liveSale.totalAmount > 0)) {
        posReject(saleId, "Add items to the sale before taking payment.");
      }
      // After credit notes: a sale paid, part returned and refunded owes nothing,
      // though paidAmount (net of the refund) is below totalAmount.
      const balanceDue = documentOwed(liveSale, org.baseCurrency).doc.owed;
      const roundedAmount = roundMoney(amount, saleCurrency);
      if (roundedAmount <= 0) posReject(saleId, "Enter a valid payment amount.");
      // No change handling exists at the till: refuse anything over the
      // balance, like the receipts flow does.
      if (roundedAmount > balanceDue) {
        posReject(saleId, `That is more than the ${formatMoney(balanceDue, saleCurrency)} balance due.`);
      }
      // Double-submit guard: an identical till payment landed seconds ago — reuse
      // it instead of recording the same money twice.
      const dupPayment = await findRecentDuplicate(tx.payment, {
        orgId,
        saleId,
        amount: roundedAmount,
        method: safeMethod,
        kind: "PAYMENT",
      });
      if (dupPayment) return;
      // The payment goes on its sale's branch (ADR-012).
      const paidSale = await tx.sale.findFirst({ where: { id: saleId, orgId }, select: { branchId: true, clientId: true } });
      const branchId = await branchForNewRecord(tx, orgId, null, paidSale?.branchId);
      const payment = await tx.payment.create({
        data: {
          orgId,
          branchId,
          saleId,
          invoiceId: null,
          currency: saleCurrency,
          exchangeRateToBase: null,
          amount: roundedAmount,
          method: safeMethod,
          reference: reference || null,
          createdById: session.user.id,
        },
        select: { id: true },
      });

      // Generate a receipt for the sale payment — same as invoice payments do.
      // Previously POS payments created no Receipt record, so till sales had no
      // receipt document (inconsistent with the invoice flow).
      await createReceiptForPayment(tx, {
        orgId,
        paymentId: payment.id,
        saleId,
        clientId: paidSale?.clientId,
        amount: roundedAmount,
        currency: saleCurrency,
        issuedById: session.user.id,
        method: safeMethod,
      });

      await syncSalePaymentState(tx, { orgId, saleId });
    });

    revalidatePath(`/pos/${saleId}`);
    revalidatePath("/reports");
  }

  async function createCreditNoteAction(formData: FormData) {
    "use server";
    const { user, orgId, org, session } = await requireOrgSession();
    await assertModule(orgId, "POS");
    // Issuing a credit note writes off till value: refunds grant only, not
    // every role that can view financials.
    if (!can.processRefunds(user)) redirect("/dashboard");
    // Expired workspaces are read-only except for payment entry.
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    if (!saleId) return;

    const reason = String(formData.get("reason") ?? "").trim() || null;

    const returns: { lineId: string; quantity: number }[] = [];
    for (const [key, value] of formData.entries()) {
      if (!key.startsWith("returnQty:")) continue;
      const qty = Math.max(0, Math.floor(Number(String(value).trim())));
      if (Number.isFinite(qty) && qty > 0) returns.push({ lineId: key.slice("returnQty:".length), quantity: qty });
    }
    if (returns.length === 0) posReject(saleId, "Select at least one item to return.");
    if (!(await saleInReach(user, orgId, saleId))) return;

    // A return is worth its share of what was actually charged, discount and
    // tax included, the same as on the credit notes page. Valuation, the
    // cumulative cap and the sale's returned state: lib/commercial/credit-notes.ts.
    const result = await prisma.$transaction((tx) =>
      issueCreditNote(tx, { orgId, userId: session.user.id, baseCurrency: org.baseCurrency, source: { kind: "sale", id: saleId }, reason, returns }),
    );
    if (result.status === "NOT_FOUND" || result.status === "NOT_SETTLED") return;
    if (result.status === "OVER_CREDITED") posReject(saleId, "This return exceeds the value of the sale.");
    if (result.status === "NOTHING_TO_CREDIT") posReject(saleId, "The selected items have no returnable value.");
    if (result.status === "QUANTITY_OVER") posReject(saleId, creditNoteRefusalMessage(result, formatMoney));

    if (result.status === "ISSUED") {
      await writeSystemAuditEvent({
        orgId,
        actorUserId: user.id,
        entityType: "CreditNote",
        entityId: result.creditNoteId,
        action: "CREDIT_NOTE_CREATED",
        summary: `Credit note ${result.creditNoteNumber} for sale ${result.parentReference} (${formatMoney(result.totalAmount, result.currency)})`,
      });
    }

    revalidatePath(`/pos/${saleId}`);
  }

  // Void in one step (owner 2026-12-08): every item back into stock on a credit
  // note, the money taken paid back on the method it came in on, and the sale
  // marked Void. A manager's power, the same as a refund.
  async function voidSaleAction(formData: FormData) {
    "use server";
    const { user, orgId, org, session } = await requireOrgSession();
    await assertModule(orgId, "POS");
    if (!can.processRefunds(user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const saleId = String(formData.get("saleId") ?? "").trim();
    if (!saleId || !(await saleInReach(user, orgId, saleId))) return;

    const result = await prisma.$transaction(
      (tx) => voidSale(tx, { orgId, userId: session.user.id, baseCurrency: org.baseCurrency, saleId, reason: null }),
      { timeout: 30_000 },
    );
    if (result.status === "REFUSED") posReject(saleId, result.message);

    const paidBack = result.refunds.map((r) => `${formatMoney(r.amount, result.currency)} by ${plainCode(r.method).toLowerCase()}`).join(", ");
    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "Sale",
      entityId: saleId,
      action: "SALE_VOIDED",
      summary: `Sale ${result.saleNumber} voided${result.creditNoteNumber ? `; items returned on ${result.creditNoteNumber}` : ""}${paidBack ? `; paid back ${paidBack}` : ""}`,
    });
    revalidatePath(`/pos/${saleId}`);
    revalidatePath("/pos");
    redirect(flash(`/pos/${saleId}`, `Sale voided${paidBack ? `. Paid back ${paidBack}` : ""}`));
  }

  async function markItemsReceivedBackAction(formData: FormData) {
    "use server";
    const { user, orgId, session, org } = await requireOrgSession();
    await assertModule(orgId, "POS");
    if (!(can.viewFinancials(user) || ["ADMIN", "OPS"].includes(user.role))) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    const creditNoteId = String(formData.get("creditNoteId") ?? "").trim();
    const note = String(formData.get("note") ?? "").trim() || null;
    if (!saleId || !creditNoteId) return;
    if (!(await saleInReach(user, orgId, saleId))) return;

    // Claimed before any stock moves, so a double submit restocks once:
    // lib/commercial/credit-notes.ts.
    const received = await prisma.$transaction((tx) =>
      receiveReturnedItems(tx, { orgId, userId: session.user.id, creditNoteId, saleId, note }),
    );
    if (received.status !== "RECEIVED") return;
    const creditNote = { creditNoteNumber: received.creditNoteNumber };

    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "CreditNote",
      entityId: creditNoteId,
      action: "CREDIT_NOTE_ITEMS_RECEIVED_BACK",
      summary: `Returned stock received back for credit note ${creditNote.creditNoteNumber}`,
    });

    revalidatePath(`/pos/${saleId}`);
  }

  async function createRefundAction(formData: FormData) {
    "use server";
    const { user, orgId, org, session } = await requireOrgSession();
    await assertModule(orgId, "POS");
    // Paying cash out of the till: refunds grant only.
    if (!can.processRefunds(user)) redirect("/dashboard");
    // Expired workspaces are read-only except for payment entry.
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const saleId = String(formData.get("saleId") ?? "").trim();
    const creditNoteId = String(formData.get("creditNoteId") ?? "").trim();
    const rawAmount = String(formData.get("amount") ?? "").trim();
    const rawRate = String(formData.get("exchangeRateToBase") ?? "").trim();
    const method = String(formData.get("method") ?? "CASH").trim();
    const reference = String(formData.get("reference") ?? "").trim();
    const note = String(formData.get("note") ?? "").trim();
    if (!saleId || !creditNoteId) return;

    const amount = Number(rawAmount);
    if (!Number.isFinite(amount) || amount <= 0) posReject(saleId, "Enter a valid refund amount.");

    const existingSale = await prisma.sale.findFirst({ where: { id: saleId, orgId, ...branchWhere(user) }, select: { id: true, status: true } });
    // A credit note can be refunded whether the sale is PAID or already flipped
    // to a returned state by an earlier credit note (M10).
    if (!existingSale || !["PAID", "PARTIALLY_RETURNED", "RETURNED"].includes(existingSale.status)) posReject(saleId, "This sale isn't in a state that can be refunded.");

    const creditNote = await prisma.creditNote.findFirst({
      where: { id: creditNoteId, orgId, saleId },
      select: { id: true },
    });
    if (!creditNote) posReject(saleId, "The related credit note was not found.");

    const safeMethod: PaymentMethod = METHODS.includes(method as PaymentMethod)
      ? (method as PaymentMethod)
      : "OTHER" as PaymentMethod;

    // Capped by the credit note and by what the till actually took, so a
    // return on a sale still owing money credits the balance without opening
    // the drawer. Limit, duplicate check, paid state and ledger entry:
    // lib/commercial/refunds.ts.
    const result = await prisma.$transaction((tx) =>
      issueRefund(tx, {
        orgId,
        userId: session.user.id,
        baseCurrency: org.baseCurrency,
        source: { type: "creditNote", id: creditNote.id },
        amount,
        exchangeRateToBase: rawRate ? Number(rawRate) : null,
        method: safeMethod,
        reference,
        note,
        description: `Refund on sale ${saleId} (credit note ${creditNote.id})`,
      }),
    ).catch((error) => {
      if (error instanceof RefundOverLimit) return { status: "RACED" as const, message: error.message };
      throw error;
    });
    if (result.status === "NOT_FOUND") posReject(saleId, "The related credit note was not found.");
    if (result.status === "RACED") posReject(saleId, result.message);
    if (result.status === "RATE_REQUIRED") posReject(saleId, "Enter a valid exchange rate for this foreign-currency refund.");
    if (result.status === "OVER_LIMIT") posReject(saleId, refundLimitMessage(result));
    if (result.status === "ISSUED") {
      await writeSystemAuditEvent({
        orgId,
        actorUserId: user.id,
        entityType: "Refund",
        entityId: result.refundId,
        action: "REFUND_CREATED",
        summary: `Refund ${formatMoney(result.amount, result.currency)} for sale ${saleId} against credit note ${creditNoteId}`,
      });
    }

    revalidatePath(`/pos/${saleId}`);
    revalidatePath("/reports");
    revalidatePath("/dashboard");
  }

  const owed = documentOwed({ ...sale, creditNotes }, org.baseCurrency);
  const balance = owed.doc.owed;
  const canDeleteSale = user.role === "ADMIN" && sale.status === "OPEN" && !sale.creditAt && !sale.invoicedAt && sale._count.payments === 0 && sale._count.creditNotes === 0 && sale._count.refunds === 0;

  // On credit the goods are gone and the total was agreed, so its lines are closed too.
  const isOpen = sale.status === "OPEN" && !sale.creditAt;
  const onCredit = Boolean(sale.creditAt) && balance > 0;
  const mayCredit = isOpen && balance > 0 && Boolean(sale.client);
  const overLimit = mayCredit
    ? await overCreditLimit({ orgId, baseCurrency: org.baseCurrency, clientId: sale.client?.id, adding: owed.base.owed, except: { saleId: sale.id } })
    : null;
  const onSale: Record<string, number> = {};
  for (const it of sale.items) if (it.partId) onSale[it.partId] = (onSale[it.partId] ?? 0) + it.quantity * (it.saleUomFactor ?? 1);
  // A sale that cannot simply be deleted is voided instead (finding 39).
  const canVoidSale = !canDeleteSale && can.processRefunds(user) && sale.status !== "VOID" && sale.status !== "RETURNED" && !sale.invoicedAt;
  // Details stay editable until the sale is voided — after that it is history.
  const canEditDetails = sale.status !== "VOID";
  const refundedTotal = refunds.reduce((sum, r) => sum + r.amount, 0);

  // The one filled button follows the sale: money owed, take it; settled, print
  // the receipt. An empty open sale and a void one have neither.
  const canTakePayment = sale.status !== "VOID" && balance > 0;
  // No receipt without items and a payment: the receipt route refuses one.
  const hasReceipt = sale.items.length > 0 && sale.payments.length > 0;
  const receiptIsMain = hasReceipt && !canTakePayment && !isOpen && sale.status !== "VOID";
  const receiptHref = `/api/sales/${sale.id}/receipt`;

  // One control scale for the whole page — same language as the clients workspace.
  const field =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
  const fieldOnStrong =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
  const cellInput =
    "w-full min-w-0 rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50";
  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
  const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const star = <span className="text-red-600 dark:text-red-400">*</span>;
  const barClass = "border-b border-[var(--line)] bg-[var(--panel-strong)]/40 p-3";
  const innerCard = "overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--panel-strong)]/40";
  const innerHead = "border-b border-[var(--line)] px-3 py-2 text-[0.75rem] font-semibold text-[var(--ink)]";
  const iconBtn =
    "flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)] transition hover:border-[var(--accent)]/40 hover:text-[var(--accent)]";
  const iconBtnDanger =
    "flex h-8 w-8 items-center justify-center rounded-lg border border-red-400/20 text-[var(--ink-muted)]/40 transition hover:border-red-400/40 hover:text-red-500";
  const dash = <span className="opacity-30">&mdash;</span>;

  type SaleLine = (typeof sale.items)[number];
  const serialsOf = (it: SaleLine) =>
    it.serials.length ? <span className="mono mt-0.5 block text-[0.6875rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{it.serials.map((u) => u.serial).join(", ")}</span> : null;
  // Save and remove for one line of an open sale. The table and the phone card
  // each draw their own copy, so the form id carries which one it is.
  const itemActions = (it: SaleLine, v: "card" | "table") => (
    <div className="flex items-center justify-end gap-1.5">
      <form id={`edit-item-${v}-${it.id}`} action={updateItemAction}>
        <input type="hidden" name="saleId" value={sale.id} />
        <input type="hidden" name="itemId" value={it.id} />
        <SubmitButton bare title="Save line" className={iconBtn}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points="20 6 9 17 4 12"/></svg>
        </SubmitButton>
      </form>
      <form action={deleteItemAction}>
        <input type="hidden" name="saleId" value={sale.id} />
        <input type="hidden" name="itemId" value={it.id} />
        <ConfirmSubmitButton
          message="Delete this POS line item? Stock will be restored if linked to inventory."
          title="Delete line"
          className={iconBtnDanger}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg>
        </ConfirmSubmitButton>
      </form>
    </div>
  );

  return (
    <div className="space-y-4 pb-24 lg:pb-8">
      <RecordAddress kind="sale" id={id} orgId={orgId} />
      <RecordActionBar
        backHref="/pos"
        title={sale.saleNumber}
        status={onCredit ? { label: "On credit", tone: "warning" } : { label: plainCode(sale.status), tone: sale.status === "PAID" ? "success" : sale.status === "VOID" ? "danger" : "warning" }}
        secondary={
          <>
            {hasReceipt ? <>
            {/* A phone opens the receipt itself; the preview drawer is for a laptop. */}
            <span className="max-sm:hidden"><RecordPreviewButton variant="button" label="Preview" pdfUrl={receiptHref} title={`Receipt ${sale.saleNumber}`} /></span>
            <Button href={receiptHref} external target="_blank" rel="noreferrer" variant="secondary" size="sm">
              Download receipt
            </Button>
            {receiptIsMain ? null : <PrintReceiptButton href={receiptHref} />}
            </> : null}
            {isOpen ? null : (
              <form action={createSaleAction}><SubmitButton size="sm" variant="secondary" pendingLabel="Creating…">New sale</SubmitButton></form>
            )}
          </>
        }
        primary={
          canTakePayment ? (
            <Button href="#take-payment" size="sm">Take payment</Button>
          ) : receiptIsMain ? (
            <PrintReceiptButton href={receiptHref} variant="primary" />
          ) : undefined
        }
        overflow={canDeleteSale ? (
          <OverflowDangerAction
            label="Delete sale"
            action={deleteSaleAction}
            fields={{ saleId: sale.id }}
            confirm={{ title: "Delete this sale?", description: "The sale is removed and its stock goes back on the shelf. This cannot be undone.", confirmLabel: "Delete sale" }}
          />
        ) : canVoidSale ? (
          <OverflowDangerAction
            label="Void sale"
            action={voidSaleAction}
            fields={{ saleId: sale.id }}
            confirm={{
              title: "Void this sale?",
              description: `Every item goes back into stock on a credit note${sale.paidAmount > 0 ? `, ${formatMoney(sale.paidAmount, org.baseCurrency)} is paid back the way it was paid,` : ""} and the sale is marked Void and drops out of sales and profit. This cannot be undone.`,
              confirmLabel: "Void sale",
            }}
          />
        ) : undefined}
      />

      {/* Side by side only on a wide screen: the item and payment rows need the room. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {/* -- Who is buying: sets a wholesale client's prices and who owes on credit -- */}
          {can.viewClientInfo(user) ? (
            <section id="sale-client" className={`${cardClass} scroll-mt-20 lg:scroll-mt-4`}>
              <div className={cardHeadClass}>Client</div>
              <SaleClientBox
                key={sale.client?.id ?? "none"}
                saleId={sale.id}
                client={sale.client ? { name: clientDisplayName(sale.client), phone: sale.client.phone, note: sale.client.wholesale ? "wholesale prices" : null } : null}
                action={setClientAction}
                fieldClass={field}
                canChange={isOpen || (isPaidSale(sale) && balance <= 0 && (!sale.client || can.processRefunds(user)))}
              />
            </section>
          ) : null}

          {/* -- Items -- */}
          <section className={cardClass}>
            <div className={cardHeadClass}>Items</div>

            {isOpen ? (
              <SaleScanBox saleId={sale.id} currency={saleCurrency} action={scanItemAction} fieldClass={field} autoFocus={canTakePayment || sale.items.length === 0} />
            ) : null}
            {isOpen ? (
              <form action={addItemAction} className={`grid items-start gap-2 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.4fr)_80px_130px_auto] ${barClass}`}>
                <input type="hidden" name="saleId" value={sale.id} />
                <PosAddItemFields
                  key={sale.items.length}
                  parts={toClientSafe(parts)}
                  currency={saleCurrency}
                  fieldClass={field}
                  wholesaleClient={Boolean(sale.client?.wholesale)}
                  onSale={onSale}
                  locationId={sellingLocationId}
                  ownPricesOnly={!can.changePrices(user)}
                />
                {/* Level with the boxes, which each have a name above them. An
                    empty sale has one thing to do, so the button is the filled one. */}
                <div className="md:pt-[1.375rem]">
                  <SubmitButton size="sm" variant={sale.items.length === 0 ? "primary" : "secondary"} className="w-full px-4 md:w-auto" pendingLabel="Adding…">Add item</SubmitButton>
                </div>
              </form>
            ) : null}

            <DataTable
              frameless
              dense
              rows={sale.items}
              getRowKey={(it) => it.id}
              empty="No items yet."
              columns={[
                {
                  key: "item",
                  header: "Item",
                  cell: (it, _i, v) => (
                    <>
                      {isOpen ? (
                        <input key={`${it.quantity}:${it.unitPrice}`} form={`edit-item-${v}-${it.id}`} name="description" defaultValue={it.description} aria-label="Description" className={cellInput} />
                      ) : it.description}
                      {serialsOf(it)}
                    </>
                  ),
                },
                {
                  key: "qty",
                  header: "How many",
                  align: "right",
                  className: "w-24 whitespace-nowrap tabular-nums",
                  cell: (it, _i, v) =>
                    isOpen ? (
                      <input key={`${it.quantity}:${it.unitPrice}`} form={`edit-item-${v}-${it.id}`} name="quantity" defaultValue={it.quantity} inputMode="numeric" aria-label="Quantity" className={`${cellInput} text-right`} />
                    ) : it.quantity,
                },
                {
                  key: "price",
                  header: "Price each",
                  align: "right",
                  className: "w-32 whitespace-nowrap tabular-nums",
                  cell: (it, _i, v) =>
                    isOpen ? (
                      <input key={`${it.quantity}:${it.unitPrice}`} form={`edit-item-${v}-${it.id}`} name="unitPrice" readOnly={Boolean(it.partId) && !can.changePrices(user)} defaultValue={it.unitPrice} inputMode="decimal" aria-label="Unit price" className={`${cellInput} text-right`} />
                    ) : formatMoney(it.unitPrice, saleCurrency),
                },
                {
                  key: "total",
                  header: "Total",
                  align: "right",
                  className: "whitespace-nowrap font-semibold tabular-nums",
                  cell: (it) => formatMoney(it.lineTotal, saleCurrency),
                },
              ]}
              actions={isOpen ? (it, _ai, v) => itemActions(it, v) : undefined}
              renderMobileCard={(it) =>
                isOpen ? (
                  <div className="space-y-2 px-4 py-3">
                    <div>
                      <label htmlFor={`item-description-card-${it.id}`} className={labelClass}>Item</label>
                      <input key={`${it.quantity}:${it.unitPrice}`} id={`item-description-card-${it.id}`} form={`edit-item-card-${it.id}`} name="description" defaultValue={it.description} className={cellInput} />
                      {serialsOf(it)}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor={`item-quantity-card-${it.id}`} className={labelClass}>How many</label>
                        <input key={`${it.quantity}:${it.unitPrice}`} id={`item-quantity-card-${it.id}`} form={`edit-item-card-${it.id}`} name="quantity" defaultValue={it.quantity} inputMode="numeric" className={cellInput} />
                      </div>
                      <div>
                        <label htmlFor={`item-price-card-${it.id}`} className={labelClass}>Price each</label>
                        <input key={`${it.quantity}:${it.unitPrice}`} id={`item-price-card-${it.id}`} form={`edit-item-card-${it.id}`} name="unitPrice" readOnly={Boolean(it.partId) && !can.changePrices(user)} defaultValue={it.unitPrice} inputMode="decimal" className={cellInput} />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[0.8125rem] text-[var(--ink-muted)]">
                        Total <span className="font-bold tabular-nums text-[var(--ink)]">{formatMoney(it.lineTotal, saleCurrency)}</span>
                      </p>
                      {itemActions(it, "card")}
                    </div>
                  </div>
                ) : (
                  <div className="px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{it.description}</p>
                      <p className="shrink-0 font-bold tabular-nums text-[var(--ink)]">{formatMoney(it.lineTotal, saleCurrency)}</p>
                    </div>
                    <p className="mt-0.5 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
                      {it.quantity} at {formatMoney(it.unitPrice, saleCurrency)} each
                    </p>
                    {serialsOf(it)}
                  </div>
                )
              }
            />
            {sale.items.length ? (
              <div className="flex justify-end border-t border-[var(--line)] px-4 py-2.5 text-[0.8125rem]">
                <span className="text-[var(--ink-muted)]">Total <span className="ml-2 font-bold tabular-nums text-[var(--ink)]">{formatMoney(sale.totalAmount, saleCurrency)}</span></span>
              </div>
            ) : null}

            {isOpen && (canDiscount || canToggleVat) ? (
              <details className="group border-t border-[var(--line)] bg-[var(--panel-strong)]/40">
                <summary className="cursor-pointer px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:text-[var(--accent)]">
                  More: discount and tax
                </summary>
                {canDiscount ? (
                <form
                  action={async (formData: FormData) => {
                    "use server";
                    const { user, orgId, org } = await requireOrgSession();
                    await assertModule(orgId, "POS");
                    // Till discounts move real money: canonical discount grant
                    // only (grantable per-user via extra permissions).
                    if (!can.applyPosDiscount(user)) redirect("/dashboard");
                    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
                    const saleId = String(formData.get("saleId") ?? "").trim();
                    const raw = String(formData.get("discountAmount") ?? "").trim();
                    if (!saleId) return;
                    const discountAmount = Math.max(0, Number(raw || "0"));
                    if (!Number.isFinite(discountAmount)) posReject(saleId, "Enter a valid discount amount.");

                    const existingSale = await prisma.sale.findFirst({ where: { id: saleId, orgId, ...branchWhere(user) }, select: { id: true, status: true, creditAt: true } });
                    if (!existingSale || existingSale.status !== "OPEN" || existingSale.creditAt) posReject(saleId, "This sale is no longer open.");

                    await prisma.$transaction(async (tx) => {
                      const itemsAgg = await tx.saleItem.aggregate({ where: { saleId }, _sum: { lineTotal: true } });
                      const subtotal = itemsAgg._sum.lineTotal ?? 0;
                      const capped = Math.max(0, Math.min(discountAmount, subtotal));
                      await tx.sale.updateMany({ where: { id: saleId, orgId }, data: { discountAmount: capped } });
                      await recalcSaleTotals(tx, saleId, orgId);
                    });

                    revalidatePath(`/pos/${saleId}`);
                  }}
                  className="flex flex-wrap items-end gap-2 border-t border-[var(--line)] px-4 py-3"
                >
                  <input type="hidden" name="saleId" value={sale.id} />
                  <div>
                    <label htmlFor="f-discountAmount" className={labelClass}>Discount ({saleCurrency})</label>
                    <input id="f-discountAmount"
                      name="discountAmount"
                      inputMode="decimal"
                      defaultValue={sale.discountAmount}
                      className={`${field} w-36`}
                    />
                  </div>
                  <SubmitButton variant="secondary" size="sm" pendingLabel="Applying…">Save discount</SubmitButton>
                </form>
                ) : null}
                {canToggleVat ? (
                <form
                  action={toggleSaleVatAction}
                  className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-4 py-3"
                >
                  <input type="hidden" name="saleId" value={sale.id} />
                  <input type="hidden" name="next" value={sale.taxApplicable ? "false" : "true"} />
                  <span className="text-[0.8125rem] text-[var(--ink-muted)]">
                    {sale.taxApplicable ? "Tax is charged on this sale." : "Tax is not charged on this sale."}
                  </span>
                  <SubmitButton variant="secondary" size="sm" pendingLabel="Updating…" className="ml-auto">
                    {sale.taxApplicable ? "Take tax off" : "Charge tax"}
                  </SubmitButton>
                </form>
                ) : null}
              </details>
            ) : null}
          </section>

          {/* -- Payments. The bar's Take payment button jumps here. Nothing to
              pay for until the sale has an item. -- */}
          {sale.items.length === 0 && sale.payments.length === 0 ? null : (
          <section id="take-payment" className={`${cardClass} scroll-mt-4`}>
            <div className={cardHeadClass}>Payments</div>

            {isOpen && canTakePayment && !sale.client && can.viewClientInfo(user) ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
                <p className="min-w-0 flex-1 text-[0.8125rem] text-[var(--ink-muted)]">No client on this sale</p>
                <Button href="#sale-client" size="sm" variant="secondary">Add client</Button>
              </div>
            ) : null}
            {canTakePayment ? (
              <form action={addPaymentAction} className={`grid items-end gap-2 md:grid-cols-[140px_170px_minmax(0,1fr)_auto] ${barClass}`}>
                <input type="hidden" name="saleId" value={sale.id} />
                <div>
                  <label htmlFor="payment-amount" className={labelClass}>Amount ({saleCurrency}) {star}</label>
                  <input id="payment-amount" name="amount" inputMode="decimal" className={field} required />
                </div>
                <div>
                  <label htmlFor="payment-method" className={labelClass}>How it was paid</label>
                  <select id="payment-method" name="method" defaultValue={"CASH" as PaymentMethod} className={field}>
                    {METHODS.map((m) => (
                      <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="payment-reference" className={labelClass}>Reference</label>
                  <input id="payment-reference" name="reference" className={field} />
                </div>
                <SubmitButton size="sm" variant="secondary" className="px-4" pendingLabel="Adding…">Save payment</SubmitButton>
              </form>
            ) : null}
            {mayCredit || onCredit ? (
              <form action={sellOnCreditAction} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
                <input type="hidden" name="saleId" value={sale.id} />
                <p className={`min-w-0 flex-1 text-[0.8125rem] ${overLimit ? "text-red-600 dark:text-red-400" : "text-[var(--ink-muted)]"}`}>
                  {onCredit
                    ? `On credit since ${formatEATDate(sale.creditAt as Date)}. ${formatMoney(balance, saleCurrency)} to pay.`
                    : overLimit ? creditLimitMessage(overLimit, org.baseCurrency) : "Paying later"}
                </p>
                {onCredit ? (
                  <>
                    <input type="hidden" name="cancel" value="1" />
                    <SubmitButton size="sm" variant="ghost" pendingLabel="Saving…">Cancel credit</SubmitButton>
                  </>
                ) : overLimit ? (
                  user.role === "ADMIN" ? (
                    <>
                      <input type="hidden" name="allow" value="1" />
                      <ConfirmSubmitButton message={`Let ${overLimit.clientName} go ${formatMoney(overLimit.over, org.baseCurrency)} over their credit limit? Your name is recorded.`} confirmLabel="Allow it" className={buttonClasses("secondary", "sm")}>
                        Allow it
                      </ConfirmSubmitButton>
                    </>
                  ) : null
                ) : (
                  <SubmitButton size="sm" variant="secondary" pendingLabel="Saving…">Sell on credit</SubmitButton>
                )}
              </form>
            ) : null}

            <DataTable
              frameless
              dense
              rows={sale.payments}
              getRowKey={(p) => p.id}
              empty="No payments yet."
              columns={[
                { key: "date", header: "Date", className: "whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)]", cell: (p) => formatEATDateTime(p.receivedAt) },
                { key: "method", header: "How it was paid", cell: (p) => formatPaymentMethodLabel(p.method) },
                { key: "ref", header: "Reference", className: "text-[0.75rem] text-[var(--ink-muted)]", cell: (p) => p.reference ?? dash },
                { key: "amount", header: "Amount", align: "right", className: "whitespace-nowrap font-semibold tabular-nums", cell: (p) => formatMoney(p.amount, normalizeCurrency(p.currency, saleCurrency)) },
              ]}
              renderMobileCard={(p) => (
                <div className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="font-semibold text-[var(--ink)]">{formatPaymentMethodLabel(p.method)}</p>
                    <p className="shrink-0 font-bold tabular-nums text-[var(--ink)]">{formatMoney(p.amount, normalizeCurrency(p.currency, saleCurrency))}</p>
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                    {formatEATDateTime(p.receivedAt)}{p.reference ? `, reference ${p.reference}` : ""}
                  </p>
                </div>
              )}
            />
          </section>
          )}

          {/* -- Sale details: what the sale is called, which branch it belongs
              to, and the note for staff. Under the selling, and folded while
              the sale is still being rung up. -- */}
          <details className={`group ${cardClass}`} open={!isOpen || undefined}>
            <summary className="cursor-pointer px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:text-[var(--accent)] group-open:border-b group-open:border-[var(--line)]">
              {isOpen ? "More: name on the sale, branch, note for staff" : "Sale details"}
            </summary>

            {canEditDetails ? (
              <form action={updateSaleAction} className="space-y-3 p-4">
                <input type="hidden" name="saleId" value={sale.id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="sale-name" className={labelClass}>Name on the sale</label>
                    <input id="sale-name" name="name" defaultValue={sale.name ?? ""} maxLength={80} className={field} />
                  </div>
                  <div>
                    <label htmlFor="sale-branch" className={labelClass}>Branch</label>
                    <select id="sale-branch" name="branchId" defaultValue={sale.branchId} className={field}>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label htmlFor="sale-notes" className={labelClass}>Note for staff (not printed)</label>
                  <textarea id="sale-notes" name="notes" defaultValue={sale.notes ?? ""} rows={2} maxLength={500} className={field} />
                </div>
                <div className="flex justify-end">
                  <SubmitButton size="sm" variant="secondary" pendingLabel="Saving…">Save details</SubmitButton>
                </div>
              </form>
            ) : (
              <dl className="divide-y divide-[var(--line)]">
                {([
                  ["Name on the sale", sale.name ?? null],
                  ["Branch", sale.branch?.name ?? "No branch"],
                  ["Note for staff (not printed)", sale.notes ?? null],
                ] as const).map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-3 px-4 py-2.5">
                    <dt className="text-[0.75rem] text-[var(--ink-muted)]">{label}</dt>
                    <dd className="max-w-[70%] text-right text-[0.8125rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">
                      {value || <span className="text-[var(--ink-muted)]/40">—</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </details>


          {/* -- Returns and refunds: only surfaced once the sale is paid -- */}
          {canRefund && ["PAID", "PARTIALLY_RETURNED"].includes(sale.status) ? (
          <details
            open={creditNotes.length > 0 || refunds.length > 0}
            className={cardClass}
          >
            <summary className="cursor-pointer px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:text-[var(--accent)]">
              Returns and refunds
            </summary>

            <div className="space-y-3 border-t border-[var(--line)] p-3">
              {/* Take items back: makes a credit note */}
              <form action={createCreditNoteAction} className={innerCard}>
                <div className={innerHead}>Take items back</div>
                <input type="hidden" name="saleId" value={sale.id} />
                <DataTable
                  frameless
                  dense
                  rows={sale.items}
                  getRowKey={(it) => it.id}
                  empty="No items on this sale."
                  columns={[
                    { key: "item", header: "Item", cell: (it) => it.description },
                    { key: "sold", header: "Sold", align: "right", className: "w-20 whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (it) => it.quantity },
                    {
                      key: "returnQty",
                      header: "How many came back",
                      align: "right",
                      className: "w-40",
                      cell: (it) => (
                        <input name={`returnQty:${it.id}`} defaultValue={0} inputMode="numeric" aria-label={`Return quantity for ${it.description}`} className={`${cellInput} text-right`} />
                      ),
                    },
                  ]}
                  renderMobileCard={(it) => (
                    <div className="flex items-end justify-between gap-3 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{it.description}</p>
                        <p className="mt-0.5 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{it.quantity} sold</p>
                      </div>
                      <div className="w-32 shrink-0">
                        <label htmlFor={`return-card-${it.id}`} className={labelClass}>How many came back</label>
                        <input id={`return-card-${it.id}`} name={`returnQty:${it.id}`} defaultValue={0} inputMode="numeric" className={cellInput} />
                      </div>
                    </div>
                  )}
                />
                <div className="grid items-end gap-2 border-t border-[var(--line)] p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <div>
                    <label htmlFor="return-reason" className={labelClass}>Why it came back</label>
                    <input id="return-reason" name="reason" className={fieldOnStrong} />
                  </div>
                  <SubmitButton size="sm" variant="secondary" pendingLabel="Creating…">Make credit note</SubmitButton>
                </div>
              </form>

              {/* Give money back: needs a credit note */}
              <div className={innerCard}>
                <div className={innerHead}>Give money back</div>
                {creditNotes.length === 0 ? (
                  <p className="px-3 py-2.5 text-[0.8125rem] text-[var(--ink-muted)]">Make a credit note first.</p>
                ) : (
                  <form action={createRefundAction} className="grid items-end gap-2 p-3 md:grid-cols-[210px_130px_170px_minmax(0,1fr)_auto]">
                    <input type="hidden" name="saleId" value={sale.id} />
                    <div>
                      <label htmlFor="refund-credit-note" className={labelClass}>Credit note</label>
                      <select id="refund-credit-note" name="creditNoteId" defaultValue={creditNotes[0]?.id} className={fieldOnStrong}>
                        {creditNotes.map((cn) => (
                          <option key={cn.id} value={cn.id}>
                            {docNo(cn.creditNoteNumber)} ({formatMoney(cn.totalAmount, normalizeCurrency(cn.currency, saleCurrency))})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="refund-amount" className={labelClass}>Amount {star}</label>
                      <input id="refund-amount" name="amount" inputMode="decimal" className={fieldOnStrong} required />
                    </div>
                    <div>
                      <label htmlFor="refund-rate" className={labelClass}>Rate to {org.baseCurrency}</label>
                      <input
                        id="refund-rate"
                        name="exchangeRateToBase"
                        inputMode="decimal"
                        title={`Only required when currency differs from ${org.baseCurrency}`}
                        className={fieldOnStrong}
                      />
                    </div>
                    <div>
                      <label htmlFor="refund-reference" className={labelClass}>Reference</label>
                      <input id="refund-reference" name="reference" className={fieldOnStrong} />
                    </div>
                    <ConfirmSubmitButton
                      message="Pay out this refund? Money leaves the till and this cannot be undone."
                      confirmLabel="Pay refund"
                      className={buttonClasses("danger", "sm", { className: "px-4" })}
                    >
                      Refund
                    </ConfirmSubmitButton>
                  </form>
                )}
              </div>

              {/* Credit notes: drawn only once there is one. */}
              {creditNotes.length > 0 ? (
              <div className="overflow-hidden rounded-lg border border-[var(--line)]">
                <div className={`${innerHead} bg-[var(--panel-strong)]`}>Credit notes</div>
                <div className="space-y-2 bg-[var(--panel)] p-3">
                  {creditNotes.map((cn) => (
                    <div key={cn.id} className={innerCard}>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-3 py-2">
                        <div className="min-w-0">
                          <p className="mono text-[0.8125rem] font-semibold text-[var(--ink)]">{docNo(cn.creditNoteNumber)}</p>
                          <p className="text-[0.75rem] text-[var(--ink-muted)]">
                            {formatEATDateTime(cn.issuedAt)}
                            {cn.reason ? `, ${cn.reason}` : ""}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <StatusBadge tone={cn.itemsReceivedBackAt ? "success" : "warning"} dot>
                            {cn.itemsReceivedBackAt ? "Items back in stock" : "Waiting for the items"}
                          </StatusBadge>
                          <p className="text-[0.8125rem] font-bold tabular-nums whitespace-nowrap text-[var(--ink)]">
                            {formatMoney(cn.totalAmount, normalizeCurrency(cn.currency, saleCurrency))}
                          </p>
                        </div>
                      </div>

                      {cn.items.length ? (
                        <DataTable
                          frameless
                          dense
                          rows={cn.items}
                          getRowKey={(it) => it.id}
                          columns={[
                            { key: "item", header: "Item", cell: (it) => it.description },
                            { key: "qty", header: "How many", align: "right", className: "w-24 whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (it) => it.quantity },
                            { key: "total", header: "Total", align: "right", className: "whitespace-nowrap tabular-nums", cell: (it) => formatMoney(it.lineTotal, normalizeCurrency(cn.currency, saleCurrency)) },
                          ]}
                          renderMobileCard={(it) => (
                            <div className="flex items-baseline justify-between gap-3 px-3 py-2.5">
                              <p className="min-w-0 text-[var(--ink)] [overflow-wrap:anywhere]">
                                {it.description} <span className="text-[0.75rem] tabular-nums text-[var(--ink-muted)]">x {it.quantity}</span>
                              </p>
                              <p className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">{formatMoney(it.lineTotal, normalizeCurrency(cn.currency, saleCurrency))}</p>
                            </div>
                          )}
                        />
                      ) : null}

                      {!cn.itemsReceivedBackAt ? (
                        <form action={markItemsReceivedBackAction} className="grid items-end gap-2 border-t border-[var(--line)] px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto]">
                          <input type="hidden" name="saleId" value={sale.id} />
                          <input type="hidden" name="creditNoteId" value={cn.id} />
                          <div>
                            <label htmlFor={`received-note-${cn.id}`} className={labelClass}>Note about the items</label>
                            <input id={`received-note-${cn.id}`} name="note" className={fieldOnStrong} />
                          </div>
                          <SubmitButton variant="secondary" size="sm">Mark items received</SubmitButton>
                        </form>
                      ) : cn.itemsReceivedBackNote ? (
                        <p className="border-t border-[var(--line)] px-3 py-2 text-[0.75rem] text-[var(--ink-muted)]">Note: {cn.itemsReceivedBackNote}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
              ) : null}

              {/* Refunds: drawn only once there is one. */}
              {refunds.length > 0 ? (
              <div className="overflow-hidden rounded-lg border border-[var(--line)]">
                <div className={`${innerHead} bg-[var(--panel-strong)]`}>Refunds</div>
                <DataTable
                  frameless
                  dense
                  rows={refunds}
                  getRowKey={(r) => r.id}
                  empty="No refunds yet."
                  columns={[
                    { key: "date", header: "Date", className: "whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)]", cell: (r) => formatEATDateTime(r.refundedAt) },
                    {
                      key: "creditNote",
                      header: "Credit note",
                      className: "mono text-[0.75rem] text-[var(--ink-muted)]",
                      cell: (r) => (r.creditNoteId ? (creditNotes.find((c) => c.id === r.creditNoteId)?.creditNoteNumber ?? "—") : "—"),
                    },
                    { key: "method", header: "How it was paid", cell: (r) => formatPaymentMethodLabel(r.method) },
                    { key: "ref", header: "Reference", className: "text-[0.75rem] text-[var(--ink-muted)]", cell: (r) => r.reference ?? dash },
                    { key: "amount", header: "Amount", align: "right", className: "whitespace-nowrap font-semibold tabular-nums", cell: (r) => formatMoney(r.amount, normalizeCurrency(r.currency, saleCurrency)) },
                  ]}
                  renderMobileCard={(r) => (
                    <div className="px-3 py-2.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="font-semibold text-[var(--ink)]">{formatPaymentMethodLabel(r.method)}</p>
                        <p className="shrink-0 font-bold tabular-nums text-[var(--ink)]">{formatMoney(r.amount, normalizeCurrency(r.currency, saleCurrency))}</p>
                      </div>
                      <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                        {formatEATDateTime(r.refundedAt)}
                        {r.creditNoteId ? `, ${creditNotes.find((c) => c.id === r.creditNoteId)?.creditNoteNumber ?? "—"}` : ""}
                        {r.reference ? `, reference ${r.reference}` : ""}
                      </p>
                    </div>
                  )}
                />
              </div>
              ) : null}
            </div>
          </details>
          ) : null}
        </div>

        <div className="min-w-0 xl:sticky xl:top-4 xl:order-first xl:self-start">
          <RecordSummaryRail
            headline={balance > 0
              ? { label: "Still to pay", value: formatMoney(balance, saleCurrency), tone: "warn" }
              : { label: "Total", value: formatMoney(sale.totalAmount, saleCurrency), tone: sale.status === "PAID" ? "good" : "ink" }}
            rows={[
              { label: "Before tax", value: formatMoney(sale.subtotal, saleCurrency) },
              ...(sale.discountAmount > 0 ? [{ label: "Discount", value: `−${formatMoney(sale.discountAmount, saleCurrency)}` }] : []),
              { label: sale.taxApplicable ? "Tax" : "Tax (not charged)", value: sale.vatAmount > 0 ? formatMoney(sale.vatAmount, saleCurrency) : "—" },
              // The headline already shows the total when nothing is owed.
              ...(balance > 0 ? [{ label: "Total", value: formatMoney(sale.totalAmount, saleCurrency) }] : []),
              ...(owed.credited > 0 ? [{ label: "Taken back", value: `−${formatMoney(owed.credited, saleCurrency)}` }] : []),
              { label: refundedTotal > 0 ? "Paid, after refunds" : "Paid", value: formatMoney(owed.netPaid, saleCurrency) },
              // The headline already shows what is owed when something is.
              ...(balance > 0 || sale.items.length === 0 ? [] : [{ label: "Still to pay", value: owed.doc.inFavour > 0 ? `${formatMoney(owed.doc.inFavour, saleCurrency)} owed to the customer` : "Paid up" }]),
              ...(refundedTotal > 0 ? [{ label: "Refunded", value: formatMoney(refundedTotal, saleCurrency) }] : []),
              { label: "Items", value: sale.items.length },
              { label: "Branch", value: sale.branch?.name ?? "No branch" },
              ...(sale.notes ? [{ label: "Note for staff", value: sale.notes }] : []),
              { label: "Made on", value: formatEATDateTime(sale.createdAt) },
              ...(sale.paidAt ? [{ label: "Paid on", value: formatEATDateTime(sale.paidAt) }] : []),
              ...(sale.invoiceNumber ? [{ label: "Invoice", value: sale.invoiceNumber }] : []),
            ] as SummaryRow[]}
          />
        </div>
      </div>
    </div>
  );
}
