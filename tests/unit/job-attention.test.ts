import { describe, expect, test } from "bun:test";
import { jobAttentionItems } from "@/lib/jobs/attention";

const fresh = {
  status: "RECEIVED",
  hasEta: false,
  communicationStatus: null,
  hasClientContact: false,
  hasDiagnosis: false,
  hasPartsNote: false,
  invoiced: false,
  billValue: 0,
  balanceDue: 0,
};

describe("what a job asks for", () => {
  test("a job taken in a moment ago asks for nothing", () => {
    expect(jobAttentionItems(fresh)).toEqual([]);
  });

  test("once work has started, a missing diagnosis, ETA and client contact are each raised", () => {
    const labels = jobAttentionItems({ ...fresh, status: "IN_REPAIR", hasPartsNote: true }).map((item) => item.label);
    expect(labels).toEqual(["ETA not set", "Last client contact not recorded", "Diagnosis missing"]);
  });

  test("a job being diagnosed is not told its diagnosis is missing", () => {
    const labels = jobAttentionItems({ ...fresh, status: "DIAGNOSING", hasPartsNote: true }).map((item) => item.label);
    expect(labels).not.toContain("Diagnosis missing");
  });

  test("a finished job that is unpaid says so once, not twice", () => {
    const labels = jobAttentionItems({
      ...fresh, status: "COMPLETED", hasEta: true, hasClientContact: true, hasDiagnosis: true, invoiced: true, billValue: 100, balanceDue: 40,
    }).map((item) => item.label);
    expect(labels).toEqual(["Completed but unpaid"]);
  });

  test("an unpaid balance on a job still in progress is raised", () => {
    const labels = jobAttentionItems({
      ...fresh, status: "IN_REPAIR", hasEta: true, hasClientContact: true, hasDiagnosis: true, hasPartsNote: true, billValue: 100, balanceDue: 40,
    }).map((item) => item.label);
    expect(labels).toEqual(["Client still owes a balance"]);
  });
});
