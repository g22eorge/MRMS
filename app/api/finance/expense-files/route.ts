import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { branchWhere } from "@/lib/branches/scope";
import { expenseScope } from "@/lib/finance/expense-scope";
import { pageAdmits } from "@/lib/nav/page-guards";
import { apiModuleDenied } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { rateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { deleteBlobObject, uploadExpenseFile } from "@/lib/blob-storage";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { BILL_FILES_PER_BILL } from "@/lib/procurement/bill-files";

export const dynamic = "force-dynamic";

/** Keep the receipt or invoice (a PDF or a picture) with an expense. Same rule as the Expenses page. */
export async function POST(req: NextRequest) {
  const { session, user, orgId, org } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  if (!pageAdmits("/finance/expenses", user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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
  const expenseId = String(form.get("expenseId") ?? "");
  const file = form.get("file");
  if (!expenseId || !(file instanceof File)) return NextResponse.json({ error: "Choose a file to keep with the expense." }, { status: 400 });

  // An expense of another business or branch is treated as not there (ADR-012).
  const expense = await prisma.expense.findFirst({
    where: { id: expenseId, orgId, ...branchWhere(user), ...expenseScope(user) },
    select: { id: true, expenseNumber: true, _count: { select: { files: true } } },
  });
  if (!expense) return NextResponse.json({ error: "Expense not found" }, { status: 404 });
  if (expense._count.files >= BILL_FILES_PER_BILL) {
    return NextResponse.json({ error: `An expense keeps at most ${BILL_FILES_PER_BILL} files.` }, { status: 400 });
  }

  const stored = await uploadExpenseFile(expense.id, file);
  if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: 400 });

  try {
    const row = await prisma.expenseFile.create({
      data: {
        orgId, expenseId: expense.id, url: stored.file.url, storageKey: stored.file.key,
        fileName: stored.file.fileName, mimeType: stored.file.mimeType, sizeBytes: stored.file.sizeBytes,
        uploadedById: session.user.id,
      },
      select: { id: true },
    });
    await writeSystemAuditEvent({
      orgId, actorUserId: session.user.id, entityType: "Expense", entityId: expense.id,
      action: "EXPENSE_FILE_ADDED", summary: `${stored.file.fileName} kept with expense ${expense.expenseNumber}`,
    });
    return NextResponse.json({ id: row.id });
  } catch (error) {
    // The file is stored but not recorded: remove it rather than leave it unreachable.
    await deleteBlobObject(stored.file.key).catch(() => undefined);
    throw error;
  }
}
