/** A supplier's payment terms set a bill's due date; its TIN prints on purchasing papers. */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

import { dueDateFromTerms, readTermsDays, readTin, termsLabel } from "@/lib/procurement/supplier-terms";

describe("payment terms", () => {
  test("are whole days from 0 to 365, blank for none", () => {
    expect(readTermsDays("30")).toEqual({ days: 30 });
    expect(readTermsDays(" 0 ")).toEqual({ days: 0 });
    expect(readTermsDays("")).toEqual({ days: null });
    expect(readTermsDays("2.5").error).toBeTruthy();
    expect(readTermsDays("-3").error).toBeTruthy();
    expect(readTermsDays("400").error).toBeTruthy();
  });

  test("put a bill's due date that many days after its date", () => {
    const issued = new Date("2026-12-01T00:00:00Z");
    expect(dueDateFromTerms(issued, 30)?.toISOString()).toBe("2026-12-31T00:00:00.000Z");
    expect(dueDateFromTerms(issued, 0)?.toISOString()).toBe(issued.toISOString());
    expect(dueDateFromTerms(issued, null)).toBeNull();
  });

  test("read as words", () => {
    expect(termsLabel(30)).toBe("Due in 30 days");
    expect(termsLabel(1)).toBe("Due in 1 day");
    expect(termsLabel(0)).toBe("Due on receipt");
    expect(termsLabel(null)).toBeNull();
  });
});

describe("a TIN", () => {
  test("is kept without spaces, in capitals, and refused when it is not a number", () => {
    expect(readTin(" 1000 123 456 ")).toEqual({ tin: "1000123456" });
    expect(readTin("")).toEqual({ tin: null });
    expect(readTin("abc!").error).toBeTruthy();
  });
});

describe("where they are used", () => {
  const actions = readFileSync("app/(app)/inventory/supplier-bills/actions.ts", "utf8");
  const supplierActions = readFileSync("app/(app)/inventory/suppliers/actions.ts", "utf8");
  const pdf = readFileSync("lib/pdf/generate-purchasing.ts", "utf8");
  test("a bill with no due date typed takes the supplier's terms", () => {
    expect(actions).toContain("dueDateFromTerms(issuedAt, supplier.paymentTermsDays)");
  });
  test("adding and editing a supplier both read and check them", () => {
    expect(supplierActions.match(/readTermsDays\(formData\.get\("paymentTermsDays"\)\)/g)?.length).toBe(2);
    expect(supplierActions.match(/readTin\(formData\.get\("tin"\)\)/g)?.length).toBe(2);
  });
  test("the supplier's TIN prints on purchasing documents", () => {
    expect(pdf).toContain("tin: true");
    expect(pdf).toContain("`TIN ${supplier.tin}`");
  });
});
