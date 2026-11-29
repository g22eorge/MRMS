import { describe, expect, it } from "bun:test";

import { renderLpoHtml, type LpoInput } from "@/lib/procurement/lpo-document";

const base: LpoInput = {
  company: { name: "Eagle Info Solutions", addressLines: ["Nalubega Complex", ""], phone: "+256772 006 344", email: "info@example.test", taxId: "" },
  number: "PO-EM5XWX",
  status: "ORDERED",
  currency: "UGX",
  lpoDate: new Date("2026-09-19T08:00:00Z"),
  deliveryDate: null,
  requisitionRefs: ["PR-0004"],
  supplier: { name: "WeTech", contactName: "Agie", email: null, phone: "+256700000000", address: null },
  lines: [{ description: "HP EliteBook 830 G6", quantity: 2, rate: 1_250_000 }],
  notes: null,
};

describe("Local Purchase Order", () => {
  it("prints the order in the house layout", () => {
    const html = renderLpoHtml(base);
    expect(html).toContain("LOCAL PURCHASE ORDER");
    expect(html).toContain("#PO-EM5XWX");
    expect(html).toContain("UGX 2,500,000");
    expect(html).toContain("Ugandan Shillings Two Million Five Hundred Thousand Only");
    expect(html).toContain("PR-0004");
    expect(html).toContain("19 Sep");
    for (const head of ["PREPARED BY", "CHECKED / AUTHORISED BY", "SUPPLIER ACCEPTANCE", "TERMS &amp; CONDITIONS"]) {
      expect(html).toContain(head);
    }
  });

  it("leaves a line to write on where the app has no value, and invents none", () => {
    const html = renderLpoHtml(base);
    expect(html).toContain('<span class="k">Supplier TIN:</span> <span class="blank"></span>');
    expect(html).toContain('<span class="k">Payment Terms:</span> <span class="blank"></span>');
    expect(html).toContain('<span class="k">Required Delivery Date:</span> <span class="blank"></span>');
    expect(html).not.toContain("TIN:</b>");
  });

  it("keeps five rows on a short order, and grows past five", () => {
    const short = renderLpoHtml(base);
    expect(short.match(/<tr class="empty">/g)?.length).toBe(4);
    const long = renderLpoHtml({ ...base, lines: Array.from({ length: 7 }, (_, i) => ({ description: `Item ${i}`, quantity: 1, rate: 10 })) });
    expect(long.match(/<tr class="empty">/g)).toBeNull();
    expect(long).toContain(">7</td>");
  });

  it("marks a draft so it is not sent as an issued order", () => {
    expect(renderLpoHtml({ ...base, status: "DRAFT" })).toContain("Draft: not yet issued");
    expect(renderLpoHtml(base)).not.toContain('class="banner"');
  });

  it("escapes what people typed", () => {
    const html = renderLpoHtml({ ...base, supplier: { ...base.supplier, name: "<script>x</script>" }, notes: "a & b" });
    expect(html).not.toContain("<script>x</script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("a &amp; b");
  });
});
