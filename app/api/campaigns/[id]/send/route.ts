import { NextResponse } from "next/server";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { sendCampaignBatch } from "@/lib/campaigns/send";
import { apiModuleDenied } from "@/lib/module-access";
import { canOpenPage } from "@/lib/nav/page-access";

/**
 * Send a campaign to its pending contacts.
 *
 * The Send button on the campaigns page has always POSTed here and this route
 * has never existed, so every click hit the 404 handler, failed to parse the
 * HTML body as JSON, and showed "Network error". Campaigns could be composed
 * and their contacts enrolled, but never sent — the one thing a campaign is for.
 *
 * Sends go through the outbox rather than the provider directly, for the same
 * reason everything else does: a row exists before delivery is attempted, so a
 * failed send is visible in the outbox instead of vanishing. Delivery is then
 * attempted immediately, because a campaign the operator is watching should not
 * wait for tomorrow's retry sweep.
 *
 * The sending itself is lib/campaigns/send.ts, shared with the schedule. A
 * CALL campaign is a list for a person to phone: its contacts are counted as
 * skipped and named in the response rather than being marked sent, which
 * would tell the operator a customer had been contacted when nobody had.
 */

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, orgId, org } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "SALES");
  if (moduleDenied) return moduleDenied;
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  // The same rule as the campaigns page, read from the same place: whoever
  // can open the page can press its Send button.
  if (!canOpenPage("/sales/campaigns", user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const result = await sendCampaignBatch(orgId, id);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}
