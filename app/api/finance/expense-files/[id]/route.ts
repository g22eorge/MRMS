import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { branchWhere } from "@/lib/branches/scope";
import { expenseScope } from "@/lib/finance/expense-scope";
import { pageAdmits } from "@/lib/nav/page-guards";
import { apiModuleDenied } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { streamPrivateBlob } from "@/lib/blob-storage";

export const dynamic = "force-dynamic";

/** A receipt kept with an expense, streamed from private storage after the same checks as the Expenses page. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, orgId } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  if (!pageAdmits("/finance/expenses", user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const file = await prisma.expenseFile.findFirst({
    where: { id, orgId, expense: { orgId, ...branchWhere(user), ...expenseScope(user) } },
    select: { url: true, storageKey: true, mimeType: true, fileName: true },
  });
  if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const blob = await streamPrivateBlob(file.storageKey || file.url);
  if (!blob) return NextResponse.json({ error: "Unavailable" }, { status: 404 });

  return new NextResponse(blob.stream, {
    headers: {
      "content-type": file.mimeType,
      "content-disposition": `inline; filename="${file.fileName.replace(/"/g, "")}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=300",
    },
  });
}
