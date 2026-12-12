import { afterAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { BrandingRefused, getDocumentBrandingSettings, updateBranding } from "@/lib/document-branding";
import { prisma } from "@/lib/prisma";

const stamp = Date.now();
const orgA = `org_bw_a_${stamp}`;
const orgB = `org_bw_b_${stamp}`;
let madeSingleton = false;

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } });
  await prisma.documentBrandingSettings.deleteMany({ where: { id: { in: [orgA, orgB] } } });
  if (madeSingleton) await prisma.documentBrandingSettings.deleteMany({ where: { id: "singleton", companyName: `Legacy ${stamp}` } });
  await prisma.$disconnect();
});

describe("updateBranding", () => {
  test("a first write for an organisation starts from its own blank details, not another company's", async () => {
    await prisma.organization.create({ data: { id: orgA, name: "Shop A", slug: `shop-a-${stamp}` } });

    await updateBranding(orgA, { invoiceTemplateKey: "invoice_itemized" });

    const row = await prisma.documentBrandingSettings.findUnique({ where: { orgId: orgA } });
    expect(row?.invoiceTemplateKey).toBe("invoice_itemized");
    expect(row?.companyName).toBe("");
    expect(row?.companyAddressLine1).toBe("");
    expect(row?.companyContacts).toBe("");
    expect(row?.quotePrefix).not.toBe("EIS");
  });

  test("changes only the fields it is given", async () => {
    await updateBranding(orgA, { companyName: "Shop A Ltd", companyLogoUrl: "https://blob.example.test/a.png", companyLogoKey: "logos/a.png" });
    await updateBranding(orgA, { receiptTemplateKey: "receipt_classic" });

    const row = await prisma.documentBrandingSettings.findUnique({ where: { orgId: orgA } });
    expect(row?.companyName).toBe("Shop A Ltd");
    expect(row?.companyLogoUrl).toBe("https://blob.example.test/a.png");
    expect(row?.invoiceTemplateKey).toBe("invoice_itemized");
  });

  test("reports the logo it replaced, so the caller can delete the old file", async () => {
    const result = await updateBranding(orgA, { companyLogoUrl: null, companyLogoKey: null });
    expect(result.previousLogoKey).toBe("logos/a.png");
  });

  test("refuses a value that could not be printed, and writes nothing", async () => {
    await expect(updateBranding(orgA, { primaryColor: "red", companyName: "Changed" })).rejects.toBeInstanceOf(BrandingRefused);
    await expect(updateBranding(orgA, { vatRatePercent: 140 })).rejects.toBeInstanceOf(BrandingRefused);
    const row = await prisma.documentBrandingSettings.findUnique({ where: { orgId: orgA } });
    expect(row?.companyName).toBe("Shop A Ltd");
  });
});

describe("reading an organisation's branding", () => {
  test("an organisation with none gets its account name and blanks, never the old shared row", async () => {
    await prisma.organization.create({ data: { id: orgB, name: "Shop B", slug: `shop-b-${stamp}` } });
    const existing = await prisma.documentBrandingSettings.findUnique({ where: { id: "singleton" } });
    if (!existing) {
      await prisma.documentBrandingSettings.create({ data: { id: "singleton", companyName: `Legacy ${stamp}` } });
      madeSingleton = true;
    }
    const shared = (await prisma.documentBrandingSettings.findUnique({ where: { id: "singleton" } }))!;

    const settings = await getDocumentBrandingSettings(orgB);

    expect(settings.companyName).toBe("Shop B");
    expect(settings.companyTagline).toBe("");
    expect(settings.companyName).not.toBe(shared.companyName);
  });
});

describe("one writer", () => {
  test("nothing outside the branding module writes the branding table", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) { walk(path); continue; }
        if (!/\.(ts|tsx)$/.test(name) || path === "lib/document-branding.ts") continue;
        if (/documentBrandingSettings\s*\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/.test(readFileSync(path, "utf8"))) offenders.push(path);
      }
    };
    walk("app");
    walk("lib");
    expect(offenders).toEqual([]);
  });
});
