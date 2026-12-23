"use server";

import { tidySupplierNames } from "@/lib/names/tidy";
import { shortId } from "@/lib/routing/short-ref";
import { checkPartLimit, checkPlanLimit } from "@/lib/plan-limits";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchForNewRecord, branchWhere, canSeeBranch, type BranchActor } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { redirect } from "next/navigation";
import { assertOrgCanMutate } from "@/lib/org-write";
import { parsePastDate } from "@/lib/inventory/purchase-date";
import { notifyStockReceived } from "@/lib/notifications";

import { billWholeOrder } from "./bill";
import { addPurchaseDetails, PurchaseRefused } from "@/lib/inventory/purchase-details";
import { recordAudit } from "@/lib/audit/record";
import { flash } from "@/lib/flash";
import { baseQuantitiesToReverse } from "@/lib/inventory/grn-reversal";
import { linesHoldingDelivery } from "@/lib/commercial/invoice-stock";
import { parseSerials } from "@/lib/inventory/serials";
import { moveStock, StockRefused } from "@/lib/inventory/stock";
import { itemForPurchase, newItemNames } from "@/lib/inventory/new-item";
async function requireAdmin() {
  const ctx = await requireOrgSession();
  await assertModule(ctx.orgId, "PURCHASE_ORDERS");
  if (!can.manageInventory(ctx.user)) redirect("/inventory");
  assertOrgCanMutate({ access: ctx.org.access, userRole: ctx.user.role, userAccessMode: ctx.user.accessMode, kind: "GENERAL" });
  return ctx;
}

async function generateGrnNumber(orgId: string): Promise<string> {
  return nextUniversalNumber(orgId, "GRN", {
    taken: async (candidate) =>
      Boolean(await prisma.goodsReceived.findFirst({ where: { grnNumber: candidate }, select: { id: true } })),
  });
}

function parseOptionalDate(raw: FormDataEntryValue | null, label: string): { date: Date | null; error?: string } {
  const value = String(raw ?? "").trim();
  if (!value) return { date: null };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { date: null, error: `${label} is invalid` };
  return { date };
}

// ── Shared receipt logic ─────────────────────────────────────────────────────
// The stock-in transaction (GRN + per-line base-unit stock + weighted cost +
// PO status), shared by manual receiving and the one-click "Receive now" flow so
// the stock/cost/UOM math lives in exactly one place.
type ReceiptUpdate = { id: string; qtyReceived: number; partId: string | null; delta: number; description: string; unitCost: number; purchaseFactor: number; serials?: string[] };

/** Why these typed lines cannot be added to stock: the plan's item limit. */
async function newItemsRefused(orgId: string, descriptions: string[]): Promise<string | null> {
  const names = await newItemNames(prisma, orgId, descriptions);
  if (!names.length) return null;
  const limit = await checkPartLimit(orgId, names.length);
  return limit.allowed ? null : limit.reason;
}

async function performReceipt(
  orgId: string,
  userId: string,
  po: { id: string; supplierId: string; reference: string | null; receivedAt: Date | null },
  locationId: string,
  updates: ReceiptUpdate[],
  branchActor?: BranchActor,
): Promise<string> {
  // GRN numbers allocate read-max: retry the whole receipt on collision.
  // Replay-safe — everything mutating lives inside the transaction.
  let grnId = "";
  let grnNumber = "";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    grnNumber = await generateGrnNumber(orgId);
    try {
      await prisma.$transaction(async (tx) => {
    // GRN shell first; item rows are written per applied delta below, so a
    // clamped concurrent receive records what moved, not the stale request.
    // Goods are received at a location, so the note takes its branch (ADR-012).
    const receivedAt = await tx.stockLocation.findFirst({ where: { id: locationId, orgId }, select: { branchId: true } });
    const grn = await tx.goodsReceived.create({
      data: {
        orgId,
        branchId: await branchForNewRecord(tx, orgId, branchActor, receivedAt?.branchId),
        grnNumber,
        supplierId: po.supplierId,
        poId: po.id,
        locationId,
        createdById: userId,
      },
      select: { id: true },
    });
    grnId = grn.id;

    for (const u of updates) {
      // Re-read inside the txn: a concurrent receive may have moved
      // qtyReceived since the form was rendered. Clamp to what is still
      // open instead of overwriting with a stale absolute.
      const live = await tx.purchaseOrderItem.findFirst({
        where: { id: u.id, po: { id: po.id, orgId } },
        select: { qtyReceived: true, qtyOrdered: true },
      });
      if (!live) continue;
      const want = Math.min(u.qtyReceived, live.qtyOrdered);
      const delta = want - live.qtyReceived;
      if (delta <= 0) continue;
      // Something typed by hand becomes a stock item as it arrives.
      const item = u.partId ? { id: u.partId, purchaseFactor: u.purchaseFactor } : await itemForPurchase(tx, orgId, u.description);
      await tx.purchaseOrderItem.update({ where: { id: u.id }, data: { qtyReceived: want, partId: item.id } });
      await tx.goodsReceivedItem.create({
        data: {
          grnId,
          poItemId: u.id,
          partId: item.id,
          description: u.description,
          quantity: delta,
          unitCost: u.unitCost,
        },
      });
      // Convert purchase units → base stock units; cost is per base unit.
      const baseDelta = delta * item.purchaseFactor;
      const baseUnitCost = item.purchaseFactor !== 1 ? u.unitCost / item.purchaseFactor : u.unitCost;
      // A positive receipt price blends into the part's weighted-average cost.
      await moveStock(tx, {
        orgId,
        partId: item.id,
        change: baseDelta,
        locationId,
        source: { type: "GRN", id: grnId },
        reason: `Received via ${grnNumber}`,
        userId,
        receiptCost: baseUnitCost,
        serials: u.serials,
      });
    }

    const allItems = await tx.purchaseOrderItem.findMany({ where: { poId: po.id } });
    const allReceived = allItems.every((i) => i.qtyReceived >= i.qtyOrdered);
    const anyReceived = allItems.some((i) => i.qtyReceived > 0);
    const newStatus = allReceived ? "RECEIVED" : anyReceived ? "PARTIAL" : "ORDERED";
    await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: newStatus as never, receivedAt: allReceived ? new Date() : po.receivedAt } });
      });
      break;
    } catch (error) {
      const dupe = error instanceof Error && "code" in error && (error as { code?: string }).code === "P2002";
      if (!dupe) throw error;
      if (attempt >= 2) throw new Error("Could not number the goods receipt. Please try again.");
      // Collision: loop regenerates the number and replays the receipt.
    }
  }
  if (!grnId) throw new Error("Could not number the goods receipt. Please try again.");

  await writeSystemAuditEvent({
    orgId,
    actorUserId: userId,
    entityType: "GoodsReceived",
    entityId: grnId,
    action: "GOODS_RECEIVED",
    summary: `${grnNumber} received against PO ${po.reference ?? po.id} (${updates.length} line${updates.length === 1 ? "" : "s"})`,
  });

  revalidatePath(`/inventory/purchase-orders/${po.id}`);
  revalidatePath("/inventory/purchase-orders");
  revalidatePath("/inventory/goods-received");
  revalidatePath("/inventory");

  const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
  notifyStockReceived({ orgId, grnNumber, poReference: po.reference ?? undefined, itemCount: updates.length, actorName: actor?.name ?? actor?.email ?? "Unknown" }).catch(() => {});
  return grnId;
}

// ── Create PO ──────────────────────────────────────────────────────────────

export async function createPurchaseOrderAction(
  formData: FormData,
): Promise<{ id?: string; error?: string }> {
  const { orgId, session, org, user } = await requireAdmin();

  const supplierId = String(formData.get("supplierId") ?? "").trim();
  if (!supplierId) return { error: "Supplier is required" };

  const supplier = await prisma.supplier.findFirst({
    where: { id: supplierId, orgId, isActive: true },
    select: { id: true },
  });
  if (!supplier) return { error: "Supplier not found or inactive" };

  const reference = String(formData.get("reference") ?? "").trim() || null;
  const orderedAtResult = parseOptionalDate(formData.get("orderedAt"), "Order date");
  const expectedAtResult = parseOptionalDate(formData.get("expectedAt"), "Expected delivery");
  if (orderedAtResult.error) return { error: orderedAtResult.error };
  if (expectedAtResult.error) return { error: expectedAtResult.error };
  const orderedAt = orderedAtResult.date;
  const expectedAt = expectedAtResult.date;
  if (orderedAt && expectedAt && expectedAt < orderedAt) return { error: "Expected delivery cannot be before the order date" };
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const issueNow = String(formData.get("issueNow") ?? "") === "1";

  // items encoded as JSON array of { description, qtyOrdered, unitCost, partId? }
  let rawItems: Array<{ description: string; qtyOrdered: number; unitCost: number; partId?: string }> = [];
  try {
    rawItems = JSON.parse(String(formData.get("items") ?? "[]"));
  } catch {
    return { error: "Invalid items data" };
  }

  const items = rawItems.map((item) => ({
    description: String(item.description ?? "").trim(),
    qtyOrdered: Math.floor(Number(item.qtyOrdered)),
    unitCost: Number(item.unitCost),
    partId: item.partId ? String(item.partId).trim() : null,
  }));

  if (!items.length) return { error: "Add at least one item" };
  for (const item of items) {
    if (!item.description) return { error: "All items need a description" };
    if (!Number.isFinite(item.qtyOrdered) || item.qtyOrdered < 1) return { error: "Quantity must be at least 1" };
    if (!Number.isFinite(item.unitCost) || item.unitCost < 0) return { error: "Unit cost cannot be negative" };
  }
  if (issueNow && items.some((item) => item.unitCost <= 0)) return { error: "Issued purchase orders cannot contain zero-cost lines" };

  const partIds = [...new Set(items.map((item) => item.partId).filter((id): id is string => Boolean(id)))];
  if (partIds.length) {
    const validParts = await prisma.part.findMany({
      where: { id: { in: partIds }, orgId, isActive: true },
      select: { id: true },
    });
    if (validParts.length !== partIds.length) return { error: "One or more inventory items are inactive or not found" };
  }

  const poLimit = await checkPlanLimit(orgId, "purchaseOrdersPerMonth");
  if (!poLimit.allowed) return { error: poLimit.reason };

  try {
    // Universal PO numbering; a typed reference still wins when given.
    const poReference = reference ?? (await nextUniversalNumber(orgId, "PO"));
    const po = await prisma.purchaseOrder.create({
      data: {
        orgId,
        branchId: await branchForNewRecord(prisma, orgId, user),
        supplierId,
        status: issueNow ? "ORDERED" : "DRAFT",
        currency: org.baseCurrency,
        reference: poReference,
        orderedAt: orderedAt ?? (issueNow ? new Date() : null),
        expectedAt,
        notes,
        items: {
          create: items.map((item) => ({
            description: item.description,
            qtyOrdered: item.qtyOrdered,
            unitCost: item.unitCost,
            partId: item.partId || null,
          })),
        },
      },
    });
    await writeSystemAuditEvent({ orgId, actorUserId: session.user.id, entityType: "PurchaseOrder", entityId: po.id, action: "PURCHASE_ORDER_CREATED", summary: `PO ${poReference} created${issueNow ? " (issued)" : ""}` });
    revalidatePath("/inventory/purchase-orders");
    return { id: po.id };
  } catch {
    return { error: "Failed to create purchase order" };
  }
}

// ── Quick-add supplier ───────────────────────────────────────────────────────
// Mirrors the inline stock-location create on the receive page so raising an
// order is never a dead-end: an inventory manager can add a supplier without
// leaving the New PO form.
export async function quickCreateSupplierAction(
  name: string,
): Promise<{ id?: string; name?: string; error?: string }> {
  const { orgId } = await requireAdmin();
  const clean = String(name ?? "").trim();
  if (clean.length < 2) return { error: "Enter a supplier name (at least 2 characters)" };
  const supplierLimit = await checkPlanLimit(orgId, "suppliers");
  if (!supplierLimit.allowed) return { error: supplierLimit.reason };
  try {
    const supplier = await prisma.supplier.create({
      data: { orgId, name: tidySupplierNames({ name: clean }).name, isActive: true },
      select: { id: true, name: true },
    });
    revalidatePath("/inventory/suppliers");
    return { id: supplier.id, name: supplier.name };
  } catch {
    return { error: "Failed to add supplier" };
  }
}

// ── Create + receive in one action ───────────────────────────────────────────
// The realistic small-shop flow: bought stock over the counter, stock it in now.
// Creates the PO as ORDERED, ensures a stock location (creating a default one if
// the org has none — mirroring the inline location-create on the receive page),
// receives every line in full and bills it, so what is owed to the supplier is
// there to pay. Payment stays a separate step: only that moves money.
export async function createAndReceivePurchaseOrderAction(
  formData: FormData,
): Promise<{ id?: string; error?: string; outcome?: PurchaseOutcome }> {
  formData.set("issueNow", "1");
  const refusal = await typedLinesRefused(formData);
  if (refusal) return { error: refusal };
  const created = await createPurchaseOrderAction(formData);
  if (created.error || !created.id) return created;
  const poId = created.id;

  // The order is saved from here on. A later step that fails must not read as
  // a failed purchase, or saving again buys and stocks everything twice.
  const { orgId, session, user } = await requireAdmin();
  const received = await receiveWholeOrder(poId, orgId, session.user.id, user).catch((error) => {
    console.error("[purchase] receiving failed", { poId, error });
  });
  // Read back rather than trusted: the stock may be in although a step after it failed.
  const grn = received ?? (await prisma.goodsReceived.findFirst({ where: { orgId, poId }, select: { id: true } }).catch(() => null))?.id;
  if (!grn) return { id: poId, outcome: "NOT_RECEIVED" };

  const billed = await billWholeOrder(poId, orgId);
  revalidatePath(`/inventory/purchase-orders/${poId}`);
  return { id: poId, outcome: billed.error ? "NOT_BILLED" : "BILLED" };
}

/** Checked before the order is saved, so a full plan is not left with half a purchase. */
async function typedLinesRefused(formData: FormData): Promise<string | null> {
  const { orgId } = await requireAdmin();
  try {
    const items = JSON.parse(String(formData.get("items") ?? "[]")) as Array<{ description?: string; partId?: string }>;
    return await newItemsRefused(orgId, items.filter((i) => !i.partId && String(i.description ?? "").trim()).map((i) => String(i.description)));
  } catch {
    return null; // createPurchaseOrderAction says what is wrong with the lines.
  }
}

type PurchaseOutcome = "BILLED" | "NOT_BILLED" | "NOT_RECEIVED";

/** Receive every line of an order in full. Returns the goods-received note. */
async function receiveWholeOrder(poId: string, orgId: string, userId: string, user: { role: string; branchId?: string | null }): Promise<string> {

  // Ensure a stock location to receive into; create a default one if none exists.
  // At a location of the person's own branch (ADR-012).
  let location = await prisma.stockLocation.findFirst({
    where: { orgId, ...branchWhere(user), isActive: true },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!location) {
    location = await prisma.stockLocation.create({
      data: { orgId, name: "Main Store", branchId: await branchForNewRecord(prisma, orgId, user), isActive: true },
      select: { id: true },
    });
  }

  const po = await prisma.purchaseOrder.findUnique({
    where: { id: poId },
    include: { items: { include: { part: true } } },
  });
  if (!po || po.orgId !== orgId) throw new Error("Order not found after saving");

  const updates: ReceiptUpdate[] = po.items
    .filter((item) => item.qtyOrdered > item.qtyReceived)
    .map((item) => ({
      id: item.id,
      qtyReceived: item.qtyOrdered,
      partId: item.partId,
      delta: item.qtyOrdered - item.qtyReceived,
      description: item.description,
      unitCost: item.unitCost,
      purchaseFactor: item.part?.purchaseUomFactor && item.part.purchaseUomFactor > 0 ? item.part.purchaseUomFactor : 1,
    }));

  return performReceipt(orgId, userId, { id: po.id, supplierId: po.supplierId, reference: po.reference, receivedAt: po.receivedAt }, location.id, updates, user);
}

// ── Update PO status / meta ────────────────────────────────────────────────

export async function updatePurchaseOrderAction(
  formData: FormData,
): Promise<{ error?: string }> {
  const { orgId, user } = await requireAdmin();

  const id = formData.get("id") as string;
  const po = await prisma.purchaseOrder.findUnique({
    where: { id },
    select: { orgId: true, branchId: true, status: true, items: { select: { qtyReceived: true } } },
  });
  // An order of another branch is treated as not there (ADR-012).
  if (!po || po.orgId !== orgId || !canSeeBranch(user, po.branchId)) return { error: "Not found" };

  const requestedStatus = String(formData.get("status") ?? po.status).trim();
  const status = ["DRAFT", "ORDERED", "PARTIAL", "CANCELLED"].includes(requestedStatus) ? requestedStatus : po.status;
  if (status === "CANCELLED" && po.items.some((item) => item.qtyReceived > 0)) {
    return { error: "Cannot cancel a purchase order after receiving stock" };
  }
  const reference = (formData.get("reference") as string).trim() || null;
  const orderedAtResult = parseOptionalDate(formData.get("orderedAt"), "Order date");
  const expectedAtResult = parseOptionalDate(formData.get("expectedAt"), "Expected delivery");
  if (orderedAtResult.error) return { error: orderedAtResult.error };
  if (expectedAtResult.error) return { error: expectedAtResult.error };
  if (orderedAtResult.date && expectedAtResult.date && expectedAtResult.date < orderedAtResult.date) {
    return { error: "Expected delivery cannot be before the order date" };
  }
  const notes = (formData.get("notes") as string).trim() || null;

  await prisma.purchaseOrder.update({
    where: { id },
    data: {
      status: status as never,
      reference,
      orderedAt: orderedAtResult.date,
      expectedAt: expectedAtResult.date,
      notes,
    },
  });

  revalidatePath(`/inventory/purchase-orders/${id}`);
  return {};
}

export async function setPurchaseOrderStatusAction(formData: FormData): Promise<void> {
  const { orgId, session, user } = await requireAdmin();
  const id = String(formData.get("id") ?? "").trim();
  const status = String(formData.get("status") ?? "").trim();
  if (!id || !["DRAFT", "ORDERED", "CANCELLED"].includes(status)) return;

  const po = await prisma.purchaseOrder.findFirst({
    where: { id, orgId, ...branchWhere(user) },
    include: { items: { select: { qtyReceived: true, unitCost: true } } },
  });
  // These were bare returns, so "Issue" on a draft with an unpriced line — the
  // ordinary case — did nothing at all and said nothing.
  // `redirect` throws, so these both narrow `po` and give the user a reason.
  const poError = (msg: string) => `/inventory/purchase-orders/${shortId(id)}?error=${encodeURIComponent(msg)}`;
  if (!po) redirect(poError("That purchase order could not be found."));
  if (po.status === "RECEIVED") redirect(poError("This order is already fully received."));
  if (status === "ORDERED" && po.items.some((item) => item.unitCost <= 0)) {
    redirect(poError("Every line needs a unit cost before the order can be issued."));
  }
  if (po.items.some((item) => item.qtyReceived > 0) && status !== "ORDERED") {
    redirect(poError("Stock has already been received against this order, so its status cannot change."));
  }

  await prisma.purchaseOrder.update({
    where: { id },
    data: {
      status: status as never,
      orderedAt: status === "ORDERED" && !po.orderedAt ? new Date() : po.orderedAt,
      receivedAt: null,
    },
  });

  await writeSystemAuditEvent({ orgId, actorUserId: session.user.id, entityType: "PurchaseOrder", entityId: id, action: "PURCHASE_ORDER_STATUS_CHANGED", summary: `PO status set to ${status}` });

  revalidatePath("/inventory/purchase-orders");
  revalidatePath(`/inventory/purchase-orders/${id}`);
}

export async function deletePurchaseOrderAction(formData: FormData): Promise<void> {
  const { orgId, session, user } = await requireAdmin();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;

  const po = await prisma.purchaseOrder.findFirst({
    where: { id, orgId, ...branchWhere(user) },
    select: {
      id: true,
      reference: true,
      items: { select: { qtyReceived: true } },
      _count: { select: { goodsReceivedNotes: true, supplierBills: true } },
    },
  });
  if (!po) return;

  // Never hard-delete a PO once stock was received or a GRN/bill is linked —
  // deletion would orphan those records and leave received stock unreversed.
  if (
    po.items.some((item) => item.qtyReceived > 0) ||
    po._count.goodsReceivedNotes > 0 ||
    po._count.supplierBills > 0
  ) {
    return;
  }

  await prisma.purchaseOrder.delete({ where: { id } });
  await writeSystemAuditEvent({ orgId, actorUserId: session.user.id, entityType: "PurchaseOrder", entityId: id, action: "PURCHASE_ORDER_DELETED", summary: `PO ${po.reference ?? id} deleted` });

  revalidatePath("/inventory/purchase-orders");
  revalidatePath("/inventory/goods-received");
  revalidatePath("/inventory/supplier-bills");
  redirect(flash("/inventory/purchase-orders", "Purchase order deleted"));
}

// ── Supplier and cost, added after the goods ─────────────────────────────────
// Goods put in stock from an invoice may have neither yet. What is known is
// saved; once both are there the supplier bill is made.
export async function addPurchaseDetailsAction(input: {
  poId: string;
  supplierId: string | null;
  boughtOn: string | null;
  costs: Array<{ itemId: string; unitCost: number }>;
}): Promise<{ error?: string; outcome?: "SAVED" | "BILLED" | "NOT_BILLED" }> {
  const { orgId, session, user } = await requireAdmin();
  const poId = String(input.poId ?? "");
  const bought = parsePastDate(input.boughtOn);
  if (bought.error) return { error: bought.error };
  const costs = new Map<string, number>();
  for (const row of Array.isArray(input.costs) ? input.costs : []) {
    const cost = Number(row.unitCost);
    if (!Number.isFinite(cost) || cost <= 0) return { error: "Enter a cost of more than zero." };
    costs.set(String(row.itemId), cost);
  }
  const po = await prisma.purchaseOrder.findFirst({ where: { id: poId, orgId, ...branchWhere(user) }, select: { id: true } });
  if (!po) return { error: "Purchase not found." };

  let complete = false;
  try {
    await prisma.$transaction(async (tx) => {
      const done = await addPurchaseDetails(tx, { orgId, poId, supplierId: input.supplierId ? String(input.supplierId) : null, boughtOn: bought.date, costs });
      complete = done.complete;
      await recordAudit({
        orgId, actorUserId: session.user.id, entityType: "PurchaseOrder", entityId: poId, action: "PURCHASE_DETAILS_ADDED",
        summary: `${done.reference}: supplier ${done.supplierName}, total ${done.total.toLocaleString()}`,
      }, tx);
    });
  } catch (error) {
    if (error instanceof PurchaseRefused) return { error: error.message };
    throw error;
  }
  const billed = complete ? await billWholeOrder(poId, orgId) : null;
  revalidatePath(`/inventory/purchase-orders/${poId}`);
  revalidatePath("/inventory/purchase-orders");
  revalidatePath("/inventory");
  revalidatePath("/documents/invoices", "layout");
  return { outcome: !billed ? "SAVED" : billed.error ? "NOT_BILLED" : "BILLED" };
}

// ── Receive stock (mark items received, update Part qty) ───────────────────

export async function receiveStockAction(
  formData: FormData,
): Promise<{ error?: string }> {
  const { orgId, session, user } = await requireAdmin();

  const poId = formData.get("poId") as string;
  const locationId = String(formData.get("locationId") ?? "").trim();
  if (!locationId) return { error: "Stock location is required" };

  const location = await prisma.stockLocation.findUnique({
    where: { id: locationId },
    select: { orgId: true, isActive: true, branchId: true },
  });
  // A location or order of another branch is treated as not there (ADR-012).
  if (!location || location.orgId !== orgId || !location.isActive || !canSeeBranch(user, location.branchId)) return { error: "Stock location not found" };

  const po = await prisma.purchaseOrder.findUnique({
    where: { id: poId },
    include: { items: { include: { part: true } } },
  });
  if (!po || po.orgId !== orgId || !canSeeBranch(user, po.branchId)) return { error: "Not found" };
  if (!["ORDERED", "PARTIAL"].includes(po.status)) return { error: "This purchase order cannot receive stock" };

  // qtyReceived_<itemId> fields in formData
  const updates: ReceiptUpdate[] = [];

  for (const item of po.items) {
    const val = parseInt(formData.get(`qtyReceived_${item.id}`) as string, 10);
    if (isNaN(val) || val < 0) continue;
    if (val > item.qtyOrdered) return { error: `Received quantity cannot exceed ordered quantity for ${item.description}` };
    if (val < item.qtyReceived) return { error: "Use adjustments or returns to reduce previously received stock" };
    const delta = val - item.qtyReceived;
    if (delta === 0) continue;
    // Base stock units per purchase unit (e.g. a box of 12). Received qty stays
    // in purchase units on the PO/GRN; stock moves in base units.
    const purchaseFactor = item.part?.purchaseUomFactor && item.part.purchaseUomFactor > 0 ? item.part.purchaseUomFactor : 1;
    updates.push({ id: item.id, qtyReceived: val, partId: item.partId, delta, description: item.description, unitCost: item.unitCost, purchaseFactor, serials: parseSerials(String(formData.get(`serials_${item.id}`) ?? "")) });
  }

  if (!updates.length) return { error: "No changes to save" };
  const refusal = await newItemsRefused(orgId, updates.filter((u) => !u.partId).map((u) => u.description));
  if (refusal) return { error: refusal };
  try {
    await performReceipt(orgId, session.user.id, po, locationId, updates, user);
  } catch (error) {
    // A serial number already in stock, or more of them than units.
    if (error instanceof StockRefused) return { error: error.message };
    throw error;
  }
  return {};
}

// Thrown inside the reversal transaction so it rolls back whole.
class GrnReversalError extends Error {}

/**
 * M5: reverse (void) a posted goods-received note. Decrements the received
 * stock, writes reversal ledger rows, rolls the PO status back, and marks the
 * GRN CANCELLED. Blocked when the GRN is already billed, or when reversing
 * would drive stock negative (the goods have since moved out).
 */
export async function reverseGoodsReceivedAction(formData: FormData): Promise<{ error?: string }> {
  const { orgId, session, user } = await requireAdmin();
  const grnId = String(formData.get("grnId") ?? "").trim();
  if (!grnId) return { error: "Missing goods-received note" };

  const grn = await prisma.goodsReceived.findFirst({
    where: { id: grnId, orgId, ...branchWhere(user), status: "POSTED" },
    select: {
      id: true, grnNumber: true, poId: true, locationId: true,
      items: { select: { partId: true, poItemId: true, quantity: true } },
    },
  });
  if (!grn) return { error: "Goods-received note not found or already reversed" };

  // Billed against this note, or against its order with no note named: the
  // bill paid for what this note received (finding 51).
  const billed = await prisma.supplierBill.findFirst({
    where: {
      orgId,
      status: { not: "CANCELLED" },
      OR: [{ grnId }, ...(grn.poId ? [{ poId: grn.poId, grnId: null }] : [])],
    },
    select: { billNumber: true },
  });
  if (billed) return { error: `Cannot reverse — this GRN is billed on ${billed.billNumber}. Cancel the bill first.` };

  // Refusals are thrown inside the transaction (GrnReversalError) so nothing
  // half-applies; a completed transaction has reversed every line.
  try {
    await prisma.$transaction(async (tx) => {
      // Re-check inside: a concurrent reversal may have cancelled it already.
      const live = await tx.goodsReceived.findFirst({ where: { id: grn.id, orgId, status: "POSTED" }, select: { id: true } });
      if (!live) throw new GrnReversalError("Goods-received note is no longer reversible.");
      const [held] = await linesHoldingDelivery(tx, orgId, grn.grnNumber);
      if (held) throw new GrnReversalError(`These goods were sold on invoice ${held.invoiceNumber}. Undo the match there first.`);

      // Stock leaves the receiving location again. moveStock refuses a line
      // whose stock has since been sold or moved, which rolls the whole
      // reversal back: either every line reverses or none does.
      // What the receipt put into stock, per part, in base units, read from
      // the stock ledger (lib/inventory/grn-reversal.ts says why).
      const recorded = await tx.partStockTransaction.groupBy({
        by: ["partId"],
        where: { orgId, sourceType: "GRN", sourceId: grn.id, type: "IN" },
        _sum: { quantity: true },
      });
      // The cost each part came in at, quantity-weighted, to take its share
      // of the average cost back out (finding 50).
      const inRows = await tx.partStockTransaction.findMany({
        where: { orgId, sourceType: "GRN", sourceId: grn.id, type: "IN", unitCost: { not: null } },
        select: { partId: true, quantity: true, unitCost: true },
      });
      const costIn = new Map<string, { qty: number; value: number }>();
      for (const row of inRows) {
        const c = costIn.get(row.partId) ?? { qty: 0, value: 0 };
        costIn.set(row.partId, { qty: c.qty + row.quantity, value: c.value + row.quantity * (row.unitCost ?? 0) });
      }
      const parts = await tx.part.findMany({
        where: { orgId, id: { in: grn.items.flatMap((item) => (item.partId ? [item.partId] : [])) } },
        select: { id: true, purchaseUomFactor: true },
      });
      const packSize = new Map(parts.map((part) => [part.id, part.purchaseUomFactor ?? 1]));
      const toReverse = baseQuantitiesToReverse(
        grn.items,
        new Map(recorded.map((row) => [row.partId, row._sum.quantity ?? 0])),
        (partId) => packSize.get(partId) ?? 1,
      );

      for (const [index, item] of grn.items.entries()) {
        // A part deleted since, or one from another organisation, is skipped as before.
        if (!item.partId || item.quantity <= 0 || !packSize.has(item.partId)) continue;
        const line = { partId: item.partId, poItemId: item.poItemId, quantity: item.quantity };
        const baseQuantity = toReverse[index];
        if (baseQuantity > 0) {
          await moveStock(tx, {
            orgId,
            partId: item.partId,
            change: -baseQuantity,
            locationId: grn.locationId,
            source: { type: "GRN", id: grn.id },
            reason: `Reversal of ${grn.grnNumber}`,
            userId: session.user.id,
            // The units this delivery brought in and that are still there.
            serials: (await tx.itemSerial.findMany({
              where: { orgId, partId: item.partId, grnId: grn.id, locationId: grn.locationId, status: "IN_STOCK" },
              select: { serial: true },
            })).map((unit) => unit.serial).slice(0, baseQuantity),
            reversedReceiptCost: (() => {
              const c = costIn.get(item.partId!);
              return c && c.qty > 0 ? c.value / c.qty : null;
            })(),
          }).catch((err) => {
            if (err instanceof StockRefused && err.code === "INSUFFICIENT_STOCK") {
              throw new GrnReversalError("Cannot reverse — some received stock has already been sold or moved out of the receiving location.");
            }
            if (err instanceof StockRefused) throw new GrnReversalError(err.message);
            throw err;
          });
        }
        if (line.poItemId) {
          const poItem = await tx.purchaseOrderItem.findFirst({ where: { id: line.poItemId, po: { orgId } }, select: { qtyReceived: true } });
          await tx.purchaseOrderItem.update({
            where: { id: line.poItemId },
            data: { qtyReceived: Math.max(0, (poItem?.qtyReceived ?? 0) - line.quantity) },
          });
        }
      }

      await tx.goodsReceived.updateMany({ where: { id: grn.id, orgId }, data: { status: "CANCELLED" } });

      // Roll the PO status back to match the reduced received quantities.
      if (grn.poId) {
        const allItems = await tx.purchaseOrderItem.findMany({ where: { poId: grn.poId, po: { orgId } }, select: { qtyOrdered: true, qtyReceived: true } });
        const allReceived = allItems.length > 0 && allItems.every((i) => i.qtyReceived >= i.qtyOrdered);
        const anyReceived = allItems.some((i) => i.qtyReceived > 0);
        await tx.purchaseOrder.updateMany({
          where: { id: grn.poId, orgId },
          data: { status: (allReceived ? "RECEIVED" : anyReceived ? "PARTIAL" : "ORDERED") as never },
        });
      }
      return { ok: true as const };
      });
  } catch (err) {
    if (err instanceof GrnReversalError) return { error: err.message };
    throw err;
  }


  await writeSystemAuditEvent({
    orgId,
    actorUserId: session.user.id,
    entityType: "GoodsReceived",
    entityId: grnId,
    action: "GOODS_RECEIVED_REVERSED",
    summary: `${grn.grnNumber} reversed (${grn.items.length} line${grn.items.length === 1 ? "" : "s"})`,
  });

  revalidatePath("/inventory/goods-received");
  revalidatePath(`/inventory/goods-received/${grnId}`);
  if (grn.poId) revalidatePath(`/inventory/purchase-orders/${grn.poId}`);
  return {};
}
