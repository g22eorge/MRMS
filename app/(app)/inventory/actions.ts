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
import { addVariants, VariantRefused } from "@/lib/inventory/item-group";
import { parseOptionValues } from "@/lib/inventory/variant-text";
import { readSellingFields, sellingFieldsRefusal } from "@/lib/inventory/item-fields";
import { branchWhere } from "@/lib/branches/scope";
import { forgetSerial, parseSerials, recordSerials, SerialRefused } from "@/lib/inventory/serials";
import { moveStock, StockRefused } from "@/lib/inventory/stock";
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
  const selling = readSellingFields(formData);
  if (!selling.ok) redirect(`/inventory?error=${encodeURIComponent(selling.error)}`);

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
    ...selling.fields,
  };

  const existing = await prisma.part.findFirst({
    where: { orgId, sku },
    select: { id: true, isActive: true },
  });

  if (existing?.isActive) {
    redirect(`/inventory?add=1&error=${encodeURIComponent("SKU already exists")}#add-part`);
  }

  const refusal = await sellingFieldsRefusal(prisma, orgId, selling.fields, existing?.id);
  if (refusal) redirect(`/inventory?error=${encodeURIComponent(refusal)}`);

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
        data: {
          ...productFields,
          // Someone limited brings the item back at the price and cost it had.
          ...(can.changePrices(user) ? {} : { sellingPrice: undefined, wholesalePrice: undefined, wholesaleMinQty: undefined }),
          ...(can.viewCosts(user) ? {} : { unitCost: undefined }),
          isActive: true,
        },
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
        serials: parseSerials(String(formData.get("serials") ?? "")),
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

/** Add the sizes or colours an item comes in (ADR-015). */
export async function addVariantsAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVENTORY");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.manageInventory(user)) redirect("/dashboard");
  const partId = String(formData.get("partId") ?? "");
  const back = `/inventory/${partId}`;
  const fail = (message: string): never => redirect(`${back}?error=${encodeURIComponent(message)}`);

  const values = (raw: unknown) => (Array.isArray(raw) ? raw.map((value) => parseOptionValues(String(value))[0] ?? "") : []);
  let self: string[] | null = null;
  let add: string[][] = [];
  try {
    const chosen: unknown = JSON.parse(String(formData.get("self") ?? "null"));
    self = Array.isArray(chosen) ? values(chosen) : null;
    const wanted: unknown = JSON.parse(String(formData.get("add") ?? "[]"));
    add = Array.isArray(wanted) ? wanted.map(values) : [];
  } catch {
    fail("Type the choices again.");
  }

  const limit = await checkPartLimit(orgId, add.length);
  if (!limit.allowed) fail(limit.reason);
  const result = await prisma
    .$transaction((tx) => addVariants(tx, { orgId, partId, optionNames: formData.getAll("optionName").map(String), self, add }), { timeout: 30_000 })
    .catch((error: unknown) => {
      if (error instanceof VariantRefused) return error.message;
      throw error;
    });
  if (typeof result === "string") return fail(result);
  await writeSystemAuditEvent({
    orgId, actorUserId: user.id, entityType: "Part", entityId: partId, action: "PART_VARIANTS_ADDED",
    summary: `${result.created.length} ${result.created.length === 1 ? "size or colour" : "sizes or colours"} added`,
  });
  revalidatePath("/inventory");
  revalidatePath(back);
  redirect(flash(back, result.created.length === 1 ? "1 item added" : `${result.created.length} items added`));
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
      await tx.itemGroup.deleteMany({ where: { orgId, parts: { none: {} } } });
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

  const selling = readSellingFields(formData);
  if (!selling.ok) redirect(`/inventory/${partId}?edit=1&error=${encodeURIComponent(selling.error)}`);
  const refusal = await sellingFieldsRefusal(prisma, orgId, selling.fields, partId);
  if (refusal) redirect(`/inventory/${partId}?edit=1&error=${encodeURIComponent(refusal)}`);

  try {
    const updated = await prisma.part.updateMany({
      where: { id: partId, orgId },
      data: {
        ...(sku ? { sku } : {}),
        name,
        manufacturer: manufacturer || null,
        // Someone who may not see the cost has no box for it, and must not clear it.
        ...(can.viewCosts(user) ? { unitCost: unitCost !== null && Number.isFinite(unitCost) ? unitCost : null } : {}),
        category: category || null,
        description: description || null,
        shortDescription: shortDescription || null,
        taxable,
        taxRate: taxRate !== null && Number.isFinite(taxRate) ? taxRate : null,
        reorderLevel,
        ...selling.fields,
        // Someone who may not change prices leaves them as they are.
        ...(can.changePrices(user)
          ? { sellingPrice: sellingPrice !== null && Number.isFinite(sellingPrice) ? sellingPrice : null }
          : { wholesalePrice: undefined, wholesaleMinQty: undefined }),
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

/** May this person change what is on this location's shelf? Another branch's is out of reach (ADR-012). */
async function locationInReach(user: { role: string; branchId?: string | null }, orgId: string, locationId: string): Promise<boolean> {
  return Boolean(await prisma.stockLocation.findFirst({ where: { id: locationId, orgId, ...branchWhere(user) }, select: { id: true } }));
}

/** The serial number's location, when it is in stock and in this person's reach. */
async function serialInReach(user: { role: string; branchId?: string | null }, orgId: string, partId: string, serialId: string) {
  const unit = await prisma.itemSerial.findFirst({ where: { id: serialId, orgId, partId, status: "IN_STOCK" }, select: { serial: true, locationId: true } });
  return unit?.locationId && (await locationInReach(user, orgId, unit.locationId)) ? unit : null;
}

/** Type in the serial numbers of units already on the shelf. No stock moves. */
export async function recordSerialsAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVENTORY");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.manageInventory(user)) redirect("/dashboard");

  const partId = String(formData.get("partId") ?? "").trim();
  const locationId = String(formData.get("locationId") ?? "").trim();
  const serials = parseSerials(String(formData.get("serials") ?? ""));
  if (!partId) redirect("/inventory?error=Item+is+required");
  if (!serials.length) redirect(`/inventory/${partId}?error=${encodeURIComponent("Enter at least one serial number.")}`);

  if (!(await locationInReach(user, orgId, locationId))) redirect(`/inventory/${partId}?error=${encodeURIComponent("That store belongs to another branch.")}`);
  const added = await prisma
    .$transaction((tx) => recordSerials(tx, { orgId, partId, locationId, serials, userId: user.id }))
    .catch((error) => {
      if (error instanceof SerialRefused) redirect(`/inventory/${partId}?error=${encodeURIComponent(error.message)}`);
      throw error;
    });
  await writeSystemAuditEvent({
    orgId, actorUserId: user.id, entityType: "Part", entityId: partId, action: "SERIALS_RECORDED",
    summary: `${added} serial ${added === 1 ? "number" : "numbers"} recorded: ${serials.slice(0, 20).join(", ")}`,
  });
  revalidatePath(`/inventory/${partId}`);
  redirect(flash(`/inventory/${partId}`, `${added} serial ${added === 1 ? "number" : "numbers"} saved`));
}

/** Take back a serial number typed by mistake. The unit stays in stock. */
export async function forgetSerialAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVENTORY");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.manageInventory(user)) redirect("/dashboard");

  const partId = String(formData.get("partId") ?? "").trim();
  const serialId = String(formData.get("serialId") ?? "").trim();
  if (!partId || !serialId) redirect("/inventory?error=Item+is+required");
  const serial = (await serialInReach(user, orgId, partId, serialId)) ? await prisma.$transaction((tx) => forgetSerial(tx, { orgId, partId, serialId })) : null;
  if (!serial) redirect(`/inventory/${partId}?error=${encodeURIComponent("That serial number is no longer in stock.")}`);
  await writeSystemAuditEvent({
    orgId, actorUserId: user.id, entityType: "Part", entityId: partId, action: "SERIAL_REMOVED",
    summary: `Serial number ${serial} removed as a mistake; stock unchanged`,
  });
  revalidatePath(`/inventory/${partId}`);
  redirect(flash(`/inventory/${partId}`, `${serial} removed`));
}

/** One unit is broken, lost or stolen: it leaves stock from where it was. */
export async function writeOffSerialAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVENTORY");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.manageInventory(user)) redirect("/dashboard");

  const partId = String(formData.get("partId") ?? "").trim();
  const serialId = String(formData.get("serialId") ?? "").trim();
  if (!partId || !serialId) redirect("/inventory?error=Item+is+required");
  const unit = await serialInReach(user, orgId, partId, serialId);
  if (!unit) redirect(`/inventory/${partId}?error=${encodeURIComponent("That serial number is no longer in stock.")}`);
  await prisma
    .$transaction((tx) =>
      moveStock(tx, {
        orgId, partId, change: -1, locationId: unit.locationId, userId: user.id,
        serials: [unit.serial], source: { type: "ADJUSTMENT", id: partId }, reason: `Written off, serial number ${unit.serial}`,
      }),
    )
    .catch((error) => {
      if (error instanceof StockRefused) redirect(`/inventory/${partId}?error=${encodeURIComponent(error.message)}`);
      throw error;
    });
  await writeSystemAuditEvent({
    orgId, actorUserId: user.id, entityType: "Part", entityId: partId, action: "SERIAL_WRITTEN_OFF",
    summary: `Serial number ${unit.serial} written off; one taken out of stock`,
  });
  revalidatePath(`/inventory/${partId}`);
  revalidatePath("/inventory");
  redirect(flash(`/inventory/${partId}`, `${unit.serial} written off`));
}
