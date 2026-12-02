import { describe, it, expect } from "bun:test";

import { primaryNextStatus } from "@/lib/job-status";

/**
 * The primary CTA follows the happy path, then the first visible option.
 */
describe("primaryNextStatus", () => {
  // The happy-path walk is tested against the real table in job-lifecycle.test.ts.
  it("falls back to the first visible option and null when terminal", () => {
    expect(primaryNextStatus("IN_REPAIR" as never, ["CLOSED"] as never[])).toBe("CLOSED");
    expect(primaryNextStatus("COMPLETED" as never, [] as never[])).toBeNull();
  });
});
