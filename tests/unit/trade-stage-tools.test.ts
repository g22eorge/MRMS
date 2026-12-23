import { describe, expect, it } from "bun:test";

import { approvalStepFor } from "../../lib/trades/approval-step";
import { stagesFromRows } from "../../lib/trades/org-trade";
import { stagesFromForm, type StageFormRow } from "../../lib/trades/stage-edit";
import { stageListProblems } from "../../lib/trades/stage-rules";
import { approvingStageKeys, checklistFromText, checklistToText, readChecklist, stageChecklist, stageClientApproves } from "../../lib/trades/stage-tools";
import { tradeTemplate } from "../../lib/trades/templates";
import { tradeWorkspace } from "../../lib/trades/workspace";

/**
 * Any stage can carry a checklist and the client's approval (staging
 * assessment, round 2). A business that never set them keeps its trade's own,
 * so nothing changes for it.
 */

const row = (r: Partial<StageFormRow>): StageFormRow => ({ key: "", label: "", clientLabel: "", phase: "IN_REPAIR", position: 0, remove: false, ...r });

describe("a stage's checklist and client approval", () => {
  const printing = tradeTemplate("printing");
  const ws = tradeWorkspace("printing");

  it("falls back to the trade's own where the business set nothing", () => {
    const proof = printing.stages!.find((s) => s.key === "proof")!;
    expect(stageChecklist(proof, ws)).toEqual(["Spelling checked", "Colours checked", "Size checked"]);
    expect(stageClientApproves(proof, ws)).toBe(true);
    expect(approvingStageKeys(printing.stages!, ws)).toEqual(["proof"]);
  });

  it("follows the business's own choice, even an empty one", () => {
    const stages = printing.stages!.map((s) =>
      s.key === "proof" ? { ...s, checklist: [], clientApproves: false } : s.key === "design" ? { ...s, checklist: ["Brief read back"] } : s,
    );
    expect(stageChecklist(stages.find((s) => s.key === "proof"), ws)).toEqual([]);
    expect(stageChecklist(stages.find((s) => s.key === "design"), ws)).toEqual(["Brief read back"]);
    expect(approvingStageKeys(stages, ws)).toEqual([]);
  });

  it("lets a stage the owner added be the one the client approves", () => {
    const stages = stagesFromForm([
      row({ key: "measured", label: "Measured", phase: "RECEIVED", position: 1 }),
      row({ label: "Design sketch", phase: "AWAITING_APPROVAL", position: 2, clientApproves: true, checklist: "Fabric chosen; Sketch sent" }),
      row({ key: "sewing", label: "Sewing", phase: "IN_REPAIR", position: 3 }),
      row({ key: "collected", label: "Collected", phase: "COMPLETED", position: 4 }),
    ]);
    expect(stageListProblems(stages)).toEqual([]);
    const sketch = stages.find((s) => s.label === "Design sketch")!;
    expect(sketch.checklist).toEqual(["Fabric chosen", "Sketch sent"]);
    const tailoring = tradeWorkspace("tailoring");
    expect(approvingStageKeys(stages, tailoring)).toEqual([sketch.key]);
    const step = approvalStepFor(stages, approvingStageKeys(stages, tailoring), { stageKey: sketch.key, status: "AWAITING_APPROVAL" });
    expect(step?.next.key).toBe("sewing");
  });

  it("refuses approval on a stage that does not wait on the client or leads to handover", () => {
    const working = stagesFromForm([
      row({ key: "in", label: "In", phase: "RECEIVED", position: 1 }),
      row({ key: "work", label: "Work", phase: "IN_REPAIR", position: 2, clientApproves: true }),
      row({ key: "done", label: "Done", phase: "COMPLETED", position: 3 }),
    ]);
    expect(stageListProblems(working)).toContain("approvalHere");
    const last = stagesFromForm([
      row({ key: "in", label: "In", phase: "RECEIVED", position: 1 }),
      row({ key: "ok", label: "OK", phase: "AWAITING_APPROVAL", position: 2, clientApproves: true }),
      row({ key: "done", label: "Done", phase: "COMPLETED", position: 3 }),
    ]);
    expect(stageListProblems(last)).toContain("approvalHere");
  });

  it("cleans what is typed and what is stored", () => {
    expect(checklistFromText(" Tested ;tested; ;Cleaned\nShown to client ")).toEqual(["Tested", "Cleaned", "Shown to client"]);
    expect(checklistFromText("Permit in hand, if needed; Size checked")).toEqual(["Permit in hand, if needed", "Size checked"]);
    expect(checklistFromText(checklistToText(["Lights tested, if lit", "Site left clean"]))).toEqual(["Lights tested, if lit", "Site left clean"]);
    expect(checklistFromText(Array.from({ length: 12 }, (_, i) => `Item ${i}`).join(";"))).toHaveLength(8);
    expect(readChecklist(null)).toBeNull();
    expect(readChecklist(["Tested", 3, "Cleaned"])).toEqual(["Tested", "Cleaned"]);
  });

  it("reads stored rows: null keeps the trade's own, a saved value is the business's", () => {
    const stages = stagesFromRows([
      { key: "brief", label: "Brief", clientLabel: "Brief", phase: "RECEIVED", position: 0, checklist: null, clientApproves: null },
      { key: "proof", label: "Proof", clientLabel: "Proof", phase: "AWAITING_APPROVAL", position: 1, checklist: ["Spelling checked"], clientApproves: false },
    ]);
    expect(stages[0]).toEqual({ key: "brief", label: "Brief", clientLabel: "Brief", phase: "RECEIVED" });
    expect(stages[1].checklist).toEqual(["Spelling checked"]);
    expect(stages[1].clientApproves).toBe(false);
  });
});
