import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

import { nothingOwed, quickMoveFor } from "@/lib/jobs/quick-status";

const admin = { role: "ADMIN" as const, permissions: [] };
const external = { role: "TECHNICIAN_EXTERNAL" as const, permissions: [] };
const sales = { role: "SALES" as const, permissions: [] };

describe("job list quick moves", () => {
  test("offers the next step that needs nothing typed", () => {
    expect(quickMoveFor({ status: "RECEIVED" }, admin)?.to).toBe("DIAGNOSING");
    expect(quickMoveFor({ status: "IN_REPAIR" }, admin)?.to).toBe("READY_FOR_PICKUP");
    expect(quickMoveFor({ status: "READY_FOR_PICKUP", clientBill: 50_000, clientPaid: true }, admin)?.to).toBe("COMPLETED");
  });

  test("offers nothing where the step needs the job page", () => {
    for (const status of ["DIAGNOSING", "AWAITING_APPROVAL", "REFERRED", "COMPLETED", "CLOSED"] as const) {
      expect(quickMoveFor({ status }, admin)).toBeNull();
    }
  });

  test("does not hand a device back while money is owed", () => {
    expect(quickMoveFor({ status: "READY_FOR_PICKUP", clientBill: 50_000, clientPaid: false, clientOwed: 20_000 }, admin)).toBeNull();
    expect(quickMoveFor({ status: "READY_FOR_PICKUP", clientBill: null }, admin)).toBeNull();
    expect(nothingOwed({ status: "READY_FOR_PICKUP", clientBill: 0 })).toBe(true);
    expect(nothingOwed({ status: "READY_FOR_PICKUP", clientBill: 50_000, clientOwed: 0 })).toBe(true);
  });

  test("follows who may change a job's status", () => {
    expect(quickMoveFor({ status: "RECEIVED" }, external)).toBeNull();
    expect(quickMoveFor({ status: "IN_REPAIR" }, external)).toBeNull();
    expect(quickMoveFor({ status: "IN_REPAIR" }, sales)).toBeNull();
  });

  test("acts through the job page's status change, not a direct write", () => {
    const action = readFileSync("app/(app)/jobs/quick-status-actions.ts", "utf8");
    expect(action).toContain("await updateJobAction(form)");
    expect(action).toContain("job.status !== fromStatus");
    expect(action).not.toContain("prisma.job.update");
    const page = readFileSync("app/(app)/jobs/page.tsx", "utf8");
    expect(page).not.toContain("quickAdvanceAction");
  });
});
