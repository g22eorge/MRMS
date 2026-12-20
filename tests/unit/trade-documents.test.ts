import { describe, expect, it } from "bun:test";

import { jobServiceDescription } from "../../lib/commercial/job-invoice-lines";
import { invoiceTerms, quotationTerms, receiptTerms } from "../../lib/quote-terms";
import { collectionTerms } from "../../lib/pdf/pdf-text";
import { intakeFieldsFromForm, readIntakeFields } from "../../lib/trades/intake-edit";
import { stageForStatus } from "../../lib/trades/stage-moves";
import { tradeTemplate } from "../../lib/trades/templates";

describe("documents in a trade's words", () => {
  it("names the work on the invoice line", () => {
    expect(jobServiceDescription({ id: "j", brand: "Garment", model: "Suit" }, "Tailoring")).toBe("Tailoring, Suit");
    expect(jobServiceDescription({ id: "j", brand: "Samsung", model: "A12" })).toBe("Repair — Samsung A12");
  });

  it("keeps devices and repairs out of a trade's terms, and warranty where it gives none", () => {
    const trade = { warranty: false };
    for (const text of [quotationTerms(null, "REPAIR", { trade }), invoiceTerms(null, "REPAIR", { trade }), receiptTerms(null, "REPAIR", { trade })]) {
      expect(text.toLowerCase()).not.toMatch(/device|repair|warranty/);
    }
    expect(quotationTerms(null, "REPAIR")).toContain("repair");
  });

  it("prints collection terms in the trade's item, and none where jobs carry no item", () => {
    expect(collectionTerms(null, { item: "garment", items: "garments" })[0]).toBe("Bring this card when you collect your garment.");
    expect(collectionTerms(null, null)).toEqual([]);
    expect(collectionTerms(null)[0]).toContain("device");
  });
});

describe("a move by status keeps the job on a stage", () => {
  const stages = tradeTemplate("installer").stages!;
  it("lands on the next stage of that status, and on the finishing stage when delivered", () => {
    expect(stageForStatus(stages, { stageKey: "approval", status: "AWAITING_APPROVAL" }, "IN_REPAIR")?.key).toBe("installation");
    expect(stageForStatus(stages, { stageKey: "testing", status: "IN_REPAIR" }, "DELIVERED")?.key).toBe("handed_over");
    expect(stageForStatus(stages, { stageKey: "testing", status: "IN_REPAIR" }, "IN_REPAIR")?.key).toBe("testing");
  });
});

describe("a custom trade's own intake questions", () => {
  it("cleans the form, keeps the first question required, and reads them back", () => {
    const fields = intakeFieldsFromForm([
      { label: "  Shoe type ", type: "yesno", required: false, keep: false },
      { label: "", type: "text", required: true, keep: false },
      { label: "Size", type: "number", required: true, keep: true },
      { label: "Size", type: "bogus", required: false, keep: false },
    ]);
    expect(fields.map((f) => [f.key, f.label, f.type, f.required])).toEqual([
      ["shoeType", "Shoe type", "text", true],
      ["size", "Size", "number", true],
      ["size2", "Size", "text", false],
    ]);
    expect(fields[1].keepOnClient).toBe(true);
    expect(readIntakeFields(JSON.parse(JSON.stringify(fields)))).toEqual(fields);
    expect(readIntakeFields([{ key: 1 }])).toBeNull();
  });
});
