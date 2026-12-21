import { describe, expect, test } from "bun:test";

import { stageCounts, stageWhere, statusesOfPhase } from "@/lib/trades/stage-filter";
import { tradeTemplate } from "@/lib/trades/templates";
import type { JobStatus } from "@/lib/job-status";

const garage = tradeTemplate("garage").stages!;
const ALL = ["RECEIVED", "DIAGNOSING", "AWAITING_APPROVAL", "IN_REPAIR", "WAITING_FOR_PARTS", "IN_EXTERNAL_REPAIR", "RETURNED_FROM_EXTERNAL", "READY_FOR_PICKUP", "COMPLETED", "DELIVERED", "CLOSED"] as JobStatus[];

describe("the Jobs list's stage tabs", () => {
  test("a phase takes in the statuses grouped under it", () => {
    expect(statusesOfPhase("IN_REPAIR", ALL)).toEqual(["IN_REPAIR", "RETURNED_FROM_EXTERNAL"]);
    expect(statusesOfPhase("COMPLETED", ALL)).toEqual(["COMPLETED", "DELIVERED"]);
  });

  test("the first stage of a phase also takes jobs saved without a stage", () => {
    const panel = stageWhere(garage, "panel", ALL) as { OR: unknown[] };
    expect(panel.OR).toHaveLength(2);
    const paint = stageWhere(garage, "paint", ALL) as { OR: unknown[] };
    expect(paint.OR).toEqual([{ stageKey: "paint" }]);
  });

  test("an unknown stage filters nothing", () => {
    expect(stageWhere(garage, "nope", ALL)).toBeNull();
  });

  test("counts follow the job's own stage, else the first of its phase", () => {
    const counts = stageCounts(garage, [
      { status: "IN_REPAIR", stageKey: "paint", n: 2 },
      { status: "IN_REPAIR", stageKey: null, n: 3 },
      { status: "RECEIVED", stageKey: null, n: 1 },
      { status: "CLOSED", stageKey: null, n: 4 },
    ]);
    expect(counts.get("paint")).toBe(2);
    expect(counts.get("panel")).toBe(3);
    expect(counts.get("received")).toBe(1);
    expect([...counts.values()].reduce((a, b) => a + b, 0)).toBe(6);
  });
});

describe("a cancelled job", () => {
  test("sits on no stage tab", () => {
    const counts = stageCounts(garage, [{ status: "CLOSED", stageKey: "paint", n: 1 }]);
    expect(counts.size).toBe(0);
    expect((stageWhere(garage, "paint", ALL) as { status: unknown }).status).toEqual({ not: "CLOSED" });
  });
});
