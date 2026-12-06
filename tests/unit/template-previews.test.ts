import { describe, expect, test } from "bun:test";
import { renderToBuffer } from "@react-pdf/renderer";
import { readFileSync } from "node:fs";

import { defaultBranding } from "@/lib/document-branding";
import { buildTemplatePreview } from "@/lib/pdf/template-preview";
import { DOC_TEMPLATES } from "@/lib/pdf/templates";

const logoUrl = `data:image/png;base64,${readFileSync("public/eagle-info-logo-doc.png").toString("base64")}`;
// The stored default "Document title" is "Job Card". It must not leak onto
// other kinds of document.
const branding = { ...defaultBranding, companyName: "Sample Repairs", companyTagline: "Repairs and support" } as never;

async function render(key: string) {
  const def = DOC_TEMPLATES.find((t) => t.key === key)!;
  const { element } = buildTemplatePreview({ kind: def.kind, key: def.key, branding, currency: "UGX", logoUrl });
  const pdf = await renderToBuffer(element as never);
  return (pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
}

describe("every document template", () => {
  for (const def of DOC_TEMPLATES) {
    test(`${def.key} puts the sample document on one page`, async () => {
      expect(await render(def.key)).toBe(1);
    });
  }
});

describe("what a template is titled", () => {
  test("a receipt is never titled with the business's stored document title", () => {
    for (const file of ["Thermal", "Branded", "Executive"]) {
      expect(readFileSync(`lib/pdf/SaleReceiptDocument${file}.tsx`, "utf8")).not.toContain("branding?.documentTitle ||");
    }
  });

  test("the preview's tagline is the business's tagline, and invoices carry their own title", () => {
    const preview = readFileSync("lib/pdf/template-preview.ts", "utf8");
    expect(preview).not.toContain("branding.documentTitle");
    expect(preview).toContain('documentTitle:     kind === "QUOTATION" ? "QUOTATION" : "INVOICE"');
  });

  test("an invoice prints its own number, not the quotation's", () => {
    for (const file of ["Premium", "Executive", "Minimal"]) {
      const src = readFileSync(`lib/pdf/InvoiceDocument${file}.tsx`, "utf8");
      expect(src).toContain("props.invoiceNumber || props.quotationNumber");
      expect(src).not.toContain("Valid until");
      expect(src).not.toContain("Valid Until");
    }
  });
});
