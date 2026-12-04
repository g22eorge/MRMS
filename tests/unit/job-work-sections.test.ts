import { describe, expect, test } from "bun:test";
import { openWorkSections } from "@/lib/jobs/work-sections";

describe("which parts of a job's work tab start open on a phone", () => {
  test("a job taken in or being diagnosed opens the diagnosis only", () => {
    expect(openWorkSections("RECEIVED")).toEqual(["diagnosis"]);
    expect(openWorkSections("DIAGNOSING")).toEqual(["diagnosis"]);
  });

  test("a job with another technician opens the outside-technician part, and the diagnosis that holds their findings", () => {
    for (const status of ["REFERRED", "PENDING_EXTERNAL_ASSIGNMENT", "ASSIGNED_ONE_TIME_EXTERNAL", "IN_EXTERNAL_REPAIR", "RETURNED_FROM_EXTERNAL"]) {
      expect(openWorkSections(status)).toEqual(["diagnosis", "external"]);
    }
  });

  test("a job waiting on the client opens the client decision", () => {
    expect(openWorkSections("AWAITING_APPROVAL")).toEqual(["client"]);
  });

  test("a job being repaired, or waiting for parts, opens parts and the repair log", () => {
    expect(openWorkSections("IN_REPAIR")).toEqual(["parts", "repair"]);
    expect(openWorkSections("WAITING_FOR_PARTS")).toEqual(["parts", "repair"]);
  });

  test("a finished job opens the repair log, the record of what was done", () => {
    for (const status of ["READY_FOR_PICKUP", "DELIVERED", "COMPLETED", "CLOSED"]) {
      expect(openWorkSections(status)).toEqual(["repair"]);
    }
  });

  test("a status the rule has never seen opens the diagnosis rather than nothing", () => {
    expect(openWorkSections("SOMETHING_NEW")).toEqual(["diagnosis"]);
  });

  test("a repair under way with no diagnosis written also opens the diagnosis, since the job asks for it", () => {
    expect(openWorkSections("IN_REPAIR", { hasDiagnosis: false })).toEqual(["diagnosis", "parts", "repair"]);
    expect(openWorkSections("IN_REPAIR", { hasDiagnosis: true })).toEqual(["parts", "repair"]);
  });
});
