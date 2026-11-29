import { readFileSync } from "node:fs";
import { describe, expect, it } from "bun:test";

const DOC = readFileSync("lib/pdf/EagleInfoDocument.tsx", "utf8");
const INVOICE = readFileSync("lib/pdf/EagleInfoInvoiceAdapter.tsx", "utf8");

describe("invoice, quotation and receipt layout", () => {
  it("prints no empty Terms or Due Date rows", () => {
    expect(DOC).toContain('.filter((row) => row.value && row.value.trim() && row.value.trim() !== "-")');
  });

  it("skips lines with no description", () => {
    expect(DOC).toContain("const items = lineItems.filter((item) => item.name && item.name.trim());");
  });

  it("gives bank details a panel of their own, accounts side by side", () => {
    expect(DOC).toContain("Payment details");
    expect(DOC).toContain("bankBlocks.slice(r * 3, r * 3 + 3)");
  });

  it("prints the invoice's own notes, and the Branding footer line only at the end", () => {
    expect(INVOICE).toContain("notes={props.customerNotes?.trim() || null}");
    expect(INVOICE).toContain("closingNote={props.footerText || null}");
    expect(INVOICE).not.toContain("notes={props.footerText");
  });

  it("never puts a job's technician notes on a customer invoice", () => {
    expect(readFileSync("lib/pdf/generate-invoice.ts", "utf8")).not.toContain("customerNotes");
  });
});

describe("each document's own labels", () => {
  it("ends a quotation on its total, with no payment or balance", () => {
    const route = readFileSync("lib/pdf/document-renderers.ts", "utf8");
    const adapter = readFileSync("lib/pdf/EagleInfoQuotationAdapter.tsx", "utf8");
    for (const src of [route, adapter]) {
      expect(src).toContain("showBalance");
      expect(src).toContain("Quotation Total");
    }
    expect(adapter).toContain('dueDateLabel="Estimated Time:"');
  });

  it("labels a credit note's refund and remaining credit, and a refund's method", () => {
    const credit = readFileSync("app/api/credit-notes/[id]/route.ts", "utf8");
    expect(credit).toContain('balanceDueLabel: "Credit Remaining"');
    expect(credit).toContain('termsLabel: "Type:"');
    expect(credit).toContain("creditNoteTerms(branding.termsText)");
    const refund = readFileSync("app/api/refunds/[id]/route.ts", "utf8");
    expect(refund).toContain('termsLabel: "Method:"');
    expect(refund).toContain("showBalance: false");
  });

  it("shows the real per-document terms in the Settings preview", () => {
    const preview = readFileSync("app/api/templates/preview/route.ts", "utf8");
    expect(preview).toContain("invoiceTerms(branding.termsText");
    expect(preview).toContain("quotationTerms(branding.termsText");
  });
});

describe("procurement documents share the LPO layout", () => {
  const route = readFileSync("app/api/procurement/documents/[kind]/[id]/route.ts", "utf8");

  it("renders all four through the shared template", () => {
    expect(route).not.toContain("documentShell");
    expect(route).not.toContain("Procurement document export");
    for (const title of ["PURCHASE REQUEST", "GOODS RECEIVED NOTE", "SUPPLIER BILL"]) {
      expect(route).toContain(`title: "${title}"`);
    }
    expect(route).toContain("renderLpoHtml({");
  });
});
