import { describe, it, expect } from "bun:test";
import { TRADE_TEMPLATES } from "../../lib/trades/templates";
import { tradeWorkspace, workspaceLine } from "../../lib/trades/workspace";

describe("each trade's workspace", () => {
  it("leaves repair to its own screens", () => {
    expect(tradeWorkspace("repair")).toBeNull();
    expect(tradeWorkspace(null)).toBeNull();
  });

  for (const template of TRADE_TEMPLATES.filter((t) => t.key !== "repair")) {
    const ws = tradeWorkspace(template.key)!;
    const keys = new Set((template.stages ?? []).map((s) => s.key));
    const fields = new Map((template.intakeFields ?? []).map((f) => [f.key, f.type]));

    it(`${template.key}: names only its own stages and questions`, () => {
      for (const card of ws.today) {
        if (card.kind === "stages") for (const s of card.stages) expect(keys.has(s), `${card.title}: ${s}`).toBe(true);
        if (card.kind === "dateWithin") expect(fields.get(card.field), card.title).toBe("date");
        if (card.kind === "answerYes") {
          expect(fields.get(card.field), card.title).toBe("yesno");
          expect(keys.has(card.beforeStage)).toBe(true);
        }
        if (card.kind === "serviceDue") expect(ws.serviceMonths).not.toBeNull();
      }
      for (const stage of Object.keys(ws.checklists)) expect(keys.has(stage), stage).toBe(true);
      for (const stage of ws.clientApproves) {
        expect(template.stages!.find((s) => s.key === stage)?.phase, stage).toBe("AWAITING_APPROVAL");
      }
      if (ws.today.some((c) => c.kind === "noDeposit")) expect(ws.deposit).toBe(true);
    });
  }

  it("fills the item into a message line", () => {
    expect(workspaceLine("Your {item} is ready.", "garment")).toBe("Your garment is ready.");
  });
});
