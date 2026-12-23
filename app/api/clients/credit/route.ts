import { NextRequest, NextResponse } from "next/server";

import { creditStanding } from "@/lib/commercial/credit-limit";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";

/** What a client with a credit limit owes now, for the invoice form. */
export async function GET(req: NextRequest) {
  const { user, orgId, org } = await requireOrgSession();
  if (!can.createInvoices(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  // What a client owes is a total; saving still refuses one over the limit.
  if (!can.viewTotals(user)) return NextResponse.json({ standing: null });
  const standing = await creditStanding({
    orgId,
    baseCurrency: org.baseCurrency,
    clientId: req.nextUrl.searchParams.get("clientId"),
    except: { invoiceId: req.nextUrl.searchParams.get("invoiceId") ?? undefined },
  });
  return NextResponse.json({ standing });
}
