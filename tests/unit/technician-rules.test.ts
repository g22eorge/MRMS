import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { techBillOpen } from "@/lib/jobs/lifecycle";
import { TECH_COST_DUE_STATUSES } from "@/lib/finance/payables";
import { VISIT_ROLES } from "@/lib/field/visit-roles";
import { can } from "@/lib/permissions";

describe("an outside technician's bill (AL1b)", () => {
  it("is theirs to revise until the estimate is sent", () => {
    expect(techBillOpen("IN_EXTERNAL_REPAIR")).toBe(true);
    expect(techBillOpen("REFERRED")).toBe(true);
  });

  it("is fixed from awaiting approval on", () => {
    for (const status of ["AWAITING_APPROVAL", "IN_REPAIR", "READY_FOR_PICKUP", "COMPLETED", "CLOSED"]) {
      expect(techBillOpen(status)).toBe(false);
    }
  });

  it("is refused on the server, not only hidden on the page", () => {
    const src = readFileSync("app/(app)/jobs/[id]/actions.ts", "utf8");
    expect(src).toContain("!techBillOpen(existing.status)");
  });
});

describe("Submit estimate (AL1a)", () => {
  it("sends the button it was pressed with", () => {
    const src = readFileSync("components/jobs/ExternalTechJobView.tsx", "utf8");
    expect(src).toContain("new FormData(event.currentTarget, submitter");
  });
});

describe("a closed job's fee (AL2a)", () => {
  it("is owed, like a completed one", () => {
    expect(TECH_COST_DUE_STATUSES).toContain("CLOSED");
  });
});

describe("field visits (AL3c)", () => {
  it("are never given to an outside technician", () => {
    expect(VISIT_ROLES as readonly string[]).not.toContain("TECHNICIAN_EXTERNAL");
    const src = readFileSync("app/(app)/field/actions.ts", "utf8");
    expect(src).toContain("role: { in: [...VISIT_ROLES] }");
  });

  it("can be given to and opened by an in-house technician", () => {
    expect(VISIT_ROLES as readonly string[]).toContain("TECHNICIAN_INTERNAL");
    expect(can.recordFieldSignoffs({ role: "TECHNICIAN_INTERNAL", permissions: [] } as never)).toBe(true);
    expect(can.recordFieldSignoffs({ role: "TECHNICIAN_EXTERNAL", permissions: [] } as never)).toBe(false);
  });
});
