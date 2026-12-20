import { describe, it, expect } from "bun:test";
import {
  DEFAULT_TRADE_KEY,
  MAX_STAGES,
  STAGE_PHASES,
  TRADE_TEMPLATES,
  tradeTemplate,
  type TradeStage,
} from "../../lib/trades/templates";
import { stageListProblems } from "../../lib/trades/stage-rules";
import { releaseFromSetting } from "../../lib/trades/release";
import { resolveOrgTrade } from "../../lib/trades/org-trade";

describe("trade templates", () => {
  it("start with repair, the default", () => {
    expect(TRADE_TEMPLATES[0].key).toBe(DEFAULT_TRADE_KEY);
    expect(tradeTemplate(null).key).toBe("repair");
    expect(tradeTemplate("no-such-trade").key).toBe("repair");
  });

  it("keep repair on today's statuses and device form", () => {
    const repair = tradeTemplate("repair");
    expect(repair.stages).toBeNull();
    expect(repair.intakeFields).toBeNull();
    expect(repair.words.item).toBe("device");
    expect(repair.words.module).toBe("Repairs");
  });

  it("have unique keys", () => {
    const keys = TRADE_TEMPLATES.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("leave out the trades kept for later (studios, dry cleaners)", () => {
    const keys = TRADE_TEMPLATES.map((t) => t.key);
    expect(keys).not.toContain("studio");
    expect(keys).not.toContain("drycleaning");
  });

  for (const template of TRADE_TEMPLATES.filter((t) => t.stages !== null)) {
    it(`${template.key}: its stages keep every rule`, () => {
      expect(stageListProblems(template.stages!)).toEqual([]);
    });

    it(`${template.key}: its intake fields have unique keys and at least one required`, () => {
      const fields = template.intakeFields ?? [];
      expect(new Set(fields.map((f) => f.key)).size).toBe(fields.length);
      expect(fields.some((f) => f.required)).toBe(true);
      for (const f of fields) if (f.type === "select") expect(f.options?.length ?? 0).toBeGreaterThan(1);
    });
  }
});

describe("stage rules", () => {
  const stage = (key: string, phase: TradeStage["phase"]): TradeStage => ({ key, label: key, clientLabel: key, phase });

  it("accept a plain list", () => {
    expect(stageListProblems([stage("in", "RECEIVED"), stage("work", "IN_REPAIR"), stage("out", "COMPLETED")])).toEqual([]);
  });

  it("need a Booked in stage first and a Handed over stage last", () => {
    expect(stageListProblems([stage("work", "IN_REPAIR"), stage("out", "COMPLETED")])).toContain("firstNotStart");
    expect(stageListProblems([stage("in", "RECEIVED"), stage("work", "IN_REPAIR")])).toContain("lastNotEnd");
  });

  it("allow only one start and one end", () => {
    const list = [stage("in", "RECEIVED"), stage("again", "RECEIVED"), stage("done", "COMPLETED"), stage("out", "COMPLETED")];
    expect(stageListProblems(list)).toEqual(expect.arrayContaining(["startTwice", "endTwice"]));
  });

  it("refuse a cancelled stage, outside-technician phases and repeated codes", () => {
    expect(STAGE_PHASES).not.toContain("CLOSED" as never);
    const list = [stage("in", "RECEIVED"), stage("x", "CLOSED" as never), stage("x", "IN_REPAIR"), stage("out", "COMPLETED")];
    expect(stageListProblems(list)).toEqual(expect.arrayContaining(["badPhase", "sameKey"]));
  });

  it(`stop at ${MAX_STAGES} stages`, () => {
    const middle = Array.from({ length: MAX_STAGES - 1 }, (_, i) => stage(`s${i}`, "IN_REPAIR"));
    expect(stageListProblems([stage("in", "RECEIVED"), ...middle, stage("out", "COMPLETED")])).toContain("tooMany");
  });
});

describe("trade release", () => {
  it("keeps repair live whatever is stored", () => {
    expect(releaseFromSetting("repair", "hidden")).toBe("live");
  });

  it("hides every other trade until someone moves it", () => {
    expect(releaseFromSetting("tailoring", null)).toBe("hidden");
    expect(releaseFromSetting("tailoring", "nonsense")).toBe("hidden");
    expect(releaseFromSetting("tailoring", "pilot")).toBe("pilot");
    expect(releaseFromSetting("tailoring", "live")).toBe("live");
  });
});

describe("a business's trade", () => {
  it("is repair with no stage list for a business from before trades", () => {
    const trade = resolveOrgTrade("repair", []);
    expect(trade.template.key).toBe("repair");
    expect(trade.stages).toBeNull();
  });

  it("uses the template's stages until the business edits them", () => {
    const trade = resolveOrgTrade("tailoring", []);
    expect(trade.stages?.map((s) => s.key)).toEqual(tradeTemplate("tailoring").stages!.map((s) => s.key));
    expect(trade.ownStages).toBe(false);
  });

  it("uses the business's own stages, in their order", () => {
    const trade = resolveOrgTrade("custom", [
      { key: "done", label: "Done", clientLabel: "Done", phase: "COMPLETED", position: 2 },
      { key: "in", label: "In", clientLabel: "In", phase: "RECEIVED", position: 0 },
      { key: "work", label: "Work", clientLabel: "Work", phase: "IN_REPAIR", position: 1 },
    ]);
    expect(trade.stages?.map((s) => s.key)).toEqual(["in", "work", "done"]);
    expect(trade.ownStages).toBe(true);
  });
});
