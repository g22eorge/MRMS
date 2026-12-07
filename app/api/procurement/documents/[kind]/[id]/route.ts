import { NextRequest, NextResponse } from "next/server";

import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { apiModuleDenied } from "@/lib/module-access";
import { isPurchasingKind, renderPurchasingPdf } from "@/lib/pdf/generate-purchasing";
import { pdfAttachmentResponse, pdfInline } from "@/lib/pdf/pdf-response";

export const dynamic = "force-dynamic";

/**
 * Purchase request, purchase order, goods received note and supplier bill as
 * PDFs in the house style (lib/pdf/PurchasingDocument.tsx). Each prints in the
 * org's own name, and in its own currency or the org's base currency.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { user, orgId, org } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "PURCHASE_ORDERS");
  if (moduleDenied) return moduleDenied;
  if (!can.manageInventory(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { kind, id } = await params;
  if (!isPurchasingKind(kind)) return NextResponse.json({ error: "Invalid document kind" }, { status: 400 });
  // A document of another branch is treated as not there (ADR-012).
  const branch = branchWhere(user);

  const result = await renderPurchasingPdf({ kind, id, orgId, branch, baseCurrency: org.baseCurrency, orgName: org.name });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return pdfAttachmentResponse(result.buffer, result.filename, pdfInline(request.nextUrl.searchParams));
}
