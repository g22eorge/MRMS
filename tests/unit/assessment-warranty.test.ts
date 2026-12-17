import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { defaultBranding, getDocumentBrandingSettings, saveDocumentBrandingSettings } from "@/lib/document-branding";
import { riskNoteParagraphs, warrantyParagraphs } from "@/lib/pdf/generate-assessment";
import { prisma } from "@/lib/prisma";

const own = "3 months on parts and labour. Liquid damage is not covered.";
const base = { notes: [] as string[], status: "IN_REPAIR", jobWarranty: null, businessWarranty: own };

describe("warranty on the assessment report", () => {
  test("prints the business's own wording", () => {
    const out = warrantyParagraphs(base);
    expect(out).toHaveLength(2);
    expect(out[0]).toContain("will be fully tested");
    expect(out[1]).toBe(own);
  });

  // Risk notes print under their own heading, not as warranty (AJ4d).
  test("never carries the risk notes", () => {
    const out = warrantyParagraphs({ ...base, notes: ["Back up your files first."] });
    expect(out).not.toContain("Back up your files first.");
    expect(out).toContain(own);
  });

  test("claims no warranty for a business that stated none", () => {
    for (const status of ["IN_REPAIR", "COMPLETED", null]) {
      expect(warrantyParagraphs({ ...base, status, businessWarranty: "" }).join(" ")).not.toMatch(/warrant/i);
    }
  });

  test("adds nothing that could contradict notes that speak of a warranty", () => {
    const notes = ["The new board carries a one-year warranty."];
    expect(warrantyParagraphs({ ...base, notes })).not.toContain(own);
  });

  test("a caveat that only uses the words is not a warranty", () => {
    for (const note of ["We cannot guarantee that data will be recovered.", "The fault does not warrant replacing the screen."]) {
      expect(warrantyParagraphs({ ...base, notes: [note] })).toContain(own);
    }
  });

  test("a warranty statement at the end of long risk notes is never cut", () => {
    const notes = [`${"The board shows corrosion around the charging circuit. ".repeat(8)}No warranty applies because of liquid damage.`];
    expect(riskNoteParagraphs(notes, true)).toEqual(notes);
  });

  test("a warranty set on the job prints instead", () => {
    const out = warrantyParagraphs({ ...base, jobWarranty: { months: 6, expiresAt: new Date("2027-06-01T09:00:00Z") } });
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("6-month warranty");
  });

  test("neither the report nor the AI draft promises a supplier warranty", () => {
    for (const file of ["lib/pdf/generate-assessment.ts", "lib/ai/assessment.ts"]) {
      expect(readFileSync(file, "utf8")).not.toContain("supplier warranty");
    }
  });
});

describe("the business's repair warranty setting", () => {
  const stamp = Date.now();
  const a = `org_warr_a_${stamp}`;
  const b = `org_warr_b_${stamp}`;
  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: { in: [a, b] } } });
    await prisma.$disconnect();
  });

  test("is kept per business and starts empty", async () => {
    for (const id of [a, b]) await prisma.organization.create({ data: { id, name: id, slug: id } });
    await saveDocumentBrandingSettings(a, { ...defaultBranding, id: "singleton", companyName: "A", repairWarrantyText: own });
    await saveDocumentBrandingSettings(b, { ...defaultBranding, id: "singleton", companyName: "B" });
    expect((await getDocumentBrandingSettings(a)).repairWarrantyText).toBe(own);
    expect((await getDocumentBrandingSettings(b)).repairWarrantyText).toBe("");
  });
});
