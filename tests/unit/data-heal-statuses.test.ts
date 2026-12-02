import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

// The nightly Data Heal run used to rewrite live job statuses (waiting for
// parts, the external stages) to IN_REPAIR / REFERRED, undoing staff changes
// with no history row or notification. It must not touch Job.status.
describe("Data Heal leaves job statuses alone", () => {
  const source = readFileSync("lib/data-heal.ts", "utf8");

  it("never writes a job status", () => {
    expect(source).not.toMatch(/data:\s*\{\s*status:/);
  });

  it("does not single out the live external or parts statuses", () => {
    for (const s of ["WAITING_FOR_PARTS", "IN_EXTERNAL_REPAIR", "RETURNED_FROM_EXTERNAL", "PENDING_EXTERNAL_ASSIGNMENT", "ASSIGNED_ONE_TIME_EXTERNAL"]) {
      expect(source).not.toContain(`"${s}"`);
    }
  });
});
