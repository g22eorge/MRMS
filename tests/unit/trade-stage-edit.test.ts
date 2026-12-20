import { describe, it, expect } from "bun:test";
import { stagesFromForm, type StageFormRow } from "../../lib/trades/stage-edit";
import { stageListProblems } from "../../lib/trades/stage-rules";

const row = (r: Partial<StageFormRow>): StageFormRow => ({ key: "", label: "", clientLabel: "", phase: "IN_REPAIR", position: 0, remove: false, ...r });

describe("a business's own stages from the Settings form", () => {
  it("keeps the order given, drops removed and empty rows, and keeps codes", () => {
    const stages = stagesFromForm([
      row({ key: "measured", label: "Measured", phase: "RECEIVED", position: 1 }),
      row({ key: "sewing", label: "Sewing", position: 3 }),
      row({ key: "cutting", label: "Cutting", position: 2 }),
      row({ key: "fitting", label: "Fitting", position: 4, remove: true }),
      row({ label: "", position: 5 }),
      row({ key: "collected", label: "Collected", phase: "COMPLETED", position: 9 }),
    ]);
    expect(stages.map((s) => s.key)).toEqual(["measured", "cutting", "sewing", "collected"]);
    expect(stageListProblems(stages)).toEqual([]);
  });

  it("makes a code for a new stage from its name, never one in use", () => {
    const stages = stagesFromForm([
      row({ key: "embroidery", label: "Embroidery", position: 1 }),
      row({ label: "Embroidery!", position: 2 }),
      row({ label: "Hand finish", position: 3 }),
    ]);
    expect(stages.map((s) => s.key)).toEqual(["embroidery", "embroidery_2", "hand_finish"]);
  });

  it("uses the stage name for the client when no client words are given", () => {
    expect(stagesFromForm([row({ label: "Pressing" })])[0].clientLabel).toBe("Pressing");
  });

  it("lets the rules refuse a list that does not start and end properly", () => {
    const stages = stagesFromForm([row({ label: "Sewing" }), row({ label: "Done", phase: "COMPLETED", position: 1 })]);
    expect(stageListProblems(stages)).toContain("firstNotStart");
  });
});
