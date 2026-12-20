import { describe, it, expect } from "bun:test";
import { quickStageMoveFor } from "../../lib/jobs/quick-status";
import { tradeTemplate } from "../../lib/trades/templates";

const tailor = tradeTemplate("tailoring").stages!;
const admin = { role: "ADMIN" as const };

describe("the job list's next stage", () => {
  it("offers the next stage when the status stays the same", () => {
    const move = quickStageMoveFor(tailor, { status: "IN_REPAIR", stageKey: "cutting" }, admin);
    expect(move).toMatchObject({ from: "IN_REPAIR", to: "IN_REPAIR", toStage: "sewing", label: "Move to Sewing" });
  });

  it("offers marking ready, as the repair list does", () => {
    const move = quickStageMoveFor(tailor, { status: "IN_REPAIR", stageKey: "adjustments" }, admin);
    expect(move).toMatchObject({ to: "READY_FOR_PICKUP", toStage: "ready" });
  });

  it("leaves a move the repair list would not offer to the job page", () => {
    // Measured to cutting changes the status from received to working.
    expect(quickStageMoveFor(tailor, { status: "RECEIVED", stageKey: "measured" }, admin)).toBeNull();
  });

  it("asks for payment before handing over", () => {
    const ready = { status: "READY_FOR_PICKUP" as const, stageKey: "ready" };
    expect(quickStageMoveFor(tailor, { ...ready, clientBill: 50000, clientOwed: 50000 }, admin)).toBeNull();
    expect(quickStageMoveFor(tailor, { ...ready, clientBill: 50000, clientOwed: 0 }, admin)).toMatchObject({ toStage: "collected" });
  });

  it("offers nothing to an outside technician", () => {
    expect(quickStageMoveFor(tailor, { status: "IN_REPAIR", stageKey: "cutting" }, { role: "TECHNICIAN_EXTERNAL" })).toBeNull();
  });
});
