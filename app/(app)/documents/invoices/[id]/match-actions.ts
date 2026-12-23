"use server";

import { revalidatePath } from "next/cache";

import { billWholeOrder } from "@/app/(app)/inventory/purchase-orders/bill";
import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { addInvoiceLineToInventory } from "@/lib/commercial/invoice-purchase";
import { MatchRefused, matchInvoiceLineToStock, unmatchInvoiceLine } from "@/lib/commercial/invoice-stock";
import { recordAudit } from "@/lib/audit/record";
import { newItemNames } from "@/lib/inventory/new-item";
import { parsePastDate } from "@/lib/inventory/purchase-date";
import { StockRefused } from "@/lib/inventory/stock";
import { assertModule, getOrgModules } from "@/lib/module-access";
import { ownDocumentsOnly } from "@/lib/nav/page-guards";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { checkPartLimit, checkPlanLimit } from "@/lib/plan-limits";
import { prisma } from "@/lib/prisma";
import { recordOnUserBranch } from "../../branch-access";
import { canAddToInventory, canMatchStock } from "./match-rule";

export type MatchResult = { ok: true } | { ok: false; error: string };

/** The person, once they may change this invoice's stock; otherwise why not. */
async function admit(invoiceId: string) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  await assertModule(orgId, "INVENTORY");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!canMatchStock(user)) return { error: "You cannot match invoices to stock." } as const;
  const found =
    (await recordOnUserBranch(user, orgId, "invoice", invoiceId)) &&
    (await prisma.invoice.findFirst({
      where: { id: invoiceId, orgId, ...(ownDocumentsOnly(user) ? { createdById: user.id } : {}) },
      select: { id: true },
    }));
  return found ? ({ user, orgId, baseCurrency: org.baseCurrency } as const) : ({ error: "Invoice not found." } as const);
}

function refused(error: unknown): MatchResult {
  if (error instanceof MatchRefused || error instanceof StockRefused) return { ok: false, error: error.message };
  throw error;
}

function refresh(invoiceId: string) {
  revalidatePath(`/documents/invoices/${invoiceId}`);
  revalidatePath("/documents/invoices");
  revalidatePath("/inventory");
}

export async function matchLineAction(input: { invoiceId: string; lineId: string | null; partId: string; serials?: string[] }): Promise<MatchResult> {
  const invoiceId = String(input.invoiceId ?? "");
  const admitted = await admit(invoiceId);
  if ("error" in admitted) return { ok: false, error: admitted.error as string };
  const { user, orgId } = admitted;
  try {
    await prisma.$transaction(async (tx) => {
      const done = await matchInvoiceLineToStock(tx, {
        orgId, invoiceId, userId: user.id, lineId: input.lineId ? String(input.lineId) : null, partId: String(input.partId ?? ""),
        serials: Array.isArray(input.serials) ? input.serials.map(String) : [],
      });
      await recordAudit({
        orgId, actorUserId: user.id, entityType: "Invoice", entityId: invoiceId, action: "INVOICE_LINE_MATCHED_TO_STOCK",
        summary: `${done.invoiceNumber}: matched to ${done.partName}, ${done.taken} taken from stock`,
      }, tx);
    });
  } catch (error) {
    return refused(error);
  }
  refresh(invoiceId);
  return { ok: true };
}

export async function unmatchLineAction(input: { invoiceId: string; lineId: string }): Promise<MatchResult> {
  const invoiceId = String(input.invoiceId ?? "");
  const admitted = await admit(invoiceId);
  if ("error" in admitted) return { ok: false, error: admitted.error as string };
  const { user, orgId } = admitted;
  try {
    await prisma.$transaction(async (tx) => {
      const done = await unmatchInvoiceLine(tx, { orgId, invoiceId, userId: user.id, lineId: String(input.lineId ?? "") });
      await recordAudit({
        orgId, actorUserId: user.id, entityType: "Invoice", entityId: invoiceId, action: "INVOICE_LINE_MATCH_UNDONE",
        summary: `${done.invoiceNumber}: match undone for ${done.description}, ${done.returned} put back in stock`,
      }, tx);
    });
  } catch (error) {
    return refused(error);
  }
  refresh(invoiceId);
  return { ok: true };
}

export type AddResult = { ok: true; outcome: "BILLED" | "NEEDS_DETAILS" | "NOT_BILLED" } | { ok: false; error: string };

/** Goods sold but never recorded as bought: write their purchase and match the line to it. */
export async function addToInventoryAction(input: {
  invoiceId: string;
  lineId: string | null;
  partId: string | null;
  name: string;
  supplierId: string | null;
  unitCost: number | null;
  boughtOn: string | null;
}): Promise<AddResult> {
  const invoiceId = String(input.invoiceId ?? "");
  const admitted = await admit(invoiceId);
  if ("error" in admitted) return { ok: false, error: admitted.error as string };
  const { user, orgId, baseCurrency } = admitted;
  await assertModule(orgId, "PURCHASE_ORDERS");
  if (!canAddToInventory(user, await getOrgModules(orgId))) return { ok: false, error: "Only an administrator can add these to inventory." };

  const name = String(input.name ?? "").trim().slice(0, 200);
  if (!name) return { ok: false, error: "Enter the item name." };
  const unitCost = input.unitCost == null ? null : Number(input.unitCost);
  if (unitCost !== null && (!Number.isFinite(unitCost) || unitCost <= 0)) return { ok: false, error: "Enter a cost of more than zero, or leave it empty." };
  const bought = parsePastDate(input.boughtOn);
  if (bought.error) return { ok: false, error: bought.error };
  const partId = input.partId ? String(input.partId) : null;

  const orders = await checkPlanLimit(orgId, "purchaseOrdersPerMonth");
  if (!orders.allowed) return { ok: false, error: orders.reason };
  if (!partId && (await newItemNames(prisma, orgId, [name])).length) {
    const items = await checkPartLimit(orgId);
    if (!items.allowed) return { ok: false, error: items.reason };
  }

  let saved: Awaited<ReturnType<typeof addInvoiceLineToInventory>> | null = null;
  // Numbers are read, then written: another receipt may take one in between.
  for (let attempt = 0; !saved; attempt += 1) {
    const poReference = await nextUniversalNumber(orgId, "PO");
    const grnNumber = await nextUniversalNumber(orgId, "GRN", {
      taken: async (candidate) => Boolean(await prisma.goodsReceived.findFirst({ where: { grnNumber: candidate }, select: { id: true } })),
    });
    try {
      saved = await prisma.$transaction(async (tx) => {
        const done = await addInvoiceLineToInventory(tx, {
          orgId, invoiceId, userId: user.id, actor: user, lineId: input.lineId ? String(input.lineId) : null, partId, name,
          supplierId: input.supplierId ? String(input.supplierId) : null, unitCost, boughtOn: bought.date, currency: baseCurrency, poReference, grnNumber,
        });
        await recordAudit({
          orgId, actorUserId: user.id, entityType: "Invoice", entityId: invoiceId, action: "INVOICE_LINE_ADDED_TO_INVENTORY",
          summary: `${done.invoiceNumber}: ${done.taken} ${done.partName} added to inventory on ${poReference} (${grnNumber}) and taken out for this sale`,
        }, tx);
        return done;
      });
    } catch (error) {
      if ((error as { code?: string } | null)?.code === "P2002" && attempt < 2) continue;
      const answer = refused(error);
      return answer.ok ? { ok: false, error: "Could not save. Try again." } : answer;
    }
  }
  const outcome = !saved.complete ? "NEEDS_DETAILS" : (await billWholeOrder(saved.poId, orgId)).error ? "NOT_BILLED" : "BILLED";
  refresh(invoiceId);
  revalidatePath("/inventory/purchase-orders");
  return { ok: true, outcome };
}
