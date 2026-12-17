import { readFileSync } from "node:fs";
import { describe, expect, it } from "bun:test";

import { hasCustomerNameOverride, printedCustomerName } from "@/lib/documents/printed-customer";

describe("name printed on a document", () => {
  it("prints the admin's name when set, otherwise the client's", () => {
    expect(printedCustomerName("Bella Zuri Holdings Ltd", "Bella Zuri")).toBe("Bella Zuri Holdings Ltd");
    expect(printedCustomerName(null, "Bella Zuri")).toBe("Bella Zuri");
    expect(printedCustomerName("   ", "Bella Zuri")).toBe("Bella Zuri");
    expect(hasCustomerNameOverride("  ")).toBe(false);
    expect(hasCustomerNameOverride("X")).toBe(true);
  });
});

describe("renaming a document changes only its name", () => {
  const invoicePage = readFileSync("app/(app)/documents/invoices/[id]/page.tsx", "utf8");
  const quotationPage = readFileSync("app/(app)/documents/quotations/[id]/page.tsx", "utf8");
  const invoiceForm = readFileSync("app/(app)/documents/invoices/CreateStandaloneInvoiceForm.tsx", "utf8");

  it("is a field of the Edit form, shown to admins only", () => {
    expect(invoicePage).toContain('canRenameCustomer={user.role === "ADMIN" && !customerFixed}');
    expect(invoiceForm).toContain("editInvoiceId && canRenameCustomer");
    expect(invoiceForm).toContain('name="customerName"');
    expect(quotationPage).toContain('const canRenameCustomer = user.role === "ADMIN" && quotation.status !== "VOID" && !(await quotationCustomerFixed(orgId, quotation));');
    expect(quotationPage).toContain('name="customerName"');
  });

  it("is only saved for admins, and audited", () => {
    expect(invoicePage).toContain('const nameField = user.role === "ADMIN" && fd.has("customerName")');
    expect(quotationPage).toContain('if (actor.role === "ADMIN" && fd.has("customerName"))');
    expect(invoicePage).toContain('action: "DOCUMENT_CUSTOMER_NAME_CHANGED"');
    expect(quotationPage).toContain('action: "DOCUMENT_CUSTOMER_NAME_CHANGED"');
  });

  it("leaves lines, totals and stock alone when only the name changes", () => {
    // Unchanged lines take the header-only path, which never rebuilds lines
    // or touches stock; a paid invoice refuses line changes outright.
    expect(invoicePage).toContain("if (linesUnchanged) {");
    expect(invoicePage).toContain("A paid invoice's lines cannot be changed. Issue a credit note instead.");
    // A sent quotation's Edit form has no line inputs, and its name write sets
    // only the name.
    expect(quotationPage).toContain('data: { customerName: nextName }');
    expect(quotationPage).toContain("const editingLines = isEdit && canEdit;");
    expect(quotationPage).toContain('const canEdit = can.createQuotations(user) && quotation.status === "DRAFT" && !converted;');
  });

  it("seeds the Edit form so re-saving does not change the lines", () => {
    expect(invoicePage).toContain('partId: l.sourceType === "Part" ? l.sourceId : null');
    expect(invoicePage).toContain("(l.discountAmount / gross) * 100");
  });

  it("is printed on every document built from the invoice or quotation", () => {
    const renderers = readFileSync("lib/pdf/document-renderers.ts", "utf8");
    expect(renderers).toContain("printedCustomerName(invoice.customerName");
    expect(renderers).toContain("printedCustomerName(quotation.customerName");
    expect(renderers).toContain("note.invoice?.customerName");
    for (const f of ["lib/pdf/generate-invoice.ts", "lib/pdf/generate-quotation.ts"]) {
      expect(readFileSync(f, "utf8")).toContain("printedCustomerName(printedOverride, job.client.fullName)");
    }
    expect(readFileSync("app/api/payments/[id]/receipt/route.ts", "utf8")).toContain("payment.invoice?.customerName?.trim()");
    expect(readFileSync("lib/commercial/credit-note-parent.ts", "utf8")).toContain("printedCustomerName(invoice.customerName");
  });

  it("starts empty for every existing document", () => {
    const sql = readFileSync("prisma/migrations/20261129140000_document_customer_name/migration.sql", "utf8");
    expect(sql).toContain('ALTER TABLE "Invoice" ADD COLUMN "customerName" TEXT;');
    expect(sql).toContain('ALTER TABLE "Quotation" ADD COLUMN "customerName" TEXT;');
    expect(sql).not.toContain("NOT NULL");
  });
});
