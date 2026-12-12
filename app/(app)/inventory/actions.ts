"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { can } from "@/lib/permissions";
import { checkPartLimit } from "@/lib/plan-limits";
import { notifyStockAlert } from "@/lib/notifications";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";

import { flash } from "@/lib/flash";
import { moveStock } from "@/lib/inventory/stock";
import { generatePartSku } from "@/lib/inventory/part-sku";
import { whyNotDeletable } from "@/lib/inventory/retire";
type StockTxnType = "IN" | "OUT" | "ADJUST";

export async function createPartAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVENTORY");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.manageInventory(user)) redirect("/dashboard");

  let sku = String(formData.get("sku") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const manufacturer = String(formData.get("manufacturer") ?? "").trim();
  const unitCostRaw = String(formData.get("unitCost") ?? "").trim();
  const reorderRaw = String(formData.get("reorderLevel") ?? "").trim();
  const sellingRaw = String(formData.get("sellingPrice") ?? "").trim();
  const taxRateRaw = String(formData.get("taxRate") ?? "").trim();
  const qtyRaw = String(formData.get("qtyOnHand") ?? "").trim();
  const category = String(formData.get("category") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const shortDescription = String(formData.get("shortDescription") ?? "").trim();
  const taxable = String(formData.get("taxable") ?? "true") !== "false";
  const active = String(formData.get("active") ?? "true") !== "false";

  // Name is required; SKU is optional — auto-generate a unique one when blank.
  if (!name) redirect("/inventory?add=1&error=Item+name+is+required#add-part");
  if (!sku) sku = await generatePartSku(orgId);

  const unitCost = unitCostRaw ? Number(unitCostRaw) : null;
  const sellingPrice = sellingRaw ? Number(sellingRaw) : null;
  const taxRate = taxRateRaw ? Number(taxRateRaw) : null;
  const reorderLevel = reorderRaw ? Math.max(0, Math.floor(Number(reorderRaw))) : 0;
  const openingQty = qtyRaw ? Math.max(0, Math.floor(Number(qtyRaw))) : 0;

  // Full product profile — shared by create and reactivate-existing.
  const productFields = {
    name,
    manufacturer: manufacturer || null,
    unitCost: unitCost !== null && Number.isFinite(unitCost) ? unitCost : null,
    sellingPrice: sellingPrice !== null && Number.isFinite(sellingPrice) ? sellingPrice : null,
    category: category || null,
    description: description || null,
    shortDescription: shortDescription || null,
    taxable,
    taxRate: taxRate !== null && Number.isFinite(taxRate) ? taxRate : null,
    reorderLevel,
  };

  const existing = await prisma.part.findFirst({
    where: { orgId, sku },
    select: { id: true, isActive: true },
  });

  if (existing?.isActive) {
    redirect(`/inventory?add=1&error=${encodeURIComponent("SKU already exists")}#add-part`);
  }

  if (!existing) {
    const partLimit = await checkPartLimit(orgId);
    if (!partLimit.allowed) {
      redirect(`/inventory?error=${encodeURIComponent(partLimit.reason)}`);
    }
  }

  try {
    if (existing) {
      await prisma.part.updateMany({
        where: { id: existing.id, orgId },
        data: { ...productFields, isActive: true },
      });
    } else {
      await prisma.$transaction(async (tx) => {
        const part = await tx.part.create({
          data: { orgId, sku, ...productFields, isActive: active },
          select: { id: true },
        });
        if (openingQty > 0) {
          await moveStock(tx, { orgId, partId: part.id, change: openingQty, reason: "Opening stock", userId: user.id });
        }
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isUnique = message.includes("Unique constraint") || message.includes("P2002") || message.toLowerCase().includes("unique");
    const qs = new URLSearchParams({ error: isUnique ? "SKU already exists" : "Failed to add item" }).toString();
    redirect(`/inventory?${qs}#add-part`);
  }

  revalidatePath("/inventory");
  redirect(existing ? "/inventory?created=1&status=active#add-part" : "/inventory?created=1#add-part");
}

export async function adjustStockAction(formData: FormData) {
  const { session, user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVENTORY");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.manageInventory(user)) redirect("/dashboard");

  const partId = String(formData.get("partId") ?? "").trim();
  const type = String(formData.get("type") ?? "").trim().toUpperCase() as StockTxnType;
  const qty = Math.floor(Number(String(formData.get("quantity") ?? "0").trim()));
  const reason = String(formData.get("reason") ?? "").trim();
  // Optional receipt price on a Receive → blends into the weighted-average cost.
  const receiptCostRaw = String(formData.get("unitCost") ?? "").trim();
  const receiptCost = receiptCostRaw ? Number(receiptCostRaw) : null;

  if (!partId) redirect("/inventory?error=Item+is+required");
  if (!(["IN", "OUT", "ADJUST"] as const).includes(type))
    redirect(`/inventory/${partId}?error=Invalid+stock+action`);

  // ADJUST supports a "correctTo" (set exact count) instead of a delta.
  const correctToRaw = String(formData.get("correctTo") ?? "").trim();
  const isCorrection = type === "ADJUST" && correctToRaw !== "";
  const correctTo = isCorrection ? Math.floor(Number(correctToRaw)) : null;

  if (isCorrection) {
    if (!Number.isFinite(correctTo!) || correctTo! < 0)
      redirect(`/inventory/${partId}?error=Enter+a+valid+target+quantity+%280+or+more%29`);
  } else {
    if (!Number.isFinite(qty) || qty === 0)
      redirect(`/inventory/${partId}?error=Enter+a+non-zero+quantity`);
  }

  let auditDelta: { before: number; delta: number; logQty: number; logReason: string | null } | null = null;
  // Set inside the transaction; the redirect happens after the catch so it is
  // not swallowed as an error.
  let alreadyAtTarget = false;
  try {
    auditDelta = await prisma.$transaction(async (tx) => {
      const part = await tx.part.findFirst({
        where: { id: partId, orgId },
        select: { id: true, qtyOnHand: true },
      });
      if (!part) throw new Error("Inventory item not found");

      let delta: number;
      let logReason: string | null;
      if (isCorrection) {
        delta = correctTo! - part.qtyOnHand;
        logReason = reason || `Qty correction: ${part.qtyOnHand} → ${correctTo}`;
        if (delta === 0) {
          alreadyAtTarget = true;
          return null;
        }
      } else {
        delta = type === "IN" ? Math.abs(qty) : type === "OUT" ? -Math.abs(qty) : qty;
        logReason = reason || null;
        if (part.qtyOnHand + delta < 0)
          throw new Error(`Cannot remove ${Math.abs(qty)} — only ${part.qtyOnHand} on hand`);
      }

      // A Receive that carries a positive price blends into the weighted-average cost.
      const moved = await moveStock(tx, {
        orgId,
        partId: part.id,
        change: delta,
        kind: type,
        reason: logReason,
        source: { type: "ADJUSTMENT", id: part.id },
        userId: session.user.id,
        receiptCost: type === "IN" ? receiptCost : null,
      });
      return { before: moved.before, delta, logQty: Math.abs(delta), logReason };
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to adjust stock";
    redirect(`/inventory/${partId}?error=${encodeURIComponent(message)}`);
  }
  if (alreadyAtTarget) redirect(`/inventory/${partId}?error=Quantity+is+already+${correctTo}`);

  // Central audit trail for manual stock changes (the PartStockTransaction row is
  // domain data; this is the cross-module accountability record).
  if (auditDelta) {
    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "Part",
      entityId: partId,
      action: "STOCK_ADJUSTED",
      summary: `Stock ${type} ${auditDelta.logQty}${auditDelta.logReason ? ` — ${auditDelta.logReason}` : ""} (${auditDelta.before} → ${auditDelta.before + auditDelta.delta})`,
      before: { qtyOnHand: auditDelta.before },
      after: { qtyOnHand: auditDelta.before + auditDelta.delta },
    });
  }

  // Fire stock alert (out-of-stock or low-stock) if threshold crossed.
  // Runs after the transaction — non-blocking, failures don't affect the user action.
  try {
    const updated = await prisma.part.findFirst({
      where: { id: partId, orgId },
      select: { name: true, qtyOnHand: true, reorderLevel: true },
    });
    if (updated) {
      await notifyStockAlert({
        orgId,
        partId,
        partName: updated.name,
        qtyOnHand: updated.qtyOnHand,
        reorderLevel: updated.reorderLevel,
        actorName: user.name ?? user.email ?? "Unknown",
      });
    }
  } catch {
    // Notification failure must never block the stock action
  }

  revalidatePath(`/inventory/${partId}`);
  revalidatePath("/inventory");
  redirect(flash(`/inventory/${partId}?saved=1`, "Saved"));
}

export async function togglePartActiveAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVENTORY");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.manageInventory(user)) redirect("/dashboard");

  const partId = String(formData.get("partId") ?? "").trim();
  const next = String(formData.get("next") ?? "").trim();
  if (!partId) redirect("/inventory?error=Item+is+required");

  const turnOn = next === "1";
  const part = await prisma.part.findFirst({ where: { id: partId, orgId }, select: { name: true, isActive: true } });
  if (!part) redirect("/inventory?error=Item+not+found");
  await prisma.part.updateMany({ where: { id: partId, orgId }, data: { isActive: turnOn } });
  if (part.isActive !== turnOn) {
    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "Part",
      entityId: partId,
      action: turnOn ? "PART_SWITCHED_ON" : "PART_SWITCHED_OFF",
      summary: `${part.name} switched ${turnOn ? "back on" : "off"}`,
    });
  }
  revalidatePath(`/inventory/${partId}`);
  revalidatePath("/inventory");
  // From the list's row menu the person stays on the list they were looking at.
  const back = String(formData.get("back") ?? "");
  const listBack = back.startsWith("/inventory") && !back.startsWith("//") ? back : null;
  redirect(flash(listBack ?? `/inventory/${partId}`, turnOn ? `${part.name} switched back on` : `${part.name} switched off`));
}

/** The ids sent by the tick boxes, capped so one request stays small. */
function readIds(formData: FormData): string[] {
  try {
    const parsed = JSON.parse(String(formData.get("ids") ?? "[]"));
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map(String).filter(Boolean))].slice(0, 200);
  } catch {
    return [];
  }
}

export type BulkPartResult = { ok: true; done: number; skipped: Array<{ name: string; reason: string }> } | { ok: false; error: string };

async function requireRetireRights() {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVENTORY");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.retireInventory(user)) return null;
  return { user, orgId };
}

/**
 * Switch the ticked items off, or back on (administrators). An item switched
 * off keeps its history and leaves the pickers; nothing else changes.
 */
export async function setPartsActiveAction(formData: FormData): Promise<BulkPartResult> {
  const who = await requireRetireRights();
  if (!who) return { ok: false, error: "Only an administrator can change many items at once." };
  const { user, orgId } = who;
  const turnOn = String(formData.get("next") ?? "") === "1";
  const ids = readIds(formData);
  if (ids.length === 0) return { ok: false, error: "Tick at least one item." };

  const parts = await prisma.part.findMany({ where: { id: { in: ids }, orgId, isActive: !turnOn }, select: { id: true, name: true } });
  if (parts.length) {
    await prisma.part.updateMany({ where: { id: { in: parts.map((p) => p.id) }, orgId }, data: { isActive: turnOn } });
    for (const p of parts) {
      await writeSystemAuditEvent({
        orgId,
        actorUserId: user.id,
        entityType: "Part",
        entityId: p.id,
        action: turnOn ? "PART_SWITCHED_ON" : "PART_SWITCHED_OFF",
        summary: `${p.name} switched ${turnOn ? "back on" : "off"} (with ${parts.length} ticked)`,
      });
    }
  }
  revalidatePath("/inventory");
  return { ok: true, done: parts.length, skipped: [] };
}

/**
 * Delete ticked items for good (administrators). Only an item never used on
 * any record and holding no stock goes; every other one is left as it is and
 * reported with the reason, so no sale, job or count loses a line.
 */
export async function deletePartsAction(formData: FormData): Promise<BulkPartResult> {
  const who = await requireRetireRights();
  if (!who) return { ok: false, error: "Only an administrator can delete items." };
  const { user, orgId } = who;
  const ids = readIds(formData);
  if (ids.length === 0) return { ok: false, error: "Tick at least one item." };

  const parts = await prisma.part.findMany({ where: { id: { in: ids }, orgId }, select: { id: true, name: true, sku: true, qtyOnHand: true, qtyReserved: true } });
  let done = 0;
  const skipped: Array<{ name: string; reason: string }> = [];
  for (const part of parts) {
    const outcome = await prisma.$transaction(async (tx) => {
      // Checked again inside the transaction, so a sale made meanwhile wins.
      const fresh = await tx.part.findFirst({ where: { id: part.id, orgId }, select: { id: true, qtyOnHand: true, qtyReserved: true } });
      if (!fresh) return "it was already gone";
      const why = await whyNotDeletable(tx, fresh);
      if (why) return why;
      await tx.part.deleteMany({ where: { id: part.id, orgId } });
      return null;
    });
    if (outcome) {
      skipped.push({ name: part.name, reason: outcome });
      continue;
    }
    done += 1;
    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "Part",
      entityId: part.id,
      action: "PART_DELETED",
      summary: `${part.name} (${part.sku}) deleted; it had never been used`,
      before: { name: part.name, sku: part.sku },
    });
  }
  revalidatePath("/inventory");
  return { ok: true, done, skipped };
}

export async function updatePartAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVENTORY");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.manageInventory(user)) redirect("/dashboard");

  const partId = String(formData.get("partId") ?? "").trim();
  const sku = String(formData.get("sku") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const manufacturer = String(formData.get("manufacturer") ?? "").trim();
  const unitCostRaw = String(formData.get("unitCost") ?? "").trim();
  const reorderRaw = String(formData.get("reorderLevel") ?? "").trim();
  const sellingRaw = String(formData.get("sellingPrice") ?? "").trim();
  const taxRateRaw = String(formData.get("taxRate") ?? "").trim();
  const category = String(formData.get("category") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const shortDescription = String(formData.get("shortDescription") ?? "").trim();
  const taxable = String(formData.get("taxable") ?? "true") !== "false";
  if (!partId || !name) redirect(`/inventory/${partId}?error=Item+name+is+required`);

  const unitCost = unitCostRaw ? Number(unitCostRaw) : null;
  const sellingPrice = sellingRaw ? Number(sellingRaw) : null;
  const taxRate = taxRateRaw ? Number(taxRateRaw) : null;
  const reorderLevel = reorderRaw ? Math.max(0, Math.floor(Number(reorderRaw))) : 0;
  // SKU is optional on edit — only validate/change it when a value is supplied;
  // blank keeps the item's existing (auto-generated) SKU untouched.
  if (sku) {
    const conflictingSku = await prisma.part.findFirst({
      where: { orgId, sku, id: { not: partId } },
      select: { id: true },
    });
    if (conflictingSku) redirect(`/inventory/${partId}?error=${encodeURIComponent("Another inventory item already uses that SKU")}`);
  }

  try {
    const updated = await prisma.part.updateMany({
      where: { id: partId, orgId },
      data: {
        ...(sku ? { sku } : {}),
        name,
        manufacturer: manufacturer || null,
        unitCost: unitCost !== null && Number.isFinite(unitCost) ? unitCost : null,
        sellingPrice: sellingPrice !== null && Number.isFinite(sellingPrice) ? sellingPrice : null,
        category: category || null,
        description: description || null,
        shortDescription: shortDescription || null,
        taxable,
        taxRate: taxRate !== null && Number.isFinite(taxRate) ? taxRate : null,
        reorderLevel,
      },
    });
    if (updated.count !== 1) throw new Error("Inventory item not found");
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update item";
    redirect(`/inventory/${partId}?error=${encodeURIComponent(message)}`);
  }

  revalidatePath(`/inventory/${partId}`);
  revalidatePath("/inventory");
  redirect(flash(`/inventory/${partId}`, "Part updated"));
}
