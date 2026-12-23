"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchForNewRecord, branchWhere } from "@/lib/branches/scope";
import { withBranchParam } from "@/lib/branches/keep-branch";
import { transferVisibleWhere } from "@/lib/inventory/transfer-access";
import { can } from "@/lib/permissions";
import { assertOrgCanMutate } from "@/lib/org-write";
import type { TxClient } from "@/lib/prisma";
import { notifyStockTransferUpdated } from "@/lib/notifications";

import { flash } from "@/lib/flash";
import { returnDispatchedTransfer } from "@/lib/inventory/transfer-return";
import { parseSerials, serialsComingBack } from "@/lib/inventory/serials";
import { moveStock, StockRefused } from "@/lib/inventory/stock";
async function requireInventoryManager() {
  const ctx = await requireOrgSession();
  await assertModule(ctx.orgId, "INVENTORY");
  if (!can.manageInventory(ctx.user)) redirect("/inventory");
  assertOrgCanMutate({ access: ctx.org.access, userRole: ctx.user.role, userAccessMode: ctx.user.accessMode, kind: "GENERAL" });
  return ctx;
}

async function nextTransferNumber(orgId: string) {
  return nextUniversalNumber(orgId, "XFR", {
    taken: async (candidate) =>
      Boolean(await prisma.stockTransfer.findFirst({ where: { transferNumber: candidate }, select: { id: true } })),
  });
}

type Viewer = { role: string; branchId?: string | null };

/**
 * A transfer of another branch is treated as not there (ADR-012). `end`
 * "sender" is for approving and dispatching; "either" lets the branch the
 * stock is going to receive it.
 */
async function loadTransfer(tx: TxClient, id: string, orgId: string, user: Viewer, end: "sender" | "either" = "sender") {
  const reach = end === "either" ? await transferVisibleWhere(tx, orgId, user) : branchWhere(user);
  return tx.stockTransfer.findFirst({
    where: { id, orgId, AND: [reach] },
    include: { items: true },
  });
}

export async function createStockTransferAction(formData: FormData): Promise<void> {
  const { orgId, user } = await requireInventoryManager();
  const fromLocationId = String(formData.get("fromLocationId") ?? "").trim();
  const toLocationId = String(formData.get("toLocationId") ?? "").trim();
  const partId = String(formData.get("partId") ?? "").trim();
  const quantity = Math.floor(Number(String(formData.get("quantity") ?? "0").trim()));
  const note = String(formData.get("note") ?? "").trim() || null;

  if (!fromLocationId || !toLocationId || !partId) redirect("/inventory/transfers?error=Complete+all+required+fields");
  if (fromLocationId === toLocationId) redirect("/inventory/transfers?error=Locations+must+be+different");
  if (!Number.isFinite(quantity) || quantity <= 0) redirect("/inventory/transfers?error=Quantity+must+be+positive");

  // Number allocated before the write tx: the counter runs its own short
  // transaction, and nesting it inside would deadlock Turso's connection.
  const transferNumber = await nextTransferNumber(orgId);
  await prisma.$transaction(async (tx) => {
    const [from, to, part] = await Promise.all([
      // Stock leaves a location of the person's own branch (ADR-012); the
      // destination may be any of the business's locations.
      tx.stockLocation.findFirst({ where: { id: fromLocationId, orgId, ...branchWhere(user), isActive: true }, select: { id: true, branchId: true } }),
      tx.stockLocation.findFirst({ where: { id: toLocationId, orgId, isActive: true }, select: { id: true } }),
      tx.part.findFirst({ where: { id: partId, orgId, isActive: true }, select: { id: true } }),
    ]);
    if (!from || !to || !part) throw new Error("Invalid transfer source, destination, or item");

    await tx.stockTransfer.create({
      data: {
        orgId,
        branchId: await branchForNewRecord(tx, orgId, user, from.branchId),
        transferNumber,
        fromLocationId,
        toLocationId,
        note,
        createdById: user.id,
        items: { create: { partId, quantity } },
      },
    });
  }).catch(() => redirect("/inventory/transfers?error=Failed+to+create+transfer"));

  revalidatePath("/inventory/transfers");
  redirect(flash("/inventory/transfers?created=1", "Stock transfer created"));
}

// Inline location-create from the transfers page: a transfer needs two
// locations, so when the org has fewer than two we let them add one here and
// return to /inventory/transfers instead of bouncing off to /inventory/locations.
export async function createLocationForTransferAction(formData: FormData): Promise<void> {
  const { orgId, user } = await requireInventoryManager();
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 2) redirect("/inventory/transfers?error=Enter+a+location+name");
  try {
    await prisma.stockLocation.create({ data: { orgId, name, branchId: await branchForNewRecord(prisma, orgId, user), isActive: true } });
  } catch {
    redirect("/inventory/transfers?error=Failed+to+create+location");
  }
  revalidatePath("/inventory/transfers");
  redirect(flash("/inventory/transfers?created=location", "Stock location created"));
}

export async function approveStockTransferAction(formData: FormData) {
  const { orgId, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;
  const transfer = await prisma.stockTransfer.findFirst({ where: { id, orgId, ...branchWhere(user) }, select: { transferNumber: true } });
  if (!transfer) return;
  const approved = await prisma.stockTransfer.updateMany({
    where: { id, orgId, ...branchWhere(user), status: "REQUESTED" },
    data: { status: "APPROVED", approvedAt: new Date(), approvedById: user.id },
  });
  if (transfer && approved.count) {
    notifyStockTransferUpdated({ orgId, transferNumber: transfer.transferNumber, status: "APPROVED", actorName: user.name ?? user.email ?? "Unknown" }).catch(() => {});
  }
  revalidatePath("/inventory/transfers");
}

export async function cancelStockTransferAction(formData: FormData) {
  const { orgId, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;
  await prisma.stockTransfer.updateMany({
    where: { id, orgId, ...branchWhere(user), status: { in: ["REQUESTED", "APPROVED"] } },
    data: { status: "CANCELLED", cancelledAt: new Date() },
  });
  revalidatePath("/inventory/transfers");
}

export async function dispatchStockTransferAction(formData: FormData) {
  const { orgId, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;

  const dispatchedTransition = await prisma.$transaction(async (tx) => {
    const transfer = await loadTransfer(tx, id, orgId, user);
    if (!transfer || transfer.status !== "APPROVED") return false;

    // Stock in transit is at neither location, so it leaves the part's total
    // on dispatch and returns on receipt (ADR-008).
    for (const item of transfer.items) {
      await moveStock(tx, {
        orgId,
        partId: item.partId,
        change: -item.quantity,
        locationId: transfer.fromLocationId,
        source: { type: "TRANSFER", id: transfer.id },
        reason: `Stock transfer ${transfer.transferNumber} dispatched`,
        userId: user.id,
        serials: parseSerials(String(formData.get(`serials_${item.id}`) ?? "")),
        serialLink: { transferId: transfer.id },
      });
      await tx.stockTransferItem.update({ where: { id: item.id }, data: { qtyDispatched: item.quantity } });
    }

    await tx.stockTransfer.updateMany({
      where: { id: transfer.id, status: "APPROVED" },
      data: { status: "DISPATCHED", dispatchedAt: new Date(), dispatchedById: user.id },
    }).then((r) => {
      if (!r.count) throw new Error("Transfer was already processed.");
    });
    return true;
  }).catch((error) => {
    const why = error instanceof StockRefused ? error.message : "The transfer could not be sent. Nothing was changed.";
    redirect(withBranchParam(`/inventory/transfers?error=${encodeURIComponent(why)}`, formData));
  });

  if (!dispatchedTransition) {
    revalidatePath("/inventory/transfers");
    return;
  }
  const dispatched = await prisma.stockTransfer.findFirst({ where: { id, orgId, status: "DISPATCHED" }, select: { transferNumber: true } });
  if (dispatched) {
    notifyStockTransferUpdated({ orgId, transferNumber: dispatched.transferNumber, status: "DISPATCHED", actorName: user.name ?? user.email ?? "Unknown" }).catch(() => {});
    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "StockTransfer", entityId: id, action: "STOCK_TRANSFER_DISPATCHED", summary: `${dispatched.transferNumber} dispatched` });
  }
  revalidatePath("/inventory/transfers");
}

/** A dispatched transfer comes back to its source location (lib/inventory/transfer-return.ts). */
export async function returnStockTransferAction(formData: FormData) {
  const { orgId, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;

  const transferNumber = await returnDispatchedTransfer({ orgId, transferId: id, userId: user.id, branch: branchWhere(user) })
    .catch(() => redirect(withBranchParam("/inventory/transfers?error=Return+failed.+Nothing+was+changed.", formData)) as never);
  if (transferNumber) {
    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "StockTransfer", entityId: id, action: "STOCK_TRANSFER_RETURNED", summary: `${transferNumber} returned to source` });
  }
  revalidatePath("/inventory/transfers");
}

export async function receiveStockTransferAction(formData: FormData) {
  const { orgId, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;

  const receivedTransition = await prisma.$transaction(async (tx) => {
    const transfer = await loadTransfer(tx, id, orgId, user, "either");
    if (!transfer || transfer.status !== "DISPATCHED") return false;

    for (const item of transfer.items) {
      const receiveQty = item.qtyDispatched || item.quantity;
      await moveStock(tx, {
        orgId,
        partId: item.partId,
        change: receiveQty,
        locationId: transfer.toLocationId,
        source: { type: "TRANSFER", id: transfer.id },
        reason: `Stock transfer ${transfer.transferNumber} received`,
        userId: user.id,
        serials: await serialsComingBack(tx, { orgId, partId: item.partId, units: receiveQty, from: { transferId: transfer.id } }),
      });
      await tx.stockTransferItem.update({ where: { id: item.id }, data: { qtyReceived: receiveQty } });
    }

    await tx.stockTransfer.updateMany({
      where: { id: transfer.id, status: "DISPATCHED" },
      data: { status: "RECEIVED", receivedAt: new Date(), receivedById: user.id },
    }).then((r) => {
      if (!r.count) throw new Error("Transfer was already processed.");
    });
    return true;
  }).catch(() => redirect(withBranchParam("/inventory/transfers?error=Receive+failed+or+already+processed", formData)) as never);

  if (!receivedTransition) {
    revalidatePath("/inventory/transfers");
    return;
  }
  const received = await prisma.stockTransfer.findFirst({ where: { id, orgId, status: "RECEIVED" }, select: { transferNumber: true } });
  if (received) await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "StockTransfer", entityId: id, action: "STOCK_TRANSFER_RECEIVED", summary: `${received.transferNumber} received` });
  if (received) {
    notifyStockTransferUpdated({ orgId, transferNumber: received.transferNumber, status: "RECEIVED", actorName: user.name ?? user.email ?? "Unknown" }).catch(() => {});
  }
  revalidatePath("/inventory/transfers");
}
