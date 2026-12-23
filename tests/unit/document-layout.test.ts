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
      expect(src).toContain("Quotation total");
    }
    expect(adapter).toContain('dueDateLabel="Estimated time"');
  });

  it("labels a credit note's refund and remaining credit, and a refund's method", () => {
    const credit = readFileSync("lib/pdf/render-credit-note.ts", "utf8");
    expect(credit).toContain('balanceDueLabel: "Credit remaining"');
    expect(credit).toContain('termsLabel: "Type"');
    expect(credit).toContain("creditNoteTerms(branding.termsText)");
    const refund = readFileSync("lib/pdf/render-refund.ts", "utf8");
    expect(refund).toContain('termsLabel: "Method"');
    expect(refund).toContain("showBalance: false");
  });

  it("shows the real per-document terms in the Settings preview", () => {
    const preview = readFileSync("lib/pdf/template-preview.ts", "utf8");
    expect(preview).toContain("invoiceTerms(branding.termsText");
    expect(preview).toContain("quotationTerms(branding.termsText");
  });
});

describe("procurement documents share the house layout", () => {
  const route = readFileSync("app/api/procurement/documents/[kind]/[id]/route.ts", "utf8");
  const gen = readFileSync("lib/pdf/generate-purchasing.ts", "utf8");

  it("renders all four through the shared template", () => {
    expect(route).not.toContain("documentShell");
    expect(route).not.toContain("Procurement document export");
    expect(route).toContain("renderPurchasingPdf(");
    for (const title of ["Purchase request", "Purchase order", "Goods received note", "Supplier bill"]) {
      expect(gen).toContain(`title: "${title}"`);
    }
  });
});

// ── Printed-document faults, December 2026 ─────────────────────────────────

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { EagleInfoInvoiceAdapter } from "@/lib/pdf/EagleInfoInvoiceAdapter";
import { EagleInfoQuotationAdapter } from "@/lib/pdf/EagleInfoQuotationAdapter";
import { pdfAttachmentResponse, pdfInline, safePdfFilename } from "@/lib/pdf/pdf-response";
import { breakParts, collectionTerms, methodWords, pageOfPages, tidyText } from "@/lib/pdf/pdf-text";
import { compactListText, compactText, prettyEnum } from "@/lib/pdf/pdf-utils";
import { NO_RECEIPT_MESSAGE, saleHasReceipt, saleReceivedBy } from "@/lib/pdf/receipt-settlement";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const PDF_SOURCES = readdirSync("lib/pdf").filter((f) => /\.tsx?$/.test(f)).map((f) => `lib/pdf/${f}`);
/** Every API route that answers with a PDF. */
const PDF_ROUTES = walk("app/api")
  .filter((f) => f.endsWith("route.ts"))
  .filter((f) => /application\/pdf|pdfAttachmentResponse|renderToBuffer/.test(readFileSync(f, "utf8")));

describe("an empty field prints nothing", () => {
  it("has no N/A placeholder anywhere in the document code", () => {
    for (const file of PDF_SOURCES) {
      expect({ file, has: readFileSync(file, "utf8").includes('"N/A"') }).toEqual({ file, has: false });
    }
  });

  it("returns an empty string for an empty field", () => {
    expect(compactText(null)).toBe("");
    expect(compactListText(undefined)).toBe("");
    expect(prettyEnum("")).toBe("");
    expect(compactText("  HP   EliteBook ")).toBe("HP EliteBook");
  });

  const job = {
    companyName: "Sample Repairs", companyAddressLine1: "", companyAddressLine2: "", companyContacts: "",
    invoiceNumber: "EIS/INV/2026/12/0003", quotationNumber: "EIS/QT/2026/12/0003", dateIssued: "07 Dec 2026", validUntil: "21 Dec 2026",
    repairId: "EIS-4/2025/0005", preparedByName: "Alice", preparedByRole: "OPS",
    clientName: "James Ochieng", clientPhone: "", clientEmail: compactText(null), clientOrganization: compactText(null),
    clientAddress: compactText(null),
    deviceType: "LAPTOP", deviceLabel: "HP EliteBook", serialOrImei: "", accessories: "", physicalCondition: "",
    customerIssue: "", diagnosisSummary: "", scopeOfWork: "", workDone: "", partsReplaced: "",
    repairCost: "UGX 100,000", vatApplicable: false, vatLabel: "VAT", vatAmount: "UGX 0", totalAmountPayable: "UGX 100,000",
    estimatedDuration: "", approvalStatus: "", recommendation: "", notes: "",
    status: "COMPLETED", currency: "UGX", termsText: "", footerText: "", signatureCompanyLabel: "", signatureClientLabel: "",
  };

  it("names the client by name on a job invoice, with no line for an empty field", () => {
    const props = EagleInfoInvoiceAdapter({ ...job, isPaid: false, paymentMade: "UGX 0", balanceDue: "UGX 100,000" }).props;
    expect(props.clientName).toBe("James Ochieng");
    expect(props.clientAttn).toBeNull();
    expect(props.clientPhone).toBeNull();
    expect(props.clientEmail).toBeNull();
    expect(props.clientAddress).toBeNull();
  });

  it("still treats a placeholder typed into the record as empty", () => {
    const props = EagleInfoInvoiceAdapter({ ...job, clientOrganization: "N/A", clientPhone: "-", isPaid: false }).props;
    expect(props.clientName).toBe("James Ochieng");
    expect(props.clientPhone).toBeNull();
  });

  it("names the client by name on a job quotation, and gives them a line to sign", () => {
    const props = EagleInfoQuotationAdapter(job).props;
    expect(props.clientName).toBe("James Ochieng");
    expect(props.clientAttn).toBeNull();
    expect(props.clientEmail).toBeNull();
    expect(props.dueDate).toBeNull();
    expect(props.acceptanceLine).toBe(true);
    expect(readFileSync("lib/pdf/document-renderers.ts", "utf8")).toContain("acceptanceLine: true");
  });

  it("heads the block with the organisation when there is one", () => {
    const props = EagleInfoInvoiceAdapter({ ...job, clientOrganization: "Ochieng & Associates", isPaid: false }).props;
    expect(props.clientName).toBe("Ochieng & Associates");
    expect(props.clientAttn).toBe("James Ochieng");
  });
});

describe("a paid invoice", () => {
  const base = {
    companyName: "Sample Repairs", companyAddressLine1: "", companyAddressLine2: "", companyContacts: "",
    invoiceNumber: "INV-1", dateIssued: "07 Dec 2026", repairId: "J-1", preparedByName: "", preparedByRole: "",
    clientName: "James", clientPhone: "", clientEmail: "", clientOrganization: "",
    deviceType: "", deviceLabel: "Phone", serialOrImei: "", diagnosisSummary: "", workDone: "", partsReplaced: "",
    repairCost: "UGX 100,000", vatApplicable: false, vatLabel: "VAT", vatAmount: "UGX 0", totalAmountPayable: "UGX 100,000",
    status: "", currency: "UGX", termsText: "", footerText: "", signatureCompanyLabel: "", signatureClientLabel: "",
  };

  it("is marked Paid on its own, never in the due-date row", () => {
    const paid = EagleInfoInvoiceAdapter({ ...base, isPaid: true, paymentMade: "UGX 100,000", balanceDue: "UGX 0" }).props;
    expect(paid.paidStamp).toBe("Paid");
    expect(paid.dueDate).toBeNull();
    const paidWithDate = EagleInfoInvoiceAdapter({ ...base, isPaid: true, dueDate: "21 Dec 2026" }).props;
    expect(paidWithDate.dueDate).toBe("21 Dec 2026");
    expect(EagleInfoInvoiceAdapter({ ...base, isPaid: false }).props.paidStamp).toBeNull();
  });

  it("prints a due date only when one was set on the invoice", () => {
    const gen = readFileSync("lib/pdf/generate-invoice.ts", "utf8");
    expect(gen).toContain("dueDate: invoiceRecord?.dueDate ? formatEATDocDate(invoiceRecord.dueDate) : null");
  });

  it("shows amount paid and balance once anything is paid, on both invoice designs", () => {
    const part = EagleInfoInvoiceAdapter({ ...base, isPaid: false, paymentMade: "UGX 40,000", balanceDue: "UGX 60,000" }).props;
    expect(part.paymentMade).toBe("UGX 40,000");
    expect(part.balanceDue).toBe("UGX 60,000");
    expect(EagleInfoInvoiceAdapter({ ...base, isPaid: false, paymentMade: "UGX 0", balanceDue: "UGX 100,000" }).props.paymentMade).toBeNull();
    const itemized = readFileSync("lib/pdf/InvoiceDocumentItemized.tsx", "utf8");
    expect(itemized).toContain("Amount paid");
    expect(itemized).toContain("Balance due");
    // The customer's notes, never the job's technician notes.
    expect(itemized).not.toContain("props.notes ||");
  });
});

describe("every PDF route", () => {
  it("finds the routes", () => {
    expect(PDF_ROUTES.length).toBeGreaterThanOrEqual(15);
  });

  it("answers with a name a response header can hold, whatever the person is called", () => {
    for (const name of ["O\u2019Brien", "\u1ecclu\u014ba", "Zo\u00eb"]) {
      const header = pdfAttachmentResponse(Buffer.from("%PDF"), `payslip-${name}.pdf`).headers.get("content-disposition");
      expect(header).toMatch(/^inline; filename="payslip-[\x20-\x7e]+\.pdf"$/);
    }
  });

  it("builds its file name through safePdfFilename", () => {
    // pdfAttachmentResponse makes the name safe itself; a route that writes
    // its own header must call safePdfFilename.
    expect(readFileSync("lib/pdf/pdf-response.ts", "utf8")).toContain("const filename = safePdfFilename(name);");
    for (const file of PDF_ROUTES) {
      const src = readFileSync(file, "utf8");
      expect({ file, safe: /pdfAttachmentResponse\(|safePdfFilename\(/.test(src) }).toEqual({ file, safe: true });
    }
  });

  it("sends no slash in a file name", async () => {
    expect(safePdfFilename("job-card-EIS-4/2025/0005.pdf")).toBe("job-card-EIS-4-2025-0005.pdf");
    const res = pdfAttachmentResponse(new Uint8Array([1]), "receipt-EIS/SAL/2026/12/0009.pdf");
    expect(res.headers.get("content-disposition")).toBe('inline; filename="receipt-EIS-SAL-2026-12-0009.pdf"');
    for (const file of ["lib/pdf/generate-invoice.ts", "lib/pdf/generate-quotation.ts", "lib/pdf/generate-job-card.ts", "lib/pdf/generate-statement.ts"]) {
      expect(readFileSync(file, "utf8")).toContain("filename: safePdfFilename(");
    }
  });

  it("opens inline unless asked to download, by the one rule", () => {
    expect(pdfInline(new URLSearchParams(""))).toBe(true);
    expect(pdfInline(new URLSearchParams("inline=1"))).toBe(true);
    expect(pdfInline(new URLSearchParams("download=1"))).toBe(false);
    expect(pdfInline(new URLSearchParams("inline=0"))).toBe(false);
    for (const file of PDF_ROUTES) {
      const src = readFileSync(file, "utf8");
      expect({ file, rule: src.includes("pdfInline(") }).toEqual({ file, rule: true });
      expect({ file, own: /searchParams\.get\("inline"\)/.test(src) }).toEqual({ file, own: false });
    }
  });
});

describe("a sale receipt", () => {
  it("is refused for a sale with no items or nothing paid", () => {
    expect(saleHasReceipt({ paidAmount: 0, items: [], payments: [] })).toBe(false);
    expect(saleHasReceipt({ paidAmount: 0, items: [{}], payments: [] })).toBe(false);
    expect(saleHasReceipt({ paidAmount: 5000, items: [], payments: [{}] })).toBe(false);
    expect(saleHasReceipt({ paidAmount: 5000, items: [{}], payments: [{}] })).toBe(true);
    // Paid, then refunded in full: the payment was still received.
    expect(saleHasReceipt({ paidAmount: 0, items: [{}], payments: [{}] })).toBe(true);
    expect(NO_RECEIPT_MESSAGE).toBe("This sale has no payment to print a receipt for.");

    // The route answers with what the shared renderer returns (lib/pdf/render-sale-receipt.ts).
    const route = readFileSync("lib/pdf/render-sale-receipt.ts", "utf8");
    expect(route).toContain("if (!saleHasReceipt(sale)) {");
    expect(route).toContain("return { ok: false, status: 409, error: NO_RECEIPT_MESSAGE };");
    expect(readFileSync("app/api/sales/[id]/receipt/route.ts", "utf8")).toContain("NextResponse.json({ error: result.error }, { status: result.status })");
    expect(route.indexOf("saleHasReceipt(sale)")).toBeLessThan(route.indexOf("renderToBuffer("));
  });

  it("is not offered where it would be refused", () => {
    expect(readFileSync("app/(app)/pos/page.tsx", "utf8")).toContain("{s._count.payments > 0 ? <MenuActionLink href={`/api/sales/${s.id}/receipt?download=1`}");
    const detail = readFileSync("app/(app)/pos/[id]/page.tsx", "utf8");
    expect(detail).toContain("const hasReceipt = sale.items.length > 0 && sale.payments.length > 0;");
    expect(detail).toContain("{hasReceipt ? <>");
  });

  it("says who received the money, and prints the method in words", () => {
    expect(saleReceivedBy({ payments: [{ createdBy: { name: "Alice" } }, { createdBy: { name: "Alice" } }], createdBy: { name: "Bob" } })).toBe("Alice");
    expect(saleReceivedBy({ payments: [{ createdBy: null }], createdBy: { name: "Bob" } })).toBe("Bob");
    expect(saleReceivedBy({ payments: [] })).toBe("");
    expect(methodWords("MOBILE_MONEY")).toBe("Mobile money");
    for (const file of ["", "Thermal", "Itemized"]) {
      const src = readFileSync(`lib/pdf/SaleReceiptDocument${file}.tsx`, "utf8");
      expect(src).toContain("saleReceivedBy(sale)");
      expect(src).not.toContain('method.replaceAll("_", " ")');
    }
    expect(readFileSync("lib/pdf/PaymentReceiptDocument.tsx", "utf8")).toContain('{ label: "For", value: forLabel }');
    expect(readFileSync("lib/pdf/SaleReceiptDocumentThermal.tsx", "utf8")).toContain("VAT{branding?.vatRatePercent ? ` (${branding.vatRatePercent}%)` : \"\"}");
  });
});

describe("printed text", () => {
  it("collapses repeated spaces", () => {
    expect(tidyText("USB-C  Fast   Charger ")).toBe("USB-C Fast Charger");
    expect(tidyText("line  one\n  line two")).toBe("line one\nline two");
    expect(tidyText(null)).toBe("");
  });

  it("lets an overlong reference wrap at its separators, and leaves a document number whole", () => {
    expect(breakParts("Source: EIS/INV/2026/12/0003")).toEqual(["Source: EIS/INV/2026/12/0003"]);
    expect(breakParts("EIS/INV/2026/12/0003-EIS/SAL/2026/12/0009")).toEqual(["EIS/", "INV/", "2026/", "12/", "0003-", "EIS/", "SAL/", "2026/", "12/", "0009"]);
    expect(breakParts("See https://care.example.com/status/EIS-4/2025/0005 now").join("")).toBe("See https://care.example.com/status/EIS-4/2025/0005 now");
    expect(breakParts("")).toEqual([]);
  });

  it("numbers pages only on a document of more than one", () => {
    expect(pageOfPages(1, 1)).toBe("");
    expect(pageOfPages(2, 3)).toBe("Page 2 of 3");
    for (const file of ["InvoiceDocumentItemized", "QuotationDocumentTechnical", "SaleReceiptDocumentItemized"]) {
      expect(readFileSync(`lib/pdf/${file}.tsx`, "utf8")).toContain("<PageNumberLine");
    }
    for (const file of ["EagleInfoDocument", "house", "SaleReceiptDocumentThermal"]) {
      expect(readFileSync(`lib/pdf/${file}.tsx`, "utf8")).toContain("pageOfPages(pageNumber, totalPages)");
    }
  });
});

describe("the job card", () => {
  const card = readFileSync("lib/pdf/EagleInfoJobCardDocument.tsx", "utf8");
  const gen = readFileSync("lib/pdf/generate-job-card.ts", "utf8");

  it("ends on the business's footer line, below the signatures", () => {
    expect(card.indexOf("props.signatureClientLabel ||")).toBeGreaterThan(0);
    expect(card.indexOf("{tidyText(props.footerText)}")).toBeGreaterThan(card.indexOf("props.signatureClientLabel ||"));
  });

  it("carries collection terms, a screen-lock line and the tracking link", () => {
    expect(card).toContain("Collection terms");
    expect(card).toContain("Screen lock (if shared):");
    expect(card).toContain("Follow this repair online:");
    expect(collectionTerms(null)).toEqual([
      "Bring this card when you collect the device.",
      "Devices not collected after notice may attract storage fees.",
    ]);
    expect(collectionTerms("All repairs are final.\nDevices must be collected within 30 days.\nStorage is charged after that.")).toEqual([
      "Devices must be collected within 30 days.",
      "Storage is charged after that.",
    ]);
    expect(collectionTerms("All repairs are final.")).toHaveLength(2);
  });

  it("reads and prints a price only for someone who may see one", () => {
    expect(gen).toContain('const showPrices = staffRole !== "TECHNICIAN_EXTERNAL"');
    expect(gen).toContain("...(showPrices ? { clientBill: true } : {}),");
    expect(readFileSync("app/api/jobs/[id]/job-card/route.ts", "utf8")).toContain("showPrices: can.viewApprovedCost(permissionUser)");
  });
});

describe("the delivery note and the statement", () => {
  it("addresses the delivery note to the source document's client", () => {
    const renderers = readFileSync("lib/pdf/document-renderers.ts", "utf8");
    expect(renderers).toContain("const client = note.invoice?.job?.client ?? note.invoice?.client ?? note.sale?.client ?? null;");
    expect(renderers).toContain("clientPhone: client?.phone ?? null,");
    expect(renderers).toContain("orderReference: note.invoice?.poNumber ?? null,");
    expect(renderers).not.toContain('clientDisplayName(note.invoice?.job?.client ?? note.invoice?.client ?? note.sale?.client, "-")');
  });

  it("lists payments on a statement and prints how to pay", () => {
    const gen = readFileSync("lib/pdf/generate-statement.ts", "utf8");
    expect(gen).toContain("...CASH_IN_PAYMENT,");
    expect(gen).toContain("{ invoice: { orgId, clientId, status: { not: \"VOID\" }, ...(branchId ? { branchId } : {}) } },");
    expect(gen).toContain("paymentInstructions: branding.paymentInstructions || null,");
    const doc = readFileSync("lib/pdf/StatementDocument.tsx", "utf8");
    expect(doc).toContain("Payments received");
    expect(doc).toContain("Payment details");
  });
});
