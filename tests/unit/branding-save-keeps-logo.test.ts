import { afterAll, describe, expect, test } from "bun:test";

import { defaultBranding, getDocumentBrandingSettings, saveDocumentBrandingSettings } from "@/lib/document-branding";
import { prisma } from "@/lib/prisma";

const orgId = `org_brand_${Date.now()}`;

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.$disconnect();
});

describe("saving business details", () => {
  test("leaves an uploaded logo where it is", async () => {
    await prisma.organization.create({ data: { id: orgId, name: "Brand Org", slug: orgId } });
    await saveDocumentBrandingSettings(orgId, { ...defaultBranding, id: "singleton", companyName: "First" });
    await prisma.documentBrandingSettings.updateMany({
      where: { orgId },
      data: { companyLogoUrl: "https://blob.example.test/logo.png", companyLogoKey: "logos/x.png" },
    });

    // The settings form carries no logo: it sends the default blank.
    await saveDocumentBrandingSettings(orgId, { ...defaultBranding, id: "singleton", companyName: "Second" });

    const row = await prisma.documentBrandingSettings.findUnique({ where: { orgId } });
    expect(row?.companyName).toBe("Second");
    expect(row?.companyLogoUrl).toBe("https://blob.example.test/logo.png");
    expect(row?.companyLogoKey).toBe("logos/x.png");
    expect((await getDocumentBrandingSettings(orgId)).companyName).toBe("Second");
  });
});
