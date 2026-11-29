"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { assertOrgCanMutate } from "@/lib/org-write";

import { flash } from "@/lib/flash";
async function requireInventoryManager() {
  const ctx = await requireOrgSession();
  if (!can.manageInventory(ctx.user)) redirect("/inventory");
  assertOrgCanMutate({ access: ctx.org.access, userRole: ctx.user.role, userAccessMode: ctx.user.accessMode, kind: "GENERAL" });
  return ctx;
}

async function branchBelongsToOrg(orgId: string, branchId: string | null): Promise<boolean> {
  if (!branchId) return true;
  return Boolean(await prisma.branch.findFirst({ where: { id: branchId, orgId }, select: { id: true } }));
}

function cleanCode(value: FormDataEntryValue | null) {
  const code = String(value ?? "").trim().toUpperCase();
  return code || null;
}

export async function createStockLocationAction(formData: FormData): Promise<void> {
  const { orgId } = await requireInventoryManager();
  const name = String(formData.get("name") ?? "").trim();
  const code = cleanCode(formData.get("code"));
  const branchId = String(formData.get("branchId") ?? "").trim() || null;

  if (!name) redirect("/inventory/locations?error=Location+name+is+required");
  if (!(await branchBelongsToOrg(orgId, branchId))) redirect("/inventory/locations?error=Branch+not+found");

  try {
    await prisma.stockLocation.create({
      data: { orgId, name, code, branchId, isActive: true },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("Unique constraint") || message.includes("P2002")) {
      redirect("/inventory/locations?error=Location+code+already+exists");
    }
    redirect("/inventory/locations?error=Failed+to+create+location");
  }

  revalidatePath("/inventory/locations");
  redirect(flash("/inventory/locations?created=1", "Stock location created"));
}

// Inline quick-add so stock-count / transfer flows never dead-end when the org
// has no location yet — mirrors the inline supplier-add on the PO form.
export async function quickCreateStockLocationAction(
  name: string,
): Promise<{ id?: string; name?: string; error?: string }> {
  const { orgId } = await requireInventoryManager();
  const clean = String(name ?? "").trim();
  if (clean.length < 2) return { error: "Enter a location name (at least 2 characters)" };
  try {
    const location = await prisma.stockLocation.create({
      data: { orgId, name: clean, isActive: true },
      select: { id: true, name: true, code: true },
    });
    revalidatePath("/inventory/locations");
    return { id: location.id, name: location.name };
  } catch {
    return { error: "Failed to add location" };
  }
}

export async function updateStockLocationAction(formData: FormData): Promise<void> {
  const { orgId } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const code = cleanCode(formData.get("code"));
  const branchId = String(formData.get("branchId") ?? "").trim() || null;
  const isActive = formData.get("isActive") === "1";

  if (!id) redirect("/inventory/locations?error=Location+is+required");
  if (!name) redirect("/inventory/locations?error=Location+name+is+required");
  if (!(await branchBelongsToOrg(orgId, branchId))) redirect("/inventory/locations?error=Branch+not+found");

  try {
    await prisma.stockLocation.updateMany({
      where: { id, orgId },
      data: { name, code, branchId, isActive },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("Unique constraint") || message.includes("P2002")) {
      redirect("/inventory/locations?error=Location+code+already+exists");
    }
    redirect("/inventory/locations?error=Failed+to+update+location");
  }

  revalidatePath("/inventory/locations");
  redirect(flash("/inventory/locations?saved=1", "Stock location updated"));
}

export async function toggleStockLocationAction(formData: FormData) {
  const { orgId } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  const isActive = formData.get("isActive") === "1";
  if (!id) return;

  await prisma.stockLocation.updateMany({ where: { id, orgId }, data: { isActive } });
  revalidatePath("/inventory/locations");
}
