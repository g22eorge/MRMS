"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { CampaignType } from "@prisma/client";

import { addAudience, audienceLabel, audienceMembers, findPeople, parseAudience, type PersonFound } from "@/lib/campaigns/audience";
import { wallTimeIn } from "@/lib/campaigns/rules";
import { sendCampaignTest, type TestSendResult } from "@/lib/campaigns/test-send";
import { orgDb } from "@/lib/db";
import { flash, flashError } from "@/lib/flash";
import { canOpenPage } from "@/lib/nav/page-access";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { branchWhere } from "@/lib/branches/scope";
import { loadOrgZone } from "@/lib/org-zone";
import { checkRateLimit } from "@/lib/rate-limit";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";

const CAMPAIGN_TYPES: CampaignType[] = ["EMAIL", "SMS", "CALL", "WHATSAPP"];

/** Whoever can open the campaigns page, in an organisation that may still write. */
async function campaignActor(write: boolean) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "SALES");
  // A server action is callable on its own; the page's render gate never runs.
  if (!canOpenPage("/sales/campaigns", user)) redirect("/dashboard");
  if (write) assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  // A campaign belongs to a branch; someone limited to one works only on its
  // campaigns (ADR-012).
  return { user, orgId, db: orgDb(orgId), scope: branchWhere(user) };
}

const back = (campaignId: string) => `/sales/campaigns?id=${encodeURIComponent(campaignId)}`;

/** How many people a group would add to this campaign, before adding them. */
export async function countAudienceAction(formData: FormData): Promise<{ count: number; label: string } | { error: string }> {
  const { orgId, db, scope } = await campaignActor(false);
  const campaignId = String(formData.get("campaignId") ?? "");
  const audience = parseAudience(formData);
  if (!audience) return { error: "Choose who to add." };
  const campaign = await db.campaign.findFirst({ where: { id: campaignId, ...scope }, select: { id: true } });
  if (!campaign) return { error: "Campaign not found." };
  const { clientIds, leadIds } = await audienceMembers(orgId, campaign.id, audience);
  return { count: clientIds.length + leadIds.length, label: audienceLabel(audience) };
}

export async function addAudienceAction(formData: FormData) {
  const { orgId, db, scope } = await campaignActor(true);
  const campaignId = String(formData.get("campaignId") ?? "");
  const audience = parseAudience(formData);
  const campaign = await db.campaign.findFirst({ where: { id: campaignId, ...scope }, select: { id: true, status: true } });
  if (!campaign) redirect(flashError("/sales/campaigns", "Campaign not found"));
  if (!audience) redirect(flashError(back(campaign.id), "Choose who to add"));
  if (campaign.status === "CANCELLED" || campaign.status === "COMPLETED") {
    redirect(flashError(back(campaign.id), `This campaign is ${campaign.status.toLowerCase()}, so nobody can be added to it`));
  }
  const added = await addAudience(orgId, campaign.id, audience);
  revalidatePath("/sales/campaigns");
  redirect(
    added === 0
      ? flashError(back(campaign.id), "Nobody new to add: they are on this campaign already, or asked not to get offers")
      : flash(back(campaign.id), `Added ${added} ${added === 1 ? "person" : "people"}`),
  );
}

export async function findPeopleAction(campaignId: string, query: string): Promise<PersonFound[]> {
  const { orgId, db, scope } = await campaignActor(false);
  const campaign = await db.campaign.findFirst({ where: { id: String(campaignId), ...scope }, select: { id: true } });
  if (!campaign) return [];
  return findPeople(orgId, campaign.id, String(query).slice(0, 80));
}

/** Change a campaign that has not gone out yet. */
export async function updateCampaignAction(formData: FormData) {
  const { orgId, db, scope } = await campaignActor(true);
  const id = String(formData.get("id") ?? "");
  const campaign = await db.campaign.findFirst({ where: { id, ...scope }, select: { id: true, status: true } });
  if (!campaign) redirect(flashError("/sales/campaigns", "Campaign not found"));
  if (campaign.status !== "DRAFT") {
    redirect(flashError(back(campaign.id), "Only a draft can be changed. This campaign has already started"));
  }
  const name = sanitizeText(String(formData.get("name") ?? ""));
  const body = String(formData.get("body") ?? "").trim();
  const type = CAMPAIGN_TYPES.find((t) => t === formData.get("type"));
  if (!name || !body || !type) redirect(flashError(back(campaign.id), "A campaign needs a name, a type and a message"));
  // The status is in the filter too: a send that started while the form was
  // open must not have its message changed under it.
  const saved = await db.campaign.updateMany({
    where: { id: campaign.id, status: "DRAFT" },
    data: {
      name,
      type,
      body,
      subject: sanitizeOptionalText(String(formData.get("subject") ?? "")),
      scheduledAt: wallTimeIn(String(formData.get("scheduledAt") ?? ""), await loadOrgZone(orgId)),
    },
  });
  revalidatePath("/sales/campaigns");
  redirect(saved.count === 0 ? flashError(back(campaign.id), "This campaign started sending, so it was not changed") : flash(back(campaign.id), "Campaign saved"));
}

/** Send the message once, to a number or address the sender types. */
export async function sendTestAction(_state: TestSendResult | null, formData: FormData): Promise<TestSendResult> {
  const { user, orgId, db, scope } = await campaignActor(true);
  const campaignId = String(formData.get("campaignId") ?? "");
  if (!(await db.campaign.findFirst({ where: { id: campaignId, ...scope }, select: { id: true } }))) {
    return { ok: false, error: "Campaign not found." };
  }
  const limit = await checkRateLimit(`campaign-test:${user.id}`, { limit: 10, windowMs: 10 * 60 * 1000 });
  if (!limit.allowed) return { ok: false, error: "That is a lot of tests. Wait a few minutes and try again." };
  return sendCampaignTest(orgId, campaignId, String(formData.get("to") ?? ""), user.name);
}
