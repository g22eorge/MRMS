import { describe, it, expect } from "bun:test";
import { tradeTemplate } from "../../lib/trades/templates";
import { answersKeptOnClient, cleanIntakeAnswers, intakeAnswerRows, missingIntakeAnswer, prefillKeptAnswers } from "../../lib/trades/intake";

const garage = tradeTemplate("garage");
const tailor = tradeTemplate("tailoring");

describe("trade intake answers", () => {
  it("keep only the trade's own questions, trimmed, without empty ones", () => {
    expect(cleanIntakeAnswers(garage, { plate: "  UAX 123B ", make: "", hacked: "x", year: 7 as unknown as string })).toEqual({
      plate: "UAX 123B",
    });
  });

  it("name the first required question left empty", () => {
    expect(missingIntakeAnswer(garage, {})).toBe("Plate number is required.");
    expect(missingIntakeAnswer(garage, { plate: "UAX 123B" })).toBeNull();
  });

  it("keep a tailor's measurements on the client, not the occasion", () => {
    const answers = cleanIntakeAnswers(tailor, { garment: "Suit", chest: "102", occasionDate: "2027-01-09" });
    expect(answersKeptOnClient(tailor, answers)).toEqual({ chest: "102" });
  });

  it("ask nothing of repair, which keeps its device form", () => {
    const repair = tradeTemplate("repair");
    expect(cleanIntakeAnswers(repair, { plate: "x" })).toEqual({});
    expect(missingIntakeAnswer(repair, {})).toBeNull();
  });

  it("name an identifier field that the trade asks", () => {
    for (const t of [garage, tradeTemplate("appliance"), tradeTemplate("equipment")]) {
      expect(t.intakeFields!.some((f) => f.key === t.identifierField)).toBe(true);
    }
  });

  it("fill a returning client's measurements only where nothing was typed", () => {
    const out = prefillKeptAnswers(tailor.intakeFields, { chest: "98", garment: "Suit" }, { chest: "96", waist: "84", occasionDate: "2027-01-02" });
    expect(out).toEqual({ chest: "98", garment: "Suit", waist: "84" });
  });

  it("ignore saved answers that are not a record", () => {
    expect(prefillKeptAnswers(tailor.intakeFields, {}, null)).toEqual({});
    expect(prefillKeptAnswers(tailor.intakeFields, {}, ["96"])).toEqual({});
  });

  it("list a job's answers in question order, with removed questions last", () => {
    const rows = intakeAnswerRows(garage.intakeFields, { make: "Toyota", plate: "UAX 123B", old: "kept", empty: "  " });
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ["Plate number", "UAX 123B"],
      ["Make", "Toyota"],
      ["old", "kept"],
    ]);
  });
});

