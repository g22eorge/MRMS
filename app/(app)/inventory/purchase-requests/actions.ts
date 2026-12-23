"use server";

import { shortId } from "@/lib/routing/short-ref";
import { checkPlanLimit } from "@/lib/plan-limits";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchForNewRecord, branchWhere } from "@/lib/branches/scope";
import { withBranchParam } from "@/lib/branches/keep-branch";
import { can } from "@/lib/permissions";
import { assertOrgCanMutate } from "@/lib/org-write";
import { notifyPurchaseRequest } from "@/lib/notifications";

import { flash, flashError } from "@/lib/flash";

// Thrown inside the convert transaction so nothing is written.
class ConvertRefused extends Error {}

/** True when every id in `partIds` is a part of this org. */
async function partsBelongToOrg(orgId: string, partIds: Array<string | null | undefined>): Promise<boolean> {
  const ids = [...new Set(partIds.filter((id): id is string => Boolean(id)))];
  if (!ids.length) return true;
  const found = await prisma.part.findMany({ where: { id: { in: ids }, orgId }, select: { id: true } });
  return found.length === ids.length;
}
async function requireInventoryManager() {
  const ctx = await requireOrgSession();
  await assertModule(ctx.orgId, "PURCHASE_ORDERS");
  if (!can.manageInventory(ctx.user)) redirect("/inventory");
  assertOrgCanMutate({ access: ctx.org.access, userRole: ctx.user.role, userAccessMode: ctx.user.accessMode, kind: "GENERAL" });
  return ctx;
}

async function generateRequestNumber(orgId: string): Promise<string> {
  return nextUniversalNumber(orgId, "PR", {
    taken: async (candidate) =>
      Boolean(await prisma.purchaseRequest.findFirst({ where: { requestNumber: candidate }, select: { id: true } })),
  });
}

type RequestLine = { description: string; quantity: number; estimatedUnitCost?: number | null; partId?: string | null };

function parseLines(raw: FormDataEntryValue | null): RequestLine[] | null {
  try {
    const parsed = JSON.parse(String(raw ?? "[]")) as RequestLine[];
    if (!Array.isArray(parsed)) return null;
    return parsed.map((line) => ({
      description: String(line.description ?? "").trim(),
      quantity: Math.max(0, Math.floor(Number(line.quantity))),
      estimatedUnitCost: line.estimatedUnitCost === null || line.estimatedUnitCost === undefined ? null : Number(line.estimatedUnitCost),
      partId: line.partId ? String(line.partId) : null,
    }));
  } catch {
    return null;
  }
}

export async function createPurchaseRequestAction(formData: FormData): Promise<{ id?: string; error?: string }> {
  const { orgId, session, user } = await requireInventoryManager();
  const supplierId = String(formData.get("supplierId") ?? "").trim() || null;
  const priority = String(formData.get("priority") ?? "NORMAL").trim().toUpperCase();
  const neededByRaw = String(formData.get("neededBy") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim() || null;
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const lines = parseLines(formData.get("items"));

  if (!lines?.length) return { error: "Add at least one requested item" };
  if (lines.some((line) => !line.description || line.quantity < 1 || (line.estimatedUnitCost != null && (!Number.isFinite(line.estimatedUnitCost) || line.estimatedUnitCost < 0)))) {
    return { error: "Every line needs a description, positive quantity, and valid estimated cost" };
  }
  if (supplierId) {
    const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, orgId, isActive: true }, select: { id: true } });
    if (!supplier) return { error: "Supplier not found" };
  }
  if (!(await partsBelongToOrg(orgId, lines.map((line) => line.partId)))) {
    return { error: "One or more inventory items were not found" };
  }

  const requestNumber = await generateRequestNumber(orgId);
  const request = await prisma.purchaseRequest.create({
    data: {
      orgId,
      branchId: await branchForNewRecord(prisma, orgId, user),
      requestNumber,
      status: "SUBMITTED",
      priority: priority as never,
      supplierId,
      neededBy: neededByRaw ? new Date(neededByRaw) : null,
      reason,
      notes,
      requestedById: session.user.id,
      items: {
        create: lines.map((line) => ({
          partId: line.partId,
          description: line.description,
          quantity: line.quantity,
          estimatedUnitCost: line.estimatedUnitCost,
        })),
      },
    },
    select: { id: true },
  });

  const actor = await prisma.user.findUnique({ where: { id: session.user.id }, select: { name: true, email: true } });
  notifyPurchaseRequest({
    orgId,
    requestNumber,
    status: "SUBMITTED",
    actorName: actor?.name ?? actor?.email ?? "Unknown",
  }).catch(() => {});

  revalidatePath("/inventory/purchase-requests");
  return { id: request.id };
}

export async function reviewPurchaseRequestAction(formData: FormData): Promise<void> {
  const { orgId, session, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  const action = String(formData.get("action") ?? "").trim();
  const reviewNote = String(formData.get("reviewNote") ?? "").trim() || null;
  if (!id || !["APPROVED", "REJECTED", "CANCELLED"].includes(action)) return;

  // A request of another branch is treated as not there (ADR-012).
  const req = await prisma.purchaseRequest.findFirst({
    where: { id, orgId, ...branchWhere(user), status: { in: ["DRAFT", "SUBMITTED", "APPROVED"] } },
    select: { requestNumber: true },
  });

  await prisma.purchaseRequest.updateMany({
    where: { id, orgId, ...branchWhere(user), status: { in: ["DRAFT", "SUBMITTED", "APPROVED"] } },
    data: {
      status: action as never,
      reviewedById: session.user.id,
      reviewedAt: new Date(),
      reviewNote,
    },
  });

  if (req) {
    await writeSystemAuditEvent({ orgId, actorUserId: session.user.id, entityType: "PurchaseRequest", entityId: id, action: `PURCHASE_REQUEST_${action}`, summary: `${req.requestNumber} ${action.toLowerCase()}` });
  }

  if (action === "APPROVED" && req) {
    const actor = await prisma.user.findUnique({ where: { id: session.user.id }, select: { name: true, email: true } });
    notifyPurchaseRequest({
      orgId,
      requestNumber: req.requestNumber,
      status: "APPROVED",
      actorName: actor?.name ?? actor?.email ?? "Unknown",
    }).catch(() => {});
  }

  revalidatePath("/inventory/purchase-requests");
  revalidatePath(`/inventory/purchase-requests/${id}`);
}

export async function deletePurchaseRequestAction(formData: FormData): Promise<void> {
  const { orgId, session, user } = await requireInventoryManager();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;

  const request = await prisma.purchaseRequest.findFirst({
    where: { id, orgId, ...branchWhere(user) },
    select: { convertedPoId: true, requestNumber: true },
  });
  if (!request) return;

  await prisma.purchaseRequest.delete({ where: { id } });
  await writeSystemAuditEvent({ orgId, actorUserId: session.user.id, entityType: "PurchaseRequest", entityId: id, action: "PURCHASE_REQUEST_DELETED", summary: `${request.requestNumber} deleted` });

  revalidatePath("/inventory/purchase-requests");
  if (request.convertedPoId) revalidatePath(`/inventory/purchase-orders/${request.convertedPoId}`);
  redirect(flash(withBranchParam("/inventory/purchase-requests", formData), "Purchase request deleted"));
}

export async function convertPurchaseRequestToPoAction(formData: FormData): Promise<void> {
  const { orgId, org, user } = await requireInventoryManager();
  // An order shows what things cost, so making one takes the right to see that.
  if (!can.manageBuying(user)) redirect("/inventory/purchase-requests");
  const id = String(formData.get("id") ?? "").trim();
  const supplierId = String(formData.get("supplierId") ?? "").trim();
  const reference = String(formData.get("reference") ?? "").trim() || null;
  const expectedAtRaw = String(formData.get("expectedAt") ?? "").trim();
  if (!id) redirect(flashError("/inventory/purchase-requests", "Purchase request not found"));
  const requestPath = `/inventory/purchase-requests/${id}`;
  if (!supplierId) redirect(flashError(requestPath, "Choose a supplier before converting"));

  const request = await prisma.purchaseRequest.findFirst({
    where: { id, orgId, ...branchWhere(user), status: "APPROVED" },
    include: { items: true },
  });
  if (!request) redirect(flashError(requestPath, "Only an approved request can be converted to a purchase order"));
  const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, orgId, isActive: true }, select: { id: true } });
  if (!supplier) redirect(flashError(requestPath, "Supplier not found or inactive"));
  const poLimit = await checkPlanLimit(orgId, "purchaseOrdersPerMonth");
  if (!poLimit.allowed) redirect(flashError(requestPath, poLimit.reason));
  if (!(await partsBelongToOrg(orgId, request.items.map((item) => item.partId)))) {
    redirect(flashError(requestPath, "One or more inventory items on this request were not found"));
  }

  // Don't issue (ORDERED) a PO with zero-cost lines — that bypasses the same
  // guard createPurchaseOrderAction enforces and lets a receipt zero out the
  // part's cost basis. Leave it DRAFT until costs are filled in.
  const hasZeroCost = request.items.some((item) => !item.estimatedUnitCost || item.estimatedUnitCost <= 0);
  const poStatus = hasZeroCost ? "DRAFT" : "ORDERED";

  let po: { id: string };
  try {
    po = await prisma.$transaction(async (tx) => {
      // Claim the request first: a double submit finds it already taken.
      const claimed = await tx.purchaseRequest.updateMany({
        where: { id, orgId, status: "APPROVED" },
        data: { status: "CONVERTED", supplierId, convertedAt: new Date() },
      });
      if (claimed.count === 0) throw new ConvertRefused("This request has already been converted or is no longer approved");
      // The number is taken only once the claim has succeeded, so a refused
      // double submit does not use one up. The counter commits by itself (it
      // runs on its own connection), which is what keeps numbers unique. A
      // typed reference still wins when given.
      const poReference = reference ?? (await nextUniversalNumber(orgId, "PO"));
      const created = await tx.purchaseOrder.create({
        data: {
          orgId,
          branchId: await branchForNewRecord(tx, orgId, user, request.branchId),
          supplierId,
          status: poStatus,
          currency: org.baseCurrency,
          reference: poReference,
          orderedAt: hasZeroCost ? null : new Date(),
          expectedAt: expectedAtRaw ? new Date(expectedAtRaw) : null,
          notes: `Converted from ${request.requestNumber}${request.reason ? `: ${request.reason}` : ""}`,
          items: {
            create: request.items.map((item) => ({
              partId: item.partId,
              description: item.description,
              qtyOrdered: item.quantity,
              unitCost: item.estimatedUnitCost ?? 0,
            })),
          },
        },
        select: { id: true },
      });
      await tx.purchaseRequest.updateMany({
        where: { id, orgId },
        data: { convertedPoId: created.id },
      });
      return created;
    });
  } catch (err) {
    if (err instanceof ConvertRefused) redirect(flashError(requestPath, err.message));
    throw err;
  }

  revalidatePath("/inventory/purchase-requests");
  revalidatePath(`/inventory/purchase-requests/${id}`);
  revalidatePath("/inventory/purchase-orders");
  redirect(flash(`/inventory/purchase-orders/${shortId(po.id)}`, "Purchase order created from request"));
}
