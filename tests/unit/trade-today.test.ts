import { describe, it, expect } from "bun:test";
import { tradeTemplate } from "../../lib/trades/templates";
import { tradeWorkspace } from "../../lib/trades/workspace";
import { todayCardCounts, type TodayJob } from "../../lib/trades/today";

const now = new Date("2026-12-20T10:00:00Z");
const job = (j: Partial<TodayJob> & { id: string }): TodayJob => ({ jobNumber: j.id, status: "IN_REPAIR", stageKey: null, intakeDetails: null, paid: false, ...j });

describe("the Today cards", () => {
  it("counts a tailor's fittings, occasions due within a week, and orders with no deposit", () => {
    const tailor = tradeTemplate("tailoring");
    const ws = tradeWorkspace("tailoring")!;
    const [fittings, occasions, deposits] = todayCardCounts({
      cards: ws.today, stages: tailor.stages!, serviceMonths: null, now, done: [],
      open: [
        job({ id: "1", stageKey: "fitting", paid: true, appointmentAt: new Date("2026-12-22T09:00:00Z") }),
        job({ id: "5", stageKey: "fitting", paid: true, appointmentAt: new Date("2027-01-10T09:00:00Z") }),
        job({ id: "2", stageKey: "measured", intakeDetails: { occasionDate: "2026-12-24" } }),
        job({ id: "3", stageKey: "cutting", intakeDetails: { occasionDate: "2027-02-01" }, paid: true }),
        job({ id: "4", stageKey: "sewing", intakeDetails: { occasionDate: "2026-12-18" }, paid: true }),
      ],
    });
    expect(fittings.count).toBe(1);
    expect(occasions.jobs.map((j) => j.id)).toEqual(["2", "4"]);
    expect(deposits.count).toBe(1);
  });

  it("counts permits needed only before the install", () => {
    const signs = tradeTemplate("signs");
    const permits = todayCardCounts({
      cards: [{ kind: "answerYes", title: "Permits", field: "permitNeeded", beforeStage: "installation" }],
      stages: signs.stages!, serviceMonths: null, now, done: [],
      open: [
        job({ id: "a", stageKey: "fabrication", intakeDetails: { permitNeeded: "Yes" } }),
        job({ id: "b", stageKey: "installation", intakeDetails: { permitNeeded: "Yes" } }),
        job({ id: "c", stageKey: "design", intakeDetails: { permitNeeded: "No" } }),
      ],
    })[0];
    expect(permits.jobs.map((j) => j.id)).toEqual(["a"]);
  });

  it("finds services due, but not where a later job is already booked", () => {
    const due = todayCardCounts({
      cards: [{ kind: "serviceDue", title: "Due", days: 30 }],
      stages: tradeTemplate("equipment").stages!, serviceMonths: 3, now, open: [],
      done: [
        { id: "x", jobNumber: "x", clientId: "c", serial: "G1", completedAt: new Date("2026-09-25T00:00:00Z"), laterJob: false },
        { id: "y", jobNumber: "y", clientId: "c", serial: "G2", completedAt: new Date("2026-09-25T00:00:00Z"), laterJob: true },
        { id: "z", jobNumber: "z", clientId: "c", serial: "G3", completedAt: new Date("2026-12-01T00:00:00Z"), laterJob: false },
      ],
    })[0];
    expect(due.jobs.map((j) => j.id)).toEqual(["x"]);
  });
});
