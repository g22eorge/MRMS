"use server";

import { shortId } from "@/lib/routing/short-ref";
import { checkPlanLimit } from "@/lib/plan-limits";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { can } from "@/lib/permissions";
import { assertOrgCanMutate } from "@/lib/org-write";

import { isUnknownSupplier, realSuppliers } from "@/lib/inventory/purchase-details";
import { flash } from "@/lib/flash";
import { planSupplierTidy, tidySupplierNames } from "@/lib/names/tidy";
import { recordAudit } from "@/lib/audit/record";
import { readTermsDays, readTin } from "@/lib/procurement/supplier-terms";
import { parseCondition, parseSource } from "@/lib/inventory/supplier-price-facts";
/**
 * Suppliers are inventory work, and every sibling action in this folder —
 * locations, purchase orders, purchase requests, stock counts, supplier bills,
 * transfers — gates on manageInventory. This one alone asked for manageUsers,
 * which is user administration and a different thing entirely.
 *
 * The page admits anyone with manageInventory, so a MANAGER, OPS or
 * TECH_MANAGER could open Suppliers, fill in the visible Add Supplier form,
 * click Add, and be bounced to /inventory with nothing created and nothing
 * said. Aligning with the siblings is a correction of an outlier rather than a
 * widening: the six other writes in the same folder already work this way.
 */
async function requireInventoryManager() {
  const ctx = await requireOrgSession();
  await assertModule(ctx.orgId, "PURCHASE_ORDERS");
  if (!can.manageInventory(ctx.user)) redirect("/inventory");
  assertOrgCanMutate({ access: ctx.org.access, userRole: ctx.user.role, userAccessMode: ctx.user.accessMode, kind: "GENERAL" });
  return ctx;
}

export async function createSupplierAction(formData: FormData): Promise<{ id?: string; error?: string }> {
  const { orgId } = await requireInventoryManager();
  const name = (formData.get("name") as string).trim();
  if (!name) return { error: "Supplier name is required" };
  const limit = await checkPlanLimit(orgId, "suppliers");
  if (!limit.allowed) return { error: limit.reason };
  const terms = readTermsDays(formData.get("paymentTermsDays"));
  if (terms.error) return { error: terms.error };
  const tin = readTin(formData.get("tin"));
  if (tin.error) return { error: tin.error };
  try {
    const names = tidySupplierNames({ name, contactName: (formData.get("contactName") as string).trim() || null });
    const supplier = await prisma.supplier.create({
      data: {
        orgId,
        ...names,
        email: (formData.get("email") as string).trim() || null,
        phone: (formData.get("phone") as string).trim() || null,
        address: (formData.get("address") as string).trim() || null,
        notes: (formData.get("notes") as string).trim() || null,
        tin: tin.tin,
        paymentTermsDays: terms.days,
      },
    });
    return { id: supplier.id };
  } catch {
    return { error: "Failed to create supplier" };
  }
}

export async function updateSupplierAction(formData: FormData): Promise<{ error?: string }> {
  const { orgId } = await requireInventoryManager();
  const id = formData.get("id") as string;
  const supplier = await prisma.supplier.findUnique({ where: { id }, select: { orgId: true, name: true, isActive: true } });
  if (!supplier || supplier.orgId !== orgId) return { error: "Not found" };
  if (isUnknownSupplier(supplier)) return { error: "This stands in for suppliers not known yet. Add the real supplier on the purchase order." };
  const terms = readTermsDays(formData.get("paymentTermsDays"));
  if (terms.error) return { error: terms.error };
  const tin = readTin(formData.get("tin"));
  if (tin.error) return { error: tin.error };
  await prisma.supplier.update({
    where: { id },
    data: {
      ...tidySupplierNames({
        name: (formData.get("name") as string).trim(),
        contactName: (formData.get("contactName") as string).trim() || null,
      }),
      email: (formData.get("email") as string).trim() || null,
      phone: (formData.get("phone") as string).trim() || null,
      address: (formData.get("address") as string).trim() || null,
      notes: (formData.get("notes") as string).trim() || null,
      tin: tin.tin,
      paymentTermsDays: terms.days,
      isActive: formData.get("isActive") === "1",
    },
  });
  return {};
}

export async function createSupplierPriceAction(formData: FormData): Promise<void> {
  const { orgId } = await requireInventoryManager();
  const supplierId = String(formData.get("supplierId") ?? "").trim();
  const partId = String(formData.get("partId") ?? "").trim() || null;
  const sku = String(formData.get("sku") ?? "").trim() || null;
  const description = String(formData.get("description") ?? "").trim();
  const unitCost = Number(String(formData.get("unitCost") ?? "0").trim());
  const currency = String(formData.get("currency") ?? "UGX").trim().toUpperCase() || "UGX";
  const minQuantityRaw = String(formData.get("minQuantity") ?? "").trim();
  const leadTimeRaw = String(formData.get("leadTimeDays") ?? "").trim();

  if (!supplierId || !description || !Number.isFinite(unitCost) || unitCost < 0) redirect(`/inventory/suppliers/${shortId(supplierId)}?error=Invalid+price+input`);
  const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, orgId }, select: { id: true } });
  if (!supplier) redirect("/inventory/suppliers");
  if (partId && !(await prisma.part.findFirst({ where: { id: partId, orgId }, select: { id: true } }))) {
    redirect(`/inventory/suppliers/${shortId(supplierId)}?error=Inventory+item+not+found`);
  }

  await prisma.supplierPrice.create({
    data: {
      orgId,
      supplierId,
      partId,
      sku,
      description,
      unitCost,
      currency,
      minQuantity: minQuantityRaw ? Math.max(1, Math.floor(Number(minQuantityRaw))) : null,
      leadTimeDays: leadTimeRaw ? Math.max(0, Math.floor(Number(leadTimeRaw))) : null,
      condition: parseCondition(formData.get("condition")),
      specs: String(formData.get("specs") ?? "").trim().slice(0, 500) || null,
      source: parseSource(formData.get("source")),
    },
  });

  revalidatePath(`/inventory/suppliers/${supplierId}`);
  redirect(flash(`/inventory/suppliers/${shortId(supplierId)}?priceCreated=1`, "Supplier price created"));
}

export async function updateSupplierPriceAction(formData: FormData): Promise<void> {
  const { orgId } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  const supplierId = String(formData.get("supplierId") ?? "").trim();
  const partId = String(formData.get("partId") ?? "").trim() || null;
  const sku = String(formData.get("sku") ?? "").trim() || null;
  const description = String(formData.get("description") ?? "").trim();
  const unitCost = Number(String(formData.get("unitCost") ?? "0").trim());
  const currency = String(formData.get("currency") ?? "UGX").trim().toUpperCase() || "UGX";
  const minQuantityRaw = String(formData.get("minQuantity") ?? "").trim();
  const leadTimeRaw = String(formData.get("leadTimeDays") ?? "").trim();
  const validToRaw = String(formData.get("validTo") ?? "").trim();

  if (!id || !supplierId || !description || !Number.isFinite(unitCost) || unitCost < 0) redirect(`/inventory/suppliers/${shortId(supplierId)}?error=Invalid+price+input`);
  if (partId && !(await prisma.part.findFirst({ where: { id: partId, orgId }, select: { id: true } }))) {
    redirect(`/inventory/suppliers/${shortId(supplierId)}?error=Inventory+item+not+found`);
  }

  await prisma.supplierPrice.updateMany({
    where: { id, orgId, supplierId },
    data: {
      partId,
      sku,
      description,
      unitCost,
      currency,
      minQuantity: minQuantityRaw ? Math.max(1, Math.floor(Number(minQuantityRaw))) : null,
      leadTimeDays: leadTimeRaw ? Math.max(0, Math.floor(Number(leadTimeRaw))) : null,
      validTo: validToRaw ? new Date(validToRaw) : null,
      condition: parseCondition(formData.get("condition")),
      specs: String(formData.get("specs") ?? "").trim().slice(0, 500) || null,
    },
  });

  revalidatePath(`/inventory/suppliers/${supplierId}`);
  redirect(flash(`/inventory/suppliers/${shortId(supplierId)}?priceSaved=1`, "Supplier price updated"));
}

export async function deleteSupplierPriceAction(formData: FormData): Promise<void> {
  const { orgId } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  const supplierId = String(formData.get("supplierId") ?? "").trim();
  if (!id || !supplierId) return;

  await prisma.supplierPrice.deleteMany({ where: { id, orgId, supplierId } });
  revalidatePath(`/inventory/suppliers/${supplierId}`);
}

/**
 * "Tidy supplier names": the ticked suppliers, re-planned here so nothing
 * changes that the preview did not show, in one transaction with an audit entry.
 */
export async function tidySupplierNamesAction(formData: FormData) {
  const { orgId, user } = await requireInventoryManager();
  const ids = formData.getAll("id").map(String).filter(Boolean);
  if (ids.length === 0) redirect(flash("/inventory/suppliers", "No names were ticked"));
  const changes = planSupplierTidy(
    await prisma.supplier.findMany({ where: { orgId, id: { in: ids }, ...realSuppliers }, select: { id: true, name: true, contactName: true } }),
  );
  if (changes.length > 0) {
    await prisma.$transaction(async (tx) => {
      for (const change of changes) {
        await tx.supplier.updateMany({
          where: { id: change.id, orgId },
          data: { name: change.after[0], contactName: change.after[1] },
        });
      }
      await recordAudit(
        {
          orgId,
          actorUserId: user.id,
          entityType: "Supplier",
          entityId: "tidy-names",
          action: "SUPPLIER_NAMES_TIDIED",
          summary: `Tidied the names of ${changes.length} supplier${changes.length === 1 ? "" : "s"}`,
          before: changes.map((c) => ({ id: c.id, name: c.before[0], contactName: c.before[1] })),
          after: changes.map((c) => ({ id: c.id, name: c.after[0], contactName: c.after[1] })),
        },
        tx,
      );
    });
  }
  revalidatePath("/inventory/suppliers");
  redirect(flash("/inventory/suppliers", `Tidied ${changes.length} supplier name${changes.length === 1 ? "" : "s"}`));
}
