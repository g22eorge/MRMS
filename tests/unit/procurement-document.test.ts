import { describe, expect, it } from "bun:test";

import { renderProcurementHtml, type ProcurementDoc } from "@/lib/procurement/procurement-document";

const doc: ProcurementDoc = {
  company: { name: "Example Shop", addressLines: ["Plot 1"], phone: "0700", email: "a@example.test", taxId: "" },
  title: "GOODS RECEIVED NOTE",
  number: "GRN-1",
  headline: { label: "VALUE RECEIVED", value: "UGX 85,000" },
  panels: [{ heading: "SUPPLIER", fields: [["Supplier / Company", "WeTech"]] }, { heading: "RECEIPT DETAILS", fields: [["Date Received", ""]] }],
  currency: "UGX",
  lines: [{ description: "3pin plug", quantity: 5, rate: 17000, amount: 85000 }],
  totals: [{ label: "TOTAL VALUE RECEIVED", value: "UGX 85,000", grand: true }],
  wordsAmount: 85000,
  signatures: ["RECEIVED BY", "CHECKED BY"],
  footerLabel: "Goods Received Note",
};

describe("shared procurement layout", () => {
  it("prints the letterhead, headline, lines and totals", () => {
    const html = renderProcurementHtml(doc);
    expect(html).toContain("GOODS RECEIVED NOTE");
    expect(html).toContain("#GRN-1");
    expect(html).toContain("VALUE RECEIVED");
    expect(html).toContain("85,000");
    expect(html).toContain("Ugandan Shillings Eighty-Five Thousand Only");
  });

  it("sizes the signature row to the boxes it has", () => {
    expect(renderProcurementHtml(doc)).toContain('style="--boxes:2"');
  });

  it("leaves a line to write on for an empty field", () => {
    expect(renderProcurementHtml(doc)).toContain('<span class="k">Date Received:</span> <span class="blank"></span>');
  });

  it("has a TAX column only when asked", () => {
    expect(renderProcurementHtml(doc)).not.toContain(">TAX<");
    expect(renderProcurementHtml({ ...doc, taxColumn: true })).toContain(">TAX<");
  });
});
