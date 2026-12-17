import { readFileSync } from "node:fs";
import { describe, expect, it } from "bun:test";

// Each process must lead to its documents without leaving it to hunt under
// Documents. These are the hand-offs that were missing.
describe("documents reachable along each process", () => {
  it("prints each repair payment's receipt, and each refund, from the job", () => {
    const page = readFileSync("app/(app)/jobs/[id]/page.tsx", "utf8");
    expect(page).toContain("docHref: p.kind === \"REFUND\" ? null : `/api/payments/${p.id}/receipt`");
    expect(page).toContain("docHref: `/api/refunds/${r.id}`");
    const tabs = readFileSync("components/jobs/JobDetailTabs.tsx", "utf8");
    expect(tabs).toContain('key: "document"');
    expect(tabs).toContain("Receipt PDF");
  });

  it("starts a credit note from the invoice, on that invoice", () => {
    const invoice = readFileSync("app/(app)/documents/invoices/[id]/page.tsx", "utf8");
    expect(invoice).toContain("/documents/credit-notes?source=invoice:${invoice.id}");
    const credit = readFileSync("app/(app)/documents/credit-notes/page.tsx", "utf8");
    expect(credit).toContain("initialSourceKey={params.source ?? null}");
    expect(credit).toContain("eligibleSources={toClientSafe([");
    const dialog = readFileSync("app/(app)/documents/credit-notes/CreateCreditNoteDialog.tsx", "utf8");
    expect(dialog).toContain("eligibleSources.some((s) => s.key === initialSourceKey)");
  });

  it("keeps the existing hand-offs in place", () => {
    expect(readFileSync("app/(app)/documents/quotations/[id]/page.tsx", "utf8")).toContain("Convert to invoice");
    expect(readFileSync("app/(app)/inventory/goods-received/[id]/page.tsx", "utf8")).toContain("/inventory/supplier-bills/new?");
    expect(readFileSync("app/(app)/clients/[id]/page.tsx", "utf8")).toContain("/statement");
    expect(readFileSync("app/(app)/jobs/[id]/page.tsx", "utf8")).toContain("/assessment-pdf");
  });
});

describe("sent documents are the document itself", () => {
  const share = readFileSync("lib/notifications/share-document.ts", "utf8");

  it("renders any invoice, quotation or delivery note with the download's renderer", () => {
    expect(share).toContain("renderInvoicePdf(orgId, invoice.id)");
    expect(share).toContain("renderQuotationPdf(orgId, quotation.id)");
    expect(share).toContain("renderDeliveryNotePdf(orgId, note.id)");
    for (const route of ["app/api/invoices/[id]/pdf/route.ts", "app/api/quotations/[id]/route.ts", "app/api/delivery-notes/[id]/route.ts"]) {
      expect(readFileSync(route, "utf8")).toMatch(/render(Invoice|Quotation|DeliveryNote)Pdf\(orgId, id/);
    }
  });

  it("links to the portal only for a customer with a portal account", () => {
    expect(share).not.toContain("const pdfUrl = portalDocumentsUrl();");
    expect(share).toContain("await customerPortalLink(params.orgId, recipient)");
  });

  it("never falls back to a 'your document is ready' text with no document and no link", () => {
    const fallbacks = share.split("return dispatchDocumentShare({").length - 1;
    const guarded = (share.match(/if \(!(pdfUrl|portalUrl)\) return false;\n  return dispatchDocumentShare\(\{/g) ?? []).length;
    expect(fallbacks).toBe(guarded);
  });

  it("shares the PDF from the device instead of a staff-only link", () => {
    for (const page of [
      "app/(app)/documents/receipts/page.tsx",
      "app/(app)/documents/delivery-notes/page.tsx",
      "app/(app)/documents/credit-notes/page.tsx",
      "app/(app)/documents/refunds/page.tsx",
      "app/(app)/documents/quotations/[id]/page.tsx",
    ]) {
      const src = readFileSync(page, "utf8");
      expect(src).not.toMatch(/wa\.me\/[^`]*\?text=\$\{\w*(ShareText|whatsappText)\}/);
    }
  });

  it("sends bulk invoices as PDFs", () => {
    expect(readFileSync("app/api/invoices/bulk-whatsapp/route.ts", "utf8")).toContain('shareInvoiceDocument({ orgId: org, invoiceId: invoice.id, channel: "whatsapp" })');
    expect(readFileSync("app/api/invoices/bulk-email/route.ts", "utf8")).toContain('shareInvoiceDocument({ orgId, invoiceId: invoice.id, channel: "email" })');
  });
});

describe("one page per quotation", () => {
  it("forwards the old Sales address to the Documents page", () => {
    const stub = readFileSync("app/(app)/sales/quotations/[id]/page.tsx", "utf8");
    expect(stub).toContain("redirect(`/documents/quotations/${encodeURIComponent(id)}`)");
  });

  it("has every quotation step on the Documents page", () => {
    const page = readFileSync("app/(app)/documents/quotations/[id]/page.tsx", "utf8");
    for (const step of ["Send by WhatsApp", "Send by email", "Mark as sent", "Accept and invoice", "Mark accepted", "Mark rejected", "Renew as is", "Convert to invoice"]) {
      expect(page).toContain(step);
    }
  });

  it("links nowhere to the old Sales address", () => {
    for (const file of ["app/(app)/sales/page.tsx", "app/(app)/sales/leads/[id]/page.tsx", "app/api/quotations/route.ts", "app/(app)/sales/quotations/new/NewQuotationForm.tsx"]) {
      expect(readFileSync(file, "utf8")).not.toMatch(/\/sales\/quotations\/\$\{/);
    }
  });
});
