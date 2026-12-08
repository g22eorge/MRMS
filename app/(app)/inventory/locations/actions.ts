"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchChoiceFor, branchForNewRecord, branchWhere } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { assertOrgCanMutate } from "@/lib/org-write";

import { flash } from "@/lib/flash";
import { ensureDefaultStockLocation, setDefaultStockLocation } from "@/lib/inventory/locations";
async function requireInventoryManager() {
  const ctx = await requireOrgSession();
  await assertModule(ctx.orgId, "INVENTORY");
  if (!can.manageInventory(ctx.user)) redirect("/inventory");
  assertOrgCanMutate({ access: ctx.org.access, userRole: ctx.user.role, userAccessMode: ctx.user.accessMode, kind: "GENERAL" });
  return ctx;
}

async function branchBelongsToOrg(orgId: string, branchId: string | null): Promise<boolean> {
  if (!branchId) return true;
  return Boolean(await prisma.branch.findFirst({ where: { id: branchId, orgId }, select: { id: true } }));
}

// Sales and adjustments that name no location happen at the default one, so
// it cannot be switched off while it is the default.
const DEFAULT_STAYS_ACTIVE = "This is the default location. Make another location the default before deactivating it.";

async function isDefaultLocation(orgId: string, id: string): Promise<boolean> {
  return Boolean(await prisma.stockLocation.findFirst({ where: { id, orgId, isDefault: true }, select: { id: true } }));
}

type Viewer = { role: string; branchId?: string | null };

/** A location of another branch is treated as not there (ADR-012). */
async function canSeeLocation(orgId: string, user: Viewer, id: string): Promise<boolean> {
  return Boolean(await prisma.stockLocation.findFirst({ where: { id, orgId, ...branchWhere(user) }, select: { id: true } }));
}

function cleanCode(value: FormDataEntryValue | null) {
  const code = String(value ?? "").trim().toUpperCase();
  return code || null;
}

export async function createStockLocationAction(formData: FormData): Promise<void> {
  const { orgId, user } = await requireInventoryManager();
  const name = String(formData.get("name") ?? "").trim();
  const code = cleanCode(formData.get("code"));
  const branchId = branchChoiceFor(user, String(formData.get("branchId") ?? ""));

  if (!name) redirect("/inventory/locations?error=Location+name+is+required");
  if (!(await branchBelongsToOrg(orgId, branchId))) redirect("/inventory/locations?error=Branch+not+found");

  try {
    // An organisation's first location becomes its default.
    await prisma.$transaction(async (tx) => {
      // The form's branch when one was picked, else the maker's (ADR-012).
      await tx.stockLocation.create({
        data: { orgId, name, code, branchId: await branchForNewRecord(tx, orgId, user, branchId), isActive: true },
      });
      await ensureDefaultStockLocation(tx, orgId);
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
  const { orgId, user } = await requireInventoryManager();
  const clean = String(name ?? "").trim();
  if (clean.length < 2) return { error: "Enter a location name (at least 2 characters)" };
  try {
    const location = await prisma.$transaction(async (tx) => {
      const created = await tx.stockLocation.create({
        data: { orgId, name: clean, branchId: await branchForNewRecord(tx, orgId, user), isActive: true },
        select: { id: true, name: true, code: true },
      });
      await ensureDefaultStockLocation(tx, orgId);
      return created;
    });
    revalidatePath("/inventory/locations");
    return { id: location.id, name: location.name };
  } catch {
    return { error: "Failed to add location" };
  }
}

export async function updateStockLocationAction(formData: FormData): Promise<void> {
  const { orgId, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const code = cleanCode(formData.get("code"));
  const branchId = branchChoiceFor(user, String(formData.get("branchId") ?? ""));
  const isActive = formData.get("isActive") === "1";

  if (!id) redirect("/inventory/locations?error=Location+is+required");
  if (!name) redirect("/inventory/locations?error=Location+name+is+required");
  if (!(await branchBelongsToOrg(orgId, branchId))) redirect("/inventory/locations?error=Branch+not+found");

  if (!(await canSeeLocation(orgId, user, id))) redirect("/inventory/locations?error=Location+not+found");
  if (!isActive && (await isDefaultLocation(orgId, id))) redirect(`/inventory/locations?error=${encodeURIComponent(DEFAULT_STAYS_ACTIVE)}`);

  try {
    await prisma.stockLocation.updateMany({
      where: { id, orgId, ...branchWhere(user) },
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
  const { orgId, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  const isActive = formData.get("isActive") === "1";
  if (!id) return;
  if (!(await canSeeLocation(orgId, user, id))) return;

  if (!isActive && (await isDefaultLocation(orgId, id))) redirect(`/inventory/locations?error=${encodeURIComponent(DEFAULT_STAYS_ACTIVE)}`);
  await prisma.stockLocation.updateMany({ where: { id, orgId, ...branchWhere(user) }, data: { isActive } });
  revalidatePath("/inventory/locations");
}

/** Make a location the default: where sales and adjustments that name no location happen. */
export async function setDefaultStockLocationAction(formData: FormData) {
  const { orgId, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;
  if (!(await canSeeLocation(orgId, user, id))) redirect("/inventory/locations?error=Location+not+found");
  const done = await prisma.$transaction((tx) => setDefaultStockLocation(tx, orgId, id));
  revalidatePath("/inventory/locations");
  redirect(done ? flash("/inventory/locations", "Default location changed") : "/inventory/locations?error=Only+an+active+location+can+be+the+default");
}
