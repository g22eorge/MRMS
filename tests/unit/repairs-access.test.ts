import { describe, it, expect } from "bun:test";

import { canManageJobAssessment } from "@/app/(app)/jobs/[id]/assessment-access";
import { unpaidLabel } from "@/components/jobs/JobTable";
import { documentOwed } from "@/lib/commercial/amount-owed";

const job = (assignedToId: string | null) => ({ assignedToId });

describe("assessment and warranty access", () => {
  it("keeps ADMIN and OPS able to assess and set warranty", () => {
    for (const role of ["ADMIN", "OPS"] as const) {
      const user = { id: "u1", role, permissions: [] };
      expect(canManageJobAssessment(user, job("someone-else"), "assess")).toBe(true);
      expect(canManageJobAssessment(user, job(null), "approve")).toBe(true);
    }
  });

  it("never lets an external technician in", () => {
    const user = { id: "u1", role: "TECHNICIAN_EXTERNAL" as const, permissions: ["can_assign_jobs"] };
    expect(canManageJobAssessment(user, job("u1"), "assess")).toBe(false);
    expect(canManageJobAssessment(user, job("u1"), "approve")).toBe(false);
  });

  it("limits an internal technician to jobs assigned to them, and no warranty", () => {
    const user = { id: "u1", role: "TECHNICIAN_INTERNAL" as const, permissions: [] };
    expect(canManageJobAssessment(user, job("u1"), "assess")).toBe(true);
    expect(canManageJobAssessment(user, job("u2"), "assess")).toBe(false);
    expect(canManageJobAssessment(user, job(null), "assess")).toBe(false);
    expect(canManageJobAssessment(user, job("u1"), "approve")).toBe(false);
  });

  it("lets front desk and finance manage reports on any job, but not the warranty", () => {
    for (const role of ["FRONT_DESK", "FINANCE"] as const) {
      const user = { id: "u1", role, permissions: [] };
      expect(canManageJobAssessment(user, job("someone-else"), "assess")).toBe(true);
      expect(canManageJobAssessment(user, job(null), "assess")).toBe(true);
      expect(canManageJobAssessment(user, job("u1"), "approve")).toBe(false);
    }
  });

  it("refuses roles with neither diagnosis nor approval rights", () => {
    const user = { id: "u1", role: "SALES" as const, permissions: [] };
    expect(canManageJobAssessment(user, job("u1"), "assess")).toBe(false);
    expect(canManageJobAssessment(user, job("u1"), "approve")).toBe(false);
  });
});

describe("job list unpaid label", () => {
  it("shows what is owed after credit notes, not the whole bill", () => {
    const owed = documentOwed(
      {
        totalAmount: 160_000,
        paidAmount: 50_000,
        currency: "UGX",
        exchangeRateToBase: null,
        creditNotes: [{ totalAmount: 80_000, currency: "UGX", exchangeRateToBase: null }],
      },
      "UGX",
    ).base.owed;
    expect(owed).toBe(30_000);
    const label = unpaidLabel(owed, "UGX") ?? "";
    expect(label.startsWith("Unpaid ")).toBe(true);
    expect(label).toContain("30,000");
    expect(label).not.toContain("160,000");
  });

  it("says plain Unpaid when the owed amount is unknown", () => {
    expect(unpaidLabel(null, "UGX")).toBe("Unpaid");
    expect(unpaidLabel(undefined, "UGX")).toBe("Unpaid");
  });

  it("drops the flag when nothing is owed", () => {
    expect(unpaidLabel(0, "UGX")).toBeNull();
  });

  it("uses the org's base currency", () => {
    expect(unpaidLabel(1200, "KES")).toContain("KES");
  });
});
