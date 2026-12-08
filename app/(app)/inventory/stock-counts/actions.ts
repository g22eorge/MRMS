"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchForNewRecord, branchWhere } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { assertOrgCanMutate } from "@/lib/org-write";
import { notifyStockCountApproved } from "@/lib/notifications";
import { flashError } from "@/lib/flash";
import { approveStockCount, StockCountRefused, systemQuantitiesAt } from "@/lib/inventory/stock-count";

async function requireInventoryManager() {
  const ctx = await requireOrgSession();
  await assertModule(ctx.orgId, "INVENTORY");
  if (!can.manageInventory(ctx.user)) redirect("/inventory");
  assertOrgCanMutate({ access: ctx.org.access, userRole: ctx.user.role, userAccessMode: ctx.user.accessMode, kind: "GENERAL" });
  return ctx;
}

async function generateCountNumber(orgId: string) {
  return nextUniversalNumber(orgId, "STC", {
    taken: async (candidate) =>
      Boolean(await prisma.stockCount.findFirst({ where: { countNumber: candidate }, select: { id: true } })),
  });
}

type CountLine = { partId: string; systemQty: number; countedQty: number; note?: string };

function parseLines(raw: FormDataEntryValue | null): CountLine[] | null {
  try {
    const parsed = JSON.parse(String(raw ?? "[]")) as CountLine[];
    if (!Array.isArray(parsed)) return null;
    return parsed.map((line) => ({
      partId: String(line.partId ?? "").trim(),
      systemQty: Math.floor(Number(line.systemQty)),
      countedQty: Math.max(0, Math.floor(Number(line.countedQty))),
      note: String(line.note ?? "").trim() || undefined,
    }));
  } catch {
    return null;
  }
}

export async function createStockCountAction(formData: FormData): Promise<{ id?: string; error?: string }> {
  const { orgId, session, user } = await requireInventoryManager();
  const locationId = String(formData.get("locationId") ?? "").trim();
  const countedAtRaw = String(formData.get("countedAt") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim() || null;
  const lines = parseLines(formData.get("items"));

  if (!locationId) return { error: "Location is required" };
  if (!lines?.length) return { error: "Add at least one counted item" };
  if (lines.some((line) => !line.partId || line.systemQty < 0 || line.countedQty < 0)) return { error: "Invalid count line" };

  // A location of another branch is treated as not there (ADR-012).
  const location = await prisma.stockLocation.findFirst({ where: { id: locationId, orgId, ...branchWhere(user), isActive: true }, select: { id: true, branchId: true } });
  if (!location) return { error: "Location not found" };

  const partIds = Array.from(new Set(lines.map((line) => line.partId)));
  const parts = await prisma.part.findMany({ where: { id: { in: partIds }, orgId, isActive: true }, select: { id: true } });
  if (parts.length !== partIds.length) return { error: "One or more inventory items are invalid" };

  // Snapshot the system quantity server-side (never trust the client's):
  // the location's stock plus, at the default location, unlocated stock.
  const systemQtyByPart = await systemQuantitiesAt(prisma, orgId, locationId, partIds);

  const stockCount = await prisma.stockCount.create({
    data: {
      orgId,
      branchId: await branchForNewRecord(prisma, orgId, user, location.branchId),
      countNumber: await generateCountNumber(orgId),
      status: "SUBMITTED",
      locationId,
      countedAt: countedAtRaw ? new Date(countedAtRaw) : new Date(),
      submittedAt: new Date(),
      note,
      createdById: session.user.id,
      items: {
        create: lines.map((line) => {
          const systemQty = systemQtyByPart.get(line.partId) ?? 0;
          return {
            partId: line.partId,
            systemQty,
            countedQty: line.countedQty,
            varianceQty: line.countedQty - systemQty,
            note: line.note ?? null,
          };
        }),
      },
    },
    select: { id: true },
  });

  revalidatePath("/inventory/stock-counts");
  return { id: stockCount.id };
}

export async function cancelStockCountAction(formData: FormData): Promise<void> {
  const { orgId, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;
  await prisma.stockCount.updateMany({ where: { id, orgId, ...branchWhere(user), status: { in: ["DRAFT", "SUBMITTED"] } }, data: { status: "CANCELLED" } });
  revalidatePath("/inventory/stock-counts");
  revalidatePath(`/inventory/stock-counts/${id}`);
}

export async function approveStockCountAction(formData: FormData): Promise<void> {
  const { orgId, session, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;

  let approved: { countNumber: string; variances: number } | null;
  try {
    approved = await approveStockCount({ orgId, countId: id, userId: session.user.id, branch: branchWhere(user) });
  } catch (err) {
    if (err instanceof StockCountRefused) redirect(flashError(`/inventory/stock-counts/${id}`, err.message));
    throw err;
  }

  if (approved) {
    await writeSystemAuditEvent({
      orgId,
      actorUserId: session.user.id,
      entityType: "StockCount",
      entityId: id,
      action: "STOCK_COUNT_APPROVED",
      summary: `${approved.countNumber} approved (${approved.variances} variance line${approved.variances === 1 ? "" : "s"})`,
    });
  }

  revalidatePath("/inventory/stock-counts");
  revalidatePath(`/inventory/stock-counts/${id}`);
  revalidatePath("/inventory");
  // Fetch count details for notification (after transaction)
  const count = await prisma.stockCount.findUnique({
    where: { id },
    select: { countNumber: true, items: { select: { varianceQty: true } } },
  });
  if (count) {
    const varianceCount = count.items.filter((i) => i.varianceQty !== 0).length;
    const actor = await prisma.user.findUnique({ where: { id: session.user.id }, select: { name: true, email: true } });
    notifyStockCountApproved({
      orgId,
      countNumber: count.countNumber,
      varianceCount,
      actorName: actor?.name ?? actor?.email ?? "Unknown",
    }).catch(() => {});
  }
}
