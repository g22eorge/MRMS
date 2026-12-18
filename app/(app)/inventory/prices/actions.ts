"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit/record";
import { flash, flashError } from "@/lib/flash";
import { parseCondition, parseSource } from "@/lib/inventory/supplier-price-facts";
import { assertModule } from "@/lib/module-access";
import { tidySupplierNames } from "@/lib/names/tidy";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { pageAdmits } from "@/lib/nav/page-guards";
import { checkPlanLimit } from "@/lib/plan-limits";
import { prisma } from "@/lib/prisma";

const BACK = "/inventory/prices";

/**
 * "Add a price" on the Price finder: one offer as it came in, often from a
 * WhatsApp message. The supplier is picked from the list or typed; a typed name
 * that matches an existing supplier (ignoring case) uses that supplier.
 */
export async function addQuickPriceAction(formData: FormData): Promise<void> {
  const ctx = await requireOrgSession();
  await assertModule(ctx.orgId, "PURCHASE_ORDERS");
  if (!pageAdmits("/inventory/prices", ctx.user)) redirect("/inventory");
  assertOrgCanMutate({ access: ctx.org.access, userRole: ctx.user.role, userAccessMode: ctx.user.accessMode, kind: "GENERAL" });
  const { orgId, user } = ctx;

  const field = (name: string, max = 500) => String(formData.get(name) ?? "").trim().slice(0, max);
  const supplierId = field("supplierId", 100);
  const newSupplier = field("newSupplier", 120);
  const supplierPhone = field("supplierPhone", 60);
  const description = field("description");
  const specs = field("specs") || null;
  const unitCost = Number(field("unitCost", 30).replace(/[,\s]/g, ""));
  const condition = parseCondition(formData.get("condition"));
  const source = parseSource(formData.get("source")) ?? "WHATSAPP";
  const back = (q: string) => (q ? `${BACK}?q=${encodeURIComponent(q)}` : BACK);

  if (!description || !Number.isFinite(unitCost) || unitCost <= 0) redirect(flashError(BACK, "Give the item and a price above zero"));
  if (!supplierId && !newSupplier) redirect(flashError(BACK, "Choose who sent the price, or type their name"));

  let supplier = supplierId
    ? await prisma.supplier.findFirst({ where: { id: supplierId, orgId }, select: { id: true, name: true } })
    : await prisma.supplier.findFirst({ where: { orgId, name: { equals: newSupplier, mode: "insensitive" } }, select: { id: true, name: true } });
  if (!supplier && supplierId) redirect(flashError(BACK, "That supplier was not found"));
  if (!supplier) {
    const limit = await checkPlanLimit(orgId, "suppliers");
    if (!limit.allowed) redirect(flashError(BACK, limit.reason ?? "Your plan allows no more suppliers"));
    supplier = await prisma.supplier.create({
      data: { orgId, ...tidySupplierNames({ name: newSupplier, contactName: null }), phone: supplierPhone || null },
      select: { id: true, name: true },
    });
  }

  const price = await prisma.supplierPrice.create({
    data: {
      orgId,
      supplierId: supplier.id,
      description,
      specs,
      unitCost: Math.round(unitCost * 100) / 100,
      currency: "UGX",
      condition,
      source,
      sourceNote: field("sourceNote", 200) || null,
    },
    select: { id: true },
  });
  await recordAudit({
    orgId,
    actorUserId: user.id,
    entityType: "SupplierPrice",
    entityId: price.id,
    action: "SUPPLIER_PRICE_ADDED",
    summary: `Added a price from ${supplier.name}: ${description}, UGX ${unitCost.toLocaleString("en-US")}`,
  });

  revalidatePath(BACK);
  redirect(flash(back(description.split(/\s+/).slice(0, 3).join(" ")), `Price from ${supplier.name} added`));
}
