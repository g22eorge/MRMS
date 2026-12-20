import { describe, expect, it } from "bun:test";

import { approvalStepFor } from "../../lib/trades/approval-step";
import { repeatOrderAnswers } from "../../lib/trades/intake";
import { tradeTemplate } from "../../lib/trades/templates";
import { tradeWorkspace } from "../../lib/trades/workspace";

describe("client approval from the status link", () => {
  const printing = tradeTemplate("printing");
  const ws = tradeWorkspace("printing")!;

  it("offers it at the proof stage and moves on to the next stage", () => {
    const step = approvalStepFor(printing.stages!, ws.clientApproves, { stageKey: "proof", status: "AWAITING_APPROVAL" });
    expect(step?.current.key).toBe("proof");
    const index = printing.stages!.findIndex((s) => s.key === "proof");
    expect(step?.next.key).toBe(printing.stages![index + 1].key);
  });

  it("offers nothing at other stages, for finished jobs, or for repair", () => {
    expect(approvalStepFor(printing.stages!, ws.clientApproves, { stageKey: printing.stages![0].key, status: printing.stages![0].phase })).toBeNull();
    expect(approvalStepFor(printing.stages!, ws.clientApproves, { stageKey: "proof", status: "CLOSED" })).toBeNull();
    expect(tradeWorkspace("repair")).toBeNull();
  });

  it("never lets an approval finish a job", () => {
    for (const key of ["printing", "installer", "furniture", "signs", "garage", "equipment"]) {
      const t = tradeTemplate(key);
      const w = tradeWorkspace(key)!;
      for (const stageKey of w.clientApproves) {
        const stage = t.stages!.find((s) => s.key === stageKey);
        expect(stage, `${key} has a stage ${stageKey}`).toBeDefined();
        const step = approvalStepFor(t.stages!, w.clientApproves, { stageKey, status: stage!.phase });
        expect(step, `${key} ${stageKey}`).not.toBeNull();
        expect(["COMPLETED", "DELIVERED", "CLOSED", "READY_FOR_PICKUP"]).not.toContain(step!.next.phase);
      }
    }
  });
});

describe("repeat order answers", () => {
  it("copies the earlier answers but leaves dates out", () => {
    const t = tradeTemplate("tailoring");
    const dateField = t.intakeFields!.find((f) => f.type === "date");
    const textField = t.intakeFields!.find((f) => f.type === "text")!;
    const saved = { [textField.key]: "Suit", ...(dateField ? { [dateField.key]: "2026-12-24" } : {}) };
    const answers = repeatOrderAnswers(t.intakeFields, saved);
    expect(answers[textField.key]).toBe("Suit");
    if (dateField) expect(answers[dateField.key]).toBeUndefined();
  });
});
