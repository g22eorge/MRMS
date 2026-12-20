import { describe, it, expect } from "bun:test";
import { tradeTemplate } from "../../lib/trades/templates";
import { clientStageSteps, clientStatusLabel, clientWordsFor } from "../../lib/trades/client-words";

const tailor = tradeTemplate("tailoring");
const repair = tradeTemplate("repair");

describe("what a client reads about their job", () => {
  it("keeps repair's own words", () => {
    expect(clientWordsFor(repair)).toEqual({ item: "device", items: "devices", work: "repair" });
    expect(clientStatusLabel(null, { status: "READY_FOR_PICKUP" })).toBe("Ready for collection");
  });

  it("speaks of a trade's item and of the job", () => {
    expect(clientWordsFor(tailor)).toEqual({ item: "garment", items: "garments", work: "job" });
  });

  it("names the job's stage in the client's words", () => {
    expect(clientStatusLabel(tailor.stages, { status: "IN_REPAIR", stageKey: "fitting" })).toBe("Ready for your fitting");
    // No stage saved: the first stage on the job's status.
    expect(clientStatusLabel(tailor.stages, { status: "IN_REPAIR", stageKey: null })).toBe("In progress");
  });

  it("says a cancelled job is closed, whatever its stage", () => {
    expect(clientStatusLabel(tailor.stages, { status: "CLOSED", stageKey: "sewing" })).not.toBe("In progress");
  });

  it("shows neighbouring stages that read the same once", () => {
    const { steps, index } = clientStageSteps(tailor.stages!, { status: "IN_REPAIR", stageKey: "sewing" });
    expect(steps.map((s) => s.label)).toEqual([
      "Order received",
      "In progress",
      "Ready for your fitting",
      "Final touches",
      "Ready for collection",
      "Collected",
    ]);
    expect(steps[index].label).toBe("In progress");
  });
});
