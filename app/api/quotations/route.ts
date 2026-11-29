import { NextResponse } from "next/server";

import { createQuotationRecord } from "@/lib/sales/quotation-service";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { apiModuleDenied } from "@/lib/module-access";

function errorStatus(message: string) {
  if (message === "Unauthorized") return 403;
  if (message.endsWith("not found") || message.includes("not found")) return 404;
  return 400;
}

export async function POST(request: Request) {
  const { user, orgId, org: orgSession } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  try {
    assertOrgCanMutate({ access: orgSession.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Workspace is read-only.";
    return NextResponse.json({ error: message }, { status: 403 });
  }
  try {
    const payload = await request.json();
    const quotation = await createQuotationRecord(payload);
    return NextResponse.json(
      { id: quotation.id, href: `/sales/quotations/${quotation.id}` },
      { status: 201 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create quotation";
    return NextResponse.json({ error: message }, { status: errorStatus(message) });
  }
}
