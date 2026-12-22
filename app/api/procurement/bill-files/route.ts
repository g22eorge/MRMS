import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { branchWhere } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { apiModuleDenied } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { rateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { deleteBlobObject, uploadBillFile } from "@/lib/blob-storage";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { BILL_FILES_PER_BILL } from "@/lib/procurement/bill-files";

export const dynamic = "force-dynamic";

/** Keep the supplier's invoice (a PDF or a picture) with a bill. Same rule as the bill itself. */
export async function POST(req: NextRequest) {
  const { session, user, orgId, org } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "PURCHASE_ORDERS");
  if (moduleDenied) return moduleDenied;
  if (!can.manageInventory(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Workspace is read-only." }, { status: 403 });
  }
  const rl = await rateLimit.upload(user.id);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many uploads. Please wait a moment." }, { status: 429, headers: rateLimitHeaders(rl.retryAfterMs) });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "That file is too large. A file must be 10 MB or smaller." }, { status: 413 });
  }
  const billId = String(form.get("billId") ?? "");
  const file = form.get("file");
  if (!billId || !(file instanceof File)) return NextResponse.json({ error: "Choose a file to keep with the bill." }, { status: 400 });

  // A bill of another business or branch is treated as not there (ADR-012).
  const bill = await prisma.supplierBill.findFirst({
    where: { id: billId, orgId, ...branchWhere(user) },
    select: { id: true, billNumber: true, _count: { select: { files: true } } },
  });
  if (!bill) return NextResponse.json({ error: "Bill not found" }, { status: 404 });
  if (bill._count.files >= BILL_FILES_PER_BILL) {
    return NextResponse.json({ error: `A bill keeps at most ${BILL_FILES_PER_BILL} files.` }, { status: 400 });
  }

  const stored = await uploadBillFile(bill.id, file);
  if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: 400 });

  try {
    const row = await prisma.supplierBillFile.create({
      data: {
        orgId, billId: bill.id, url: stored.file.url, storageKey: stored.file.key,
        fileName: stored.file.fileName, mimeType: stored.file.mimeType, sizeBytes: stored.file.sizeBytes,
        uploadedById: session.user.id,
      },
      select: { id: true },
    });
    await writeSystemAuditEvent({
      orgId, actorUserId: session.user.id, entityType: "SupplierBill", entityId: bill.id,
      action: "SUPPLIER_BILL_FILE_ADDED", summary: `${stored.file.fileName} kept with bill ${bill.billNumber}`,
    });
    return NextResponse.json({ id: row.id });
  } catch (error) {
    // The file is stored but not recorded: remove it rather than leave it unreachable.
    await deleteBlobObject(stored.file.key).catch(() => undefined);
    throw error;
  }
}
