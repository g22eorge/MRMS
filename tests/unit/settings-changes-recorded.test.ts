import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { updateBranding } from "@/lib/document-branding";
import { prisma } from "@/lib/prisma";

const orgId = `org_setaud_${Date.now()}`;

afterAll(async () => {
  await prisma.systemAuditEvent.deleteMany({ where: { orgId } });
  await prisma.documentBrandingSettings.deleteMany({ where: { orgId } });
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.$disconnect();
});

describe("a branding change is recorded", () => {
  test("with who made it and which settings changed, and nothing when nothing was written", async () => {
    await prisma.organization.create({ data: { id: orgId, name: "Set Org", slug: orgId } });

    await updateBranding(orgId, { companyName: "Set Org Ltd", vatRatePercent: 18 }, { actorUserId: "user_x" });
    await expect(updateBranding(orgId, { primaryColor: "nope" }, { actorUserId: "user_x" })).rejects.toThrow();

    const events = await prisma.systemAuditEvent.findMany({ where: { orgId } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: "BRANDING_UPDATED", actorUserId: "user_x", entityType: "DocumentBrandingSettings" });
    expect(events[0].summary).toContain("companyName");
    expect(events[0].summary).toContain("vatRatePercent");
  });

  test("the record names the settings, not a stored file's address", async () => {
    await updateBranding(orgId, { companyLogoUrl: "https://blob.example.test/secret-path.png", companyLogoKey: "logos/k.png" }, { actorUserId: "user_x" });
    const events = await prisma.systemAuditEvent.findMany({ where: { orgId }, orderBy: { createdAt: "desc" } });
    expect(events[0].summary).toContain("logo");
    expect(JSON.stringify(events[0])).not.toContain("secret-path");
  });
});

/**
 * The other settings are written by server actions that need a signed-in
 * session, so what is pinned here is that each one that writes also records,
 * under an action name of its own.
 */
describe("every settings writer records what it did", () => {
  const cases: Array<[string, string[]]> = [
    ["app/(app)/settings/groups/page.tsx", ["GROUP_CREATED", "GROUP_UPDATED", "GROUP_DELETED", "GROUP_PERMISSIONS_CHANGED", "GROUP_MEMBER_ADDED", "GROUP_MEMBER_REMOVED"]],
    ["app/(app)/settings/branches/actions.ts", ["BRANCH_CREATED", "BRANCH_UPDATED"]],
    ["app/(app)/settings/ai/page.tsx", ["AI_SETTINGS_CHANGED", "AI_ARTICLE_ADDED"]],
    ["app/(app)/settings/notifications/templates/page.tsx", ["MESSAGE_TEMPLATE_CREATED", "MESSAGE_TEMPLATE_UPDATED", "MESSAGE_TEMPLATE_DELETED", "MESSAGE_TEMPLATES_DEDUPLICATED", "MESSAGE_TEMPLATES_REBRANDED", "MESSAGE_POLICY_CHANGED"]],
    ["app/(app)/settings/notifications/whatsapp/actions.ts", ["WHATSAPP_SETTINGS_SAVED", "WHATSAPP_SETTINGS_REMOVED", "SMS_SETTINGS_SAVED"]],
  ];
  for (const [file, actions] of cases) {
    test(file, () => {
      const src = readFileSync(file, "utf8");
      for (const action of actions) expect(src).toContain(`action: "${action}"`);
    });
  }

  test("credentials are never put in the record", () => {
    const src = readFileSync("app/(app)/settings/notifications/whatsapp/actions.ts", "utf8");
    const entries = src.match(/recordAudit\(\{[\s\S]*?\}\);/g) ?? [];
    expect(entries.length).toBeGreaterThanOrEqual(3);
    for (const entry of entries) {
      expect(entry).not.toMatch(/accessToken|atApiKey/);
    }
  });
});
