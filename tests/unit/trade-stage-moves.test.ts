import { describe, it, expect } from "bun:test";
import { tradeTemplate } from "../../lib/trades/templates";
import { checkStageMove, currentStage, mayCancel, nextStages, primaryNextStage } from "../../lib/trades/stage-moves";

const tailor = tradeTemplate("tailoring").stages!;
const printing = tradeTemplate("printing").stages!;
const admin = { role: "ADMIN" as const };
const tech = { role: "TECHNICIAN_INTERNAL" as const };
const external = { role: "TECHNICIAN_EXTERNAL" as const };
const frontDesk = { role: "FRONT_DESK" as const };

describe("a job's stage", () => {
  it("is the stage it names", () => {
    expect(currentStage(tailor, { stageKey: "sewing", status: "IN_REPAIR" })?.key).toBe("sewing");
  });

  it("falls back to the first stage on its status when it names none", () => {
    expect(currentStage(tailor, { stageKey: null, status: "IN_REPAIR" })?.key).toBe("cutting");
    expect(currentStage(tailor, { stageKey: null, status: "RECEIVED" })?.key).toBe("measured");
  });
});

describe("moving through stages", () => {
  it("offers the next stage first, then the earlier ones", () => {
    const moves = nextStages(tailor, { stageKey: "sewing", status: "IN_REPAIR" }, admin).map((s) => s.key);
    expect(moves).toEqual(["fitting", "cutting", "measured"]);
  });

  it("moves between two stages on one status without changing it", () => {
    const check = checkStageMove(tailor, { stageKey: "cutting", status: "IN_REPAIR" }, "sewing", tech);
    expect(check).toEqual({ ok: true, stage: tailor[2], status: "IN_REPAIR", changesStatus: false });
  });

  it("changes the status when the next stage sits on another", () => {
    const check = checkStageMove(tailor, { stageKey: "adjustments", status: "IN_REPAIR" }, "ready", tech);
    expect(check.ok && check.status).toBe("READY_FOR_PICKUP");
    expect(check.ok && check.changesStatus).toBe(true);
  });

  it("does not skip ahead", () => {
    expect(checkStageMove(tailor, { stageKey: "measured", status: "RECEIVED" }, "ready", admin)).toEqual({
      ok: false,
      error: "INVALID_TRANSITION",
    });
  });

  it("does not move a finished or unknown stage", () => {
    expect(checkStageMove(tailor, { stageKey: "collected", status: "COMPLETED" }, "ready", admin).ok).toBe(false);
    expect(checkStageMove(tailor, { stageKey: "sewing", status: "IN_REPAIR" }, "nope", admin).ok).toBe(false);
  });

  it("keeps each role's rights: an outside technician cannot mark work ready", () => {
    expect(checkStageMove(tailor, { stageKey: "adjustments", status: "IN_REPAIR" }, "ready", external)).toEqual({
      ok: false,
      error: "FORBIDDEN",
    });
    expect(nextStages(tailor, { stageKey: "adjustments", status: "IN_REPAIR" }, external)).toEqual([]);
  });

  it("lets the front desk hand finished work back", () => {
    expect(checkStageMove(printing, { stageKey: "ready", status: "READY_FOR_PICKUP" }, "delivered", frontDesk).ok).toBe(true);
    expect(checkStageMove(printing, { stageKey: "printing", status: "IN_REPAIR" }, "finishing", frontDesk).ok).toBe(false);
  });

  it("names the forward stage for the main button", () => {
    expect(primaryNextStage(printing, { stageKey: "proof", status: "AWAITING_APPROVAL" }, admin)?.key).toBe("printing");
    expect(primaryNextStage(printing, { stageKey: "delivered", status: "COMPLETED" }, admin)).toBeNull();
  });

  it("lets an open job be cancelled, and not a finished one", () => {
    expect(mayCancel({ stageKey: "sewing", status: "IN_REPAIR" }, admin)).toBe(true);
    expect(mayCancel({ stageKey: "collected", status: "COMPLETED" }, admin)).toBe(false);
  });
});
