"use server";

import { tidyClientNames } from "@/lib/names/tidy";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { assertOrgCanMutate } from "@/lib/org-write";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { orgDb } from "@/lib/db";
import { mapColumns } from "@/lib/import/csv";
import { readCsvUpload } from "@/lib/import/upload";
import { planProductImport } from "@/lib/import/products";
import { requireOrgSession } from "@/lib/org-context";
import { normalizePhoneForStorage, phoneLookupVariants } from "@/lib/phone";
import { getLimitsForOrg } from "@/lib/plan-limits";
import { moveStock } from "@/lib/inventory/stock";
import { prisma } from "@/lib/prisma";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";

export type ImportResult = {
  kind?: "clients" | "products";
  created?: number;
  /** Records already there that the file changed (leads: a new follow-up date). */
  updated?: number;
  skipped?: Array<{ line: number; reason: string }>;
  error?: string;
};

const CLIENT_COLUMNS = {
  fullName: ["name", "fullname", "client", "clientname", "customer", "customername", "contact", "contactname"],
  phone: ["phone", "phonenumber", "mobile", "tel", "telephone", "contactnumber", "whatsapp"],
  email: ["email", "emailaddress"],
  organization: ["organization", "organisation", "company", "business", "companyname"],
  address: ["address", "location"],
};

const PRODUCT_COLUMNS = {
  name: ["name", "item", "itemname", "product", "productname", "description"],
  sku: ["sku", "code", "itemcode", "productcode"],
  barcode: ["barcode", "ean", "upc", "barcodenumber"],
  wholesalePrice: ["wholesaleprice", "wholesale"],
  unitCost: ["cost", "unitcost", "costprice", "buyingprice", "purchaseprice"],
  sellingPrice: ["price", "sellingprice", "saleprice", "unitprice", "retailprice"],
  qtyOnHand: ["quantity", "qty", "stock", "onhand", "qtyonhand", "instock"],
  category: ["category", "group", "type"],
};

async function requireImporter() {
  const { user, orgId, org } = await requireOrgSession();
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (user.role !== "ADMIN") throw new Error("Only an administrator can import.");
  return { user, orgId };
}

export async function importClientsAction(_state: ImportResult, formData: FormData): Promise<ImportResult> {
  let who: Awaited<ReturnType<typeof requireImporter>>;
  try {
    who = await requireImporter();
  } catch (error) {
    return { kind: "clients", error: error instanceof Error ? error.message : "Not allowed." };
  }
  const upload = await readCsvUpload(formData);
  if ("error" in upload) return { kind: "clients", error: upload.error };

  const [headers, ...lines] = upload.rows;
  const col = mapColumns(headers, CLIENT_COLUMNS);
  if (col.fullName < 0 || col.phone < 0) {
    return { kind: "clients", error: `Couldn't find a name and a phone column. Found: ${headers.map((h) => h.trim()).join(", ")}.` };
  }

  const db = orgDb(who.orgId);
  const existing = await db.client.findMany({ select: { phone: true } });
  const taken = new Set(existing.flatMap((c) => phoneLookupVariants(c.phone)));
  const skipped: ImportResult["skipped"] = [];
  const toCreate: Array<{ orgId: string; fullName: string; phone: string; email: string | null; organization: string | null; address: string | null }> = [];

  lines.forEach((cells, index) => {
    const line = index + 2; // the header is line 1
    const at = (i: number) => (i >= 0 ? (cells[i] ?? "").trim() : "");
    const fullName = sanitizeText(at(col.fullName));
    const rawPhone = at(col.phone);
    if (fullName.length < 2) return void skipped.push({ line, reason: "No name" });
    if (rawPhone.replace(/\D/g, "").length < 3) return void skipped.push({ line, reason: "No phone number" });
    const phone = normalizePhoneForStorage(sanitizeText(rawPhone));
    const variants = phoneLookupVariants(phone);
    if (variants.some((v) => taken.has(v))) return void skipped.push({ line, reason: `Phone ${rawPhone} already exists` });
    const email = at(col.email);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return void skipped.push({ line, reason: `Email ${email} is not valid` });
    variants.forEach((v) => taken.add(v));
    const names = tidyClientNames({ fullName, organization: sanitizeOptionalText(at(col.organization)) });
    toCreate.push({
      orgId: who.orgId,
      fullName: names.fullName,
      phone,
      email: sanitizeOptionalText(email),
      organization: names.organization,
      address: sanitizeOptionalText(at(col.address)),
    });
  });

  if (toCreate.length > 0) await prisma.client.createMany({ data: toCreate });
  await writeSystemAuditEvent({
    orgId: who.orgId,
    actorUserId: who.user.id,
    entityType: "Client",
    entityId: "import",
    action: "CLIENTS_IMPORTED",
    summary: `Imported ${toCreate.length} clients from a spreadsheet (${skipped.length} skipped)`,
  });
  revalidatePath("/clients");
  return { kind: "clients", created: toCreate.length, skipped };
}

export async function importProductsAction(_state: ImportResult, formData: FormData): Promise<ImportResult> {
  let who: Awaited<ReturnType<typeof requireImporter>>;
  try {
    who = await requireImporter();
  } catch (error) {
    return { kind: "products", error: error instanceof Error ? error.message : "Not allowed." };
  }
  const upload = await readCsvUpload(formData);
  if ("error" in upload) return { kind: "products", error: upload.error };

  const [headers, ...lines] = upload.rows;
  const col = mapColumns(headers, PRODUCT_COLUMNS);
  // "description" doubles as a name only when no real name column is present.
  if (col.name < 0) {
    return { kind: "products", error: `Couldn't find a name column. Found: ${headers.map((h) => h.trim()).join(", ")}.` };
  }

  const existing = await prisma.part.findMany({ where: { orgId: who.orgId }, select: { sku: true, name: true, barcode: true, packBarcode: true } });
  const plan = planProductImport({ lines, col, existing });
  if (plan.status === "INVALID") {
    const shown = plan.problems.slice(0, 10).map((p) => `line ${p.line} (${p.reason.toLowerCase()})`).join(", ");
    const more = plan.problems.length > 10 ? ` and ${plan.problems.length - 10} more` : "";
    return { kind: "products", error: `Nothing was imported. Correct these and upload the file again: ${shown}${more}.` };
  }
  const { products, skipped } = plan;

  // The plan's item limit applies to an import as it does to adding one by
  // hand. A file is imported whole or not at all, so one that does not fit is
  // refused with the room there is.
  const { maxParts } = await getLimitsForOrg(who.orgId);
  if (maxParts !== Infinity && products.length > 0) {
    const current = await prisma.part.count({ where: { orgId: who.orgId, isActive: true } });
    const room = Math.max(0, maxParts - current);
    if (products.length > room) {
      return {
        kind: "products",
        error: `Nothing was imported. This file would add ${products.length} items and your plan has room for ${room}. Upgrade, or import a shorter file.`,
      };
    }
  }

  // One transaction: every item and its opening stock is saved, or none is.
  // The record of the import is written once it has gone through.
  if (products.length > 0) {
    try {
      await prisma.$transaction(
        async (tx) => {
          for (const product of products) {
            const part = await tx.part.create({
              data: {
                orgId: who.orgId,
                sku: product.sku,
                name: product.name,
                unitCost: product.unitCost,
                sellingPrice: product.sellingPrice,
                category: product.category,
                barcode: product.barcode,
                wholesalePrice: product.wholesalePrice,
                isActive: true,
              },
              select: { id: true },
            });
            if (product.openingQty > 0) {
              await moveStock(tx, { orgId: who.orgId, partId: part.id, change: product.openingQty, reason: "Opening stock (import)", userId: who.user.id });
            }
          }
        },
        { maxWait: 10_000, timeout: 120_000 },
      );
    } catch (error) {
      console.error("[import/products] import failed; nothing saved:", error);
      return { kind: "products", error: "Nothing was imported: the file could not be saved. Try again; if it happens again, the items may have been added by someone else in the meantime." };
    }
  }

  await writeSystemAuditEvent({
    orgId: who.orgId,
    actorUserId: who.user.id,
    entityType: "Part",
    entityId: "import",
    action: "PRODUCTS_IMPORTED",
    summary: `Imported ${products.length} products from a spreadsheet (${skipped.length} skipped)`,
  });
  revalidatePath("/inventory");
  return { kind: "products", created: products.length, skipped };
}

export type DeletionState = { error?: string };

/**
 * The business asks for its workspace to be deleted.
 *
 * Nothing is destroyed here. The workspace is switched off at once, so nobody
 * can sign in or add to it, and the request is dated. A platform admin removes
 * the data from the console, inside the 30 days the privacy policy gives, and
 * can cancel instead if the request was a mistake.
 */
export async function requestWorkspaceDeletionAction(_state: DeletionState, formData: FormData): Promise<DeletionState> {
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") return { error: "Only an administrator can do this." };
  const { EIS_ORG_ID } = await import("@/lib/org");
  if (orgId === EIS_ORG_ID) return { error: "This workspace cannot be deleted from here." };

  const typed = String(formData.get("confirmName") ?? "").trim().toLowerCase();
  if (!org.name || typed !== org.name.trim().toLowerCase()) {
    return { error: "Type the business name exactly to confirm." };
  }

  await prisma.organization.update({
    where: { id: orgId },
    data: { isActive: false, deletionRequestedAt: new Date() },
  });
  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "Organization",
    entityId: orgId,
    action: "WORKSPACE_DELETION_REQUESTED",
    summary: `${user.email} asked for the workspace "${org.name}" to be deleted`,
  });

  // Sign everyone in the workspace out here, then go to the sign-in page.
  // Redirecting a server action to the force-logout route handler leaves the
  // browser sitting on that address instead of completing the sign-out.
  await prisma.session.deleteMany({ where: { user: { orgId } } });
  redirect("/login");
}

/**
 * Cancel every document link this business has sent (owner, 2026-12-20). A
 * link sent to the wrong person could only be stopped by changing the
 * server's secret, which also signed everyone out. Links made after this
 * keep working.
 */
export async function cancelDocumentLinksAction(): Promise<void> {
  const { user, orgId, org } = await requireOrgSession();
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (user.role !== "ADMIN") redirect("/settings/profile");
  await prisma.organization.update({ where: { id: orgId }, data: { documentLinksValidFrom: new Date() } });
  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "Organization",
    entityId: orgId,
    action: "DOCUMENT_LINKS_CANCELLED",
    summary: "Every document link sent so far was cancelled",
  });
  revalidatePath("/settings/data");
  redirect("/settings/data?linksCancelled=1");
}
