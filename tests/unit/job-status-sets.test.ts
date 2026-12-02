import { describe, expect, it } from "bun:test";

import {
  ACTIVE_JOB_STATUSES,
  COMPLETED_JOB_STATUSES,
  FINISHED_JOB_STATUSES,
  JOB_STATUSES,
  isCompletedJobStatus,
  isOpenJobStatus,
} from "@/lib/job-status";

/**
 * Issue #9: "open", "finished" and "completed" are defined once, in
 * lib/job-status.ts, and the lists that used to be retyped read from there.
 * Two of those copies left DELIVERED out and so counted delivered jobs as open.
 */
describe("job status sets", () => {
  it("every status is either open or finished", () => {
    for (const status of JOB_STATUSES) {
      expect(isOpenJobStatus(status)).toBe(!(FINISHED_JOB_STATUSES as readonly string[]).includes(status));
    }
  });

  it("a delivered job is finished, not open", () => {
    expect(isOpenJobStatus("DELIVERED")).toBe(false);
  });

  it("every active status is open", () => {
    for (const status of ACTIVE_JOB_STATUSES) expect(isOpenJobStatus(status)).toBe(true);
  });

  it("completed is the finished statuses other than a close", () => {
    expect([...COMPLETED_JOB_STATUSES].sort()).toEqual(FINISHED_JOB_STATUSES.filter((s) => s !== "CLOSED").sort());
    expect(isCompletedJobStatus("CLOSED")).toBe(false);
    expect(isCompletedJobStatus("DELIVERED")).toBe(true);
  });
});
