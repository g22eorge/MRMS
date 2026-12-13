import { describe, expect, it } from "bun:test";

import {
  MAX_DEVICES_PER_REQUEST,
  repairRequestConfirmationText,
  repairRequestSizeErrors,
} from "@/lib/repairs/request-limits";

describe("repairRequestSizeErrors", () => {
  it("accepts an ordinary request", () => {
    expect(
      repairRequestSizeErrors({
        customer_name: "Jane Doe",
        phone: "0772000000",
        problem_description: "Screen cracked after a fall",
        devices: [{ device_type: "TABLET", brand: "Samsung", problem_description: "No power" }],
      }),
    ).toEqual([]);
  });

  it("refuses a name longer than a name", () => {
    const errors = repairRequestSizeErrors({ customer_name: "x".repeat(121) });
    expect(errors).toEqual(["Your name is too long. Use at most 120 characters."]);
  });

  it("allows a long description up to its own limit", () => {
    expect(repairRequestSizeErrors({ problem_description: "x".repeat(2000) })).toEqual([]);
    expect(repairRequestSizeErrors({ problem_description: "x".repeat(2001) })).toEqual([
      "The description of the problem is too long. Use at most 2000 characters.",
    ]);
  });

  it("checks every device's fields", () => {
    const errors = repairRequestSizeErrors({
      devices: [{ brand: "ok" }, { brand: "y".repeat(121) }],
    });
    expect(errors).toEqual(["Device 2: The make is too long. Use at most 120 characters."]);
  });

  it("refuses more devices than one request may carry", () => {
    const devices = Array.from({ length: MAX_DEVICES_PER_REQUEST + 1 }, () => ({ brand: "b" }));
    expect(repairRequestSizeErrors({ devices })).toEqual([
      `At most ${MAX_DEVICES_PER_REQUEST} devices per request`,
    ]);
  });
});

describe("repairRequestConfirmationText", () => {
  it("carries no text the visitor typed", () => {
    const text = repairRequestConfirmationText({
      orgName: "Eagle Info Solutions",
      requests: [{ requestNumber: "REQ-1", deviceType: "PHONE_ANDROID" }],
    });
    expect(text).toContain("REQ-1");
    expect(text).toContain("Eagle Info Solutions");
    expect(text.startsWith("Hello,\n")).toBe(true);
  });

  it("lists each device by type for a batch", () => {
    const text = repairRequestConfirmationText({
      orgName: "Shop",
      requests: [
        { requestNumber: "REQ-1", deviceType: "PHONE_ANDROID" },
        { requestNumber: "REQ-2", deviceType: "WINDOWS_PC" },
      ],
    });
    expect(text).toContain("• REQ-1 (PHONE ANDROID)");
    expect(text).toContain("• REQ-2 (WINDOWS PC)");
  });
});
