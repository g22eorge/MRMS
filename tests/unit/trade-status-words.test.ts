import { describe, it, expect } from "bun:test";
import { JOB_STATUSES, UI_JOB_STATUSES } from "../../lib/job-status";
import { clientStatusWords, staffStatusLabel, staffStatusWords } from "../../lib/trades/status-words";
import { portalStatusLabel } from "../../lib/portal/status-label";

// Trade templates, step 1: the status words moved into one place. A repair
// business must read exactly the words it read before the move.

describe("staff status words for a repair business", () => {
  it("are the words the six staff screens showed", () => {
    expect(staffStatusWords()).toEqual({
      RECEIVED: "Received",
      DIAGNOSING: "Diagnosing",
      REFERRED: "Sent to another technician",
      AWAITING_APPROVAL: "Awaiting approval",
      IN_REPAIR: "In repair",
      READY_FOR_PICKUP: "Ready for pickup",
      COMPLETED: "Completed",
      CLOSED: "Closed",
    });
  });

  it("cover every simplified status", () => {
    for (const s of UI_JOB_STATUSES) expect(staffStatusWords()[s]).toBeTruthy();
  });

  it("show a legacy status as its simplified stage", () => {
    expect(staffStatusLabel("IN_EXTERNAL_REPAIR")).toBe("In repair");
    expect(staffStatusLabel("PENDING_EXTERNAL_ASSIGNMENT")).toBe("Sent to another technician");
    expect(staffStatusLabel("DELIVERED")).toBe("Completed");
  });
});

describe("client status words for a repair business", () => {
  it("cover every stored status", () => {
    for (const s of JOB_STATUSES) expect(clientStatusWords()[s]).toBeTruthy();
  });

  it("keep the client's own wording, apart from the staff words", () => {
    expect(portalStatusLabel("READY_FOR_PICKUP")).toBe("Ready for collection");
    expect(portalStatusLabel("AWAITING_APPROVAL")).toBe("Awaiting your approval");
    expect(portalStatusLabel("DIAGNOSING")).toBe("Diagnosis");
    expect(portalStatusLabel("WAITING_FOR_PARTS")).toBe("Waiting for parts");
  });

  it("still reads an unknown status in plain words", () => {
    expect(portalStatusLabel("PARTIALLY_PAID")).toBe("Partially paid");
  });
});

describe("staff status words for a business with trade stages", () => {
  it("are the plain phase words, not repair's", () => {
    const words = staffStatusWords("tailoring");
    expect(words.IN_REPAIR).toBe("Working");
    expect(words.READY_FOR_PICKUP).toBe("Ready");
    expect(words.DIAGNOSING).toBe("Checking");
    expect(staffStatusLabel("IN_REPAIR", "printing")).toBe("Working");
  });
});
