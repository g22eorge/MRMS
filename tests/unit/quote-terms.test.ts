import { describe, expect, it } from "vitest";

import { defaultBranding } from "@/lib/document-branding";
import {
  TERMS_MIXED,
  TERMS_REPAIR,
  TERMS_SALE,
  isShippedDefaultTerms,
  isTermsHeading,
  pickDocumentTerms,
  pickQuoteTerms,
  invoiceTerms,
  legalName,
  quotationTerms,
  receiptTerms,
} from "@/lib/quote-terms";

// The repair-only block the app originally shipped. Orgs created before the
// wording changed still carry this exact string, and must keep being treated
// as un-customised.
const LEGACY_DEFAULT =
  "Quotation valid for 30 days from date issued.\nRepair work begins only after approval is recorded.\nParts availability may affect final timeline.\nHidden pre-existing faults may affect final outcome.\nUncollected devices may attract storage fees after notice.";

describe("isShippedDefaultTerms", () => {
  it("recognises the current shipped default", () => {
    expect(isShippedDefaultTerms(defaultBranding.termsText)).toBe(true);
  });

  it("still recognises the original repair-only default", () => {
    expect(isShippedDefaultTerms(LEGACY_DEFAULT)).toBe(true);
  });

  it("treats blank as un-customised", () => {
    expect(isShippedDefaultTerms("")).toBe(true);
    expect(isShippedDefaultTerms("   ")).toBe(true);
    expect(isShippedDefaultTerms(null)).toBe(true);
  });

  it("treats anything the owner wrote as customised", () => {
    expect(isShippedDefaultTerms("Payment on collection.")).toBe(false);
  });
});

describe("pickDocumentTerms", () => {
  it("gives a sales document sales terms, not repair terms", () => {
    const terms = pickDocumentTerms(LEGACY_DEFAULT, "SALE");
    expect(terms).toBe(TERMS_SALE);
    expect(terms).not.toMatch(/repair/i);
    expect(terms).not.toMatch(/storage fees/i);
  });

  it("gives a repair document repair terms", () => {
    expect(pickDocumentTerms(LEGACY_DEFAULT, "REPAIR")).toBe(TERMS_REPAIR);
  });

  it("names both trades when the document could be either", () => {
    const terms = pickDocumentTerms(LEGACY_DEFAULT, "MIXED");
    expect(terms).toBe(TERMS_MIXED);
    expect(terms).toMatch(/supply equipment/i);
    expect(terms).toMatch(/repairs/i);
  });

  it("never overrides terms the owner wrote", () => {
    const own = "Payment on collection. No exceptions.";
    for (const kind of ["REPAIR", "SALE", "MIXED"] as const) {
      expect(pickDocumentTerms(own, kind)).toBe(own);
    }
  });

  it("trims stored terms rather than printing stray whitespace", () => {
    expect(pickDocumentTerms("  Payment on collection.  ", "SALE")).toBe("Payment on collection.");
  });
});

describe("quotationTerms", () => {
  // Only the trade the quotation is for (owner, 2026-12-17, design review AI2b).
  it("carries only the terms of the trade it quotes", () => {
    const repair = quotationTerms(LEGACY_DEFAULT, "REPAIR");
    expect(repair).toContain("Repairs:");
    expect(repair).toContain("A repair starts only after you approve the quoted price.");
    expect(repair).not.toContain("Goods:");
    const sale = quotationTerms(LEGACY_DEFAULT, "SALE");
    expect(sale).toContain("Goods:");
    expect(sale).toContain("Goods carry the manufacturer's warranty only, where applicable.");
    expect(sale).not.toContain("Repairs:");
    expect(sale).not.toContain("repair");
  });

  it("opens with what accepting the quotation means for that trade", () => {
    const sale = quotationTerms(LEGACY_DEFAULT, "SALE").split("\n");
    const repair = quotationTerms(LEGACY_DEFAULT, "REPAIR").split("\n");
    expect(sale[0]).toBe("This quotation:");
    expect(sale).toContain("Goods are ordered only once you accept it.");
    expect(repair).toContain("Work starts only once you accept it.");
  });

  it("prints owner-written terms as one block, never split into sections", () => {
    const own = "Payment on collection. No exceptions.";
    expect(quotationTerms(own, "SALE")).toBe(own);
    expect(quotationTerms(own, "REPAIR")).toBe(own);
  });

  it("marks only the headings as headings", () => {
    const lines = quotationTerms(LEGACY_DEFAULT, "SALE").split("\n");
    expect(lines.filter(isTermsHeading)).toEqual(["This quotation:", "Goods:", "Payment and ownership:"]);
  });

  it("states the validity the business set, and who owns the goods until paid", () => {
    const terms = quotationTerms(LEGACY_DEFAULT, "REPAIR", { companyName: "Eagle Info Solutions", companyTagline: "SMC LIMITED", validityDays: 14 });
    expect(terms).toContain("It is valid for 14 days from the date of issue.");
    expect(terms).toContain("remain the property of Eagle Info Solutions SMC Limited until paid for in full.");
  });
});

describe("the default is recognised however it was saved", () => {
  it("matches the original block stored on one line", () => {
    expect(isShippedDefaultTerms(LEGACY_DEFAULT.replace(/\n/g, " "))).toBe(true);
    expect(isShippedDefaultTerms(`  ${LEGACY_DEFAULT.replace(/\n/g, "\r\n")}  `)).toBe(true);
    expect(isShippedDefaultTerms("Payment on collection.")).toBe(false);
  });
});

describe("invoiceTerms", () => {
  const ctx = { companyName: "Eagle Info Solutions", companyTagline: "SMC LIMITED" };

  it("covers payment and ownership, never the quotation wording", () => {
    const terms = invoiceTerms(LEGACY_DEFAULT, "SALE", ctx);
    expect(terms).toContain("Payment:");
    expect(terms).toContain("quote the invoice number as the reference");
    expect(terms).toContain("Goods and fitted parts remain the property of Eagle Info Solutions SMC Limited until this invoice is paid in full.");
    expect(terms).not.toContain("Quotation valid");
  });

  it("carries only the trade the invoice is for", () => {
    expect(invoiceTerms(LEGACY_DEFAULT, "REPAIR", ctx)).not.toContain("Goods:");
    expect(invoiceTerms(LEGACY_DEFAULT, "SALE", ctx)).not.toContain("Repairs:");
  });

  it("prints owner-written terms unchanged", () => {
    expect(invoiceTerms("Our own terms.", "SALE", ctx)).toBe("Our own terms.");
  });
});

describe("receiptTerms", () => {
  it("mentions ownership only while a balance is owed", () => {
    const ctx = { companyName: "Example Shop" };
    expect(receiptTerms(LEGACY_DEFAULT, "SALE", { ...ctx, hasBalance: true })).toContain("until the balance is paid in full");
    expect(receiptTerms(LEGACY_DEFAULT, "SALE", ctx)).not.toContain("remain the property");
  });
});

describe("legalName", () => {
  it("completes the name from a legal tagline, and leaves a plain tagline alone", () => {
    expect(legalName({ companyName: "Eagle Info Solutions", companyTagline: "SMC LIMITED" })).toBe("Eagle Info Solutions SMC Limited");
    expect(legalName({ companyName: "A&H Traders", companyTagline: "Quality you can trust" })).toBe("A&H Traders");
    expect(legalName({ companyName: "Acme Ltd", companyTagline: "SMC LIMITED" })).toBe("Acme Ltd");
    expect(legalName({})).toBe("the seller");
  });
});

describe("pickQuoteTerms", () => {
  it("still maps the repair flag onto the quotation terms", () => {
    expect(pickQuoteTerms(LEGACY_DEFAULT, true)).toBe(quotationTerms(LEGACY_DEFAULT, "REPAIR"));
    expect(pickQuoteTerms(LEGACY_DEFAULT, false)).toBe(quotationTerms(LEGACY_DEFAULT, "SALE"));
  });
});

describe("terms for a trade other than repair", () => {
  const printer = { companyName: "Eagle Printery", trade: { warranty: false, collects: true } };

  it("speaks of goods, not fitted parts, in who owns them", () => {
    for (const terms of [
      invoiceTerms(LEGACY_DEFAULT, "REPAIR", printer),
      quotationTerms(LEGACY_DEFAULT, "SALE", printer),
      receiptTerms(LEGACY_DEFAULT, "REPAIR", { ...printer, hasBalance: true }),
    ]) {
      expect(terms).not.toContain("fitted parts");
      expect(terms).toContain("Goods remain the property of Eagle Printery");
    }
  });

  it("promises no warranty where the trade gives none", () => {
    for (const terms of [
      quotationTerms(LEGACY_DEFAULT, "SALE", printer),
      invoiceTerms(LEGACY_DEFAULT, "SALE", printer),
      receiptTerms(LEGACY_DEFAULT, "SALE", printer),
    ]) {
      expect(terms).not.toMatch(/warranty/i);
    }
    expect(invoiceTerms(LEGACY_DEFAULT, "SALE", printer)).toContain("Goods are not returnable except by prior agreement.");
  });

  it("keeps the warranty for a trade that gives one", () => {
    const installer = { companyName: "Sun Fit", trade: { warranty: true, collects: false } };
    expect(quotationTerms(LEGACY_DEFAULT, "SALE", installer)).toContain("manufacturer's warranty");
  });
});
