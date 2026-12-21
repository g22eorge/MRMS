import { readFileSync } from "node:fs";
import { describe, expect, it } from "bun:test";

import { checkJobMove, nextJobStatuses } from "@/lib/jobs/lifecycle";
import { JOB_STATUSES, primaryNextStatus } from "@/lib/job-status";

const admin = { role: "ADMIN" as const, permissions: [] };
const ops = { role: "OPS" as const, permissions: [] };
const internal = { role: "TECHNICIAN_INTERNAL" as const, permissions: [] };
const external = { role: "TECHNICIAN_EXTERNAL" as const, permissions: [] };
const sales = { role: "SALES" as const, permissions: [] };

describe("job lifecycle: which moves exist", () => {
  it("lists the moves from each status", () => {
    expect(nextJobStatuses("RECEIVED", admin)).toEqual(["DIAGNOSING"]);
    expect(nextJobStatuses("DIAGNOSING", admin)).toEqual(["REFERRED", "AWAITING_APPROVAL", "IN_REPAIR"]);
    expect(nextJobStatuses("IN_REPAIR", admin)).toEqual(["WAITING_FOR_PARTS", "READY_FOR_PICKUP", "COMPLETED", "CLOSED"]);
    expect(nextJobStatuses("WAITING_FOR_PARTS", admin)).toEqual(["IN_REPAIR", "CLOSED"]);
    expect(nextJobStatuses("READY_FOR_PICKUP", admin)).toEqual(["DELIVERED", "COMPLETED", "CLOSED"]);
    expect(nextJobStatuses("DELIVERED", admin)).toEqual(["COMPLETED"]);
  });

  it("offers nothing from a finished job", () => {
    expect(nextJobStatuses("COMPLETED", admin)).toEqual([]);
    expect(nextJobStatuses("CLOSED", admin)).toEqual([]);
  });

  it("gives every status an entry, the five external and parts statuses included (ADR-005)", () => {
    for (const status of JOB_STATUSES) {
      expect(Array.isArray(nextJobStatuses(status, admin))).toBe(true);
    }
    for (const status of ["PENDING_EXTERNAL_ASSIGNMENT", "ASSIGNED_ONE_TIME_EXTERNAL", "IN_EXTERNAL_REPAIR", "RETURNED_FROM_EXTERNAL", "WAITING_FOR_PARTS"] as const) {
      expect(nextJobStatuses(status, admin).length).toBeGreaterThan(0);
    }
  });

  it("walks RECEIVED to COMPLETED along the primary button", () => {
    let at: (typeof JOB_STATUSES)[number] = "RECEIVED";
    const trail: string[] = [at];
    for (let i = 0; i < 6 && at !== "COMPLETED"; i += 1) {
      const next = primaryNextStatus(at, nextJobStatuses(at, admin));
      expect(next).not.toBeNull();
      at = next!;
      trail.push(at);
    }
    expect(trail).toEqual(["RECEIVED", "DIAGNOSING", "AWAITING_APPROVAL", "IN_REPAIR", "READY_FOR_PICKUP", "COMPLETED"]);
  });
});

describe("job lifecycle: who may make a move", () => {
  it("filters the moves by role", () => {
    expect(nextJobStatuses("IN_EXTERNAL_REPAIR", external)).toEqual(["RETURNED_FROM_EXTERNAL", "AWAITING_APPROVAL"]);
    expect(nextJobStatuses("IN_REPAIR", external)).toEqual([]);
    expect(nextJobStatuses("IN_REPAIR", sales)).toEqual([]);
    expect(nextJobStatuses("IN_REPAIR", ops)).toEqual(nextJobStatuses("IN_REPAIR", admin));
    expect(nextJobStatuses("IN_REPAIR", internal)).toEqual(nextJobStatuses("IN_REPAIR", admin));
  });

  it("rejects a move the table does not have before asking about the role", () => {
    expect(checkJobMove("RECEIVED", "COMPLETED", admin)).toBe("INVALID_TRANSITION");
    expect(checkJobMove("COMPLETED", "IN_REPAIR", admin)).toBe("INVALID_TRANSITION");
    expect(checkJobMove("RECEIVED", "COMPLETED", sales)).toBe("INVALID_TRANSITION");
  });

  it("rejects a valid move the role may not make", () => {
    expect(checkJobMove("IN_REPAIR", "READY_FOR_PICKUP", sales)).toBe("FORBIDDEN");
    expect(checkJobMove("IN_REPAIR", "READY_FOR_PICKUP", external)).toBe("FORBIDDEN");
  });

  it("accepts exactly the moves it offers", () => {
    for (const user of [admin, ops, internal, external, sales]) {
      for (const from of JOB_STATUSES) {
        const offered = nextJobStatuses(from, user);
        for (const to of JOB_STATUSES) {
          expect(checkJobMove(from, to, user) === null).toBe(offered.includes(to));
        }
      }
    }
  });
});

describe("job lifecycle: one table", () => {
  it("is the only transition table in the server action and the job page", () => {
    for (const file of ["app/(app)/jobs/[id]/actions.ts", "components/jobs/JobDetailTabs.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(/RECEIVED:\s*\[/);
    }
  });
});

describe("job lifecycle: the front desk hands a finished device back", () => {
  const frontDesk = { role: "FRONT_DESK" as const, permissions: [] };

  it("may record a ready job as delivered or completed, and a delivered one as completed", () => {
    expect(nextJobStatuses("READY_FOR_PICKUP", frontDesk)).toEqual(["DELIVERED", "COMPLETED"]);
    expect(nextJobStatuses("DELIVERED", frontDesk)).toEqual(["COMPLETED"]);
    expect(checkJobMove("READY_FOR_PICKUP", "COMPLETED", frontDesk)).toBeNull();
    expect(primaryNextStatus("READY_FOR_PICKUP", nextJobStatuses("READY_FOR_PICKUP", frontDesk))).toBe("COMPLETED");
  });

  it("may make no other move: not closing a job, and not completing one still in repair", () => {
    expect(checkJobMove("READY_FOR_PICKUP", "CLOSED", frontDesk)).toBe("FORBIDDEN");
    expect(checkJobMove("IN_REPAIR", "COMPLETED", frontDesk)).toBe("FORBIDDEN");
    expect(checkJobMove("IN_REPAIR", "READY_FOR_PICKUP", frontDesk)).toBe("FORBIDDEN");
    for (const status of ["RECEIVED", "DIAGNOSING", "AWAITING_APPROVAL", "IN_REPAIR", "WAITING_FOR_PARTS"] as const) {
      expect([status, nextJobStatuses(status, frontDesk)]).toEqual([status, []]);
    }
  });

  it("gives sales no such move", () => {
    expect(nextJobStatuses("READY_FOR_PICKUP", sales)).toEqual([]);
  });
});

describe("job lifecycle: no work without a price", () => {
  it("refuses In repair before approval when the job has no price", async () => {
    const { needsPriceFirst } = await import("@/lib/jobs/lifecycle");
    expect(needsPriceFirst("DIAGNOSING", "IN_REPAIR", null)).toBe(true);
    expect(needsPriceFirst("AWAITING_APPROVAL", "IN_REPAIR", undefined)).toBe(true);
    expect(needsPriceFirst("RETURNED_FROM_EXTERNAL", "IN_REPAIR", null)).toBe(true);
  });

  it("lets a priced job, a no charge job and later moves through", async () => {
    const { needsPriceFirst } = await import("@/lib/jobs/lifecycle");
    expect(needsPriceFirst("DIAGNOSING", "IN_REPAIR", 250000)).toBe(false);
    expect(needsPriceFirst("AWAITING_APPROVAL", "IN_REPAIR", 0)).toBe(false);
    expect(needsPriceFirst("DIAGNOSING", "AWAITING_APPROVAL", null)).toBe(false);
    expect(needsPriceFirst("WAITING_FOR_PARTS", "IN_REPAIR", null)).toBe(false);
  });
});
