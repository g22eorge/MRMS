import { describe, expect, test } from "bun:test";

import { docNo } from "@/lib/document-number-display";

describe("docNo", () => {
  test("drops the business code from a compact number", () => {
    expect(docNo("EIS-INV-2612-0036")).toBe("INV-2612-0036");
    expect(docNo("EAGLE-INFO-TECH-PO-2612-0036")).toBe("PO-2612-0036");
  });

  test("drops the business code from an older number", () => {
    expect(docNo("EIS/INV/2026/12/0036")).toBe("INV/2026/12/0036");
    expect(docNo("EAGLE-INFO-TECH/BILL/2026/12/0026")).toBe("BILL/2026/12/0026");
    expect(docNo("EIS/INV/2026/0041")).toBe("INV/2026/0041");
  });

  test("leaves anything else as it is", () => {
    expect(docNo("INV-2026-0031")).toBe("INV-2026-0031");
    expect(docNo("E2E-V-1797394848750")).toBe("E2E-V-1797394848750");
    expect(docNo(null)).toBeNull();
    expect(docNo("")).toBe("");
  });
});
