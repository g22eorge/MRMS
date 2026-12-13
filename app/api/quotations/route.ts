import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { createQuotationRecord } from "@/lib/sales/quotation-service";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { apiModuleDenied, getOrgModules } from "@/lib/module-access";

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
    // The Sales copy of the page is closed to a business without Sales.
    const section = (await getOrgModules(orgId)).has("SALES") ? "sales" : "documents";
    return NextResponse.json(
      { id: quotation.id, href: `/${section}/quotations/${quotation.id}` },
      { status: 201 },
    );
  } catch (error) {
    // The service throws plain Errors with messages meant for the user. A
    // database error names tables and columns, so it is logged, not returned.
    const fromDatabase =
      error instanceof Prisma.PrismaClientKnownRequestError ||
      error instanceof Prisma.PrismaClientUnknownRequestError ||
      error instanceof Prisma.PrismaClientValidationError;
    if (!(error instanceof Error) || fromDatabase) {
      console.error("[quotations] create failed", error);
      return NextResponse.json({ error: "Failed to create quotation" }, { status: 500 });
    }
    return NextResponse.json({ error: error.message }, { status: errorStatus(error.message) });
  }
}
