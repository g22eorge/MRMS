import { describe, expect, it } from "bun:test";

import { DATABASE_ID, SAFE, shortId, shortNumber } from "@/lib/routing/short-ref";

/**
 * A record page's address carries the reference staff already use, not the
 * database id: /jobs/JOB-2026-12-0001 instead of /jobs/cmx62vwpz000do001k97lhuex.
 */
describe("the reference shown in a record's address", () => {
  it("is the document number without the company name, slashes as hyphens", () => {
    expect(shortNumber("EAGLE-INFO-TECH/JOB/2026/12/0001", "eagle-info-tech")).toBe("JOB-2026-12-0001");
    expect(shortNumber("EAGLE-INFO-TECH/INV/2026/12/0002", "eagle-info-tech")).toBe("INV-2026-12-0002");
  });

  it("keeps older numbers whole, since nothing in them is the company name", () => {
    expect(shortNumber("EIS-5/2025/0003", "eagle-info-tech")).toBe("EIS-5-2025-0003");
    expect(shortNumber("INV-EIS-05/2025/0010", "eagle-info-tech")).toBe("INV-EIS-05-2025-0010");
    expect(shortNumber("VQ-0002", "eagle-info-tech")).toBe("VQ-0002");
  });

  it("only drops the name of the organisation the record belongs to", () => {
    expect(shortNumber("EAGLE-INFO-TECH/JOB/2026/12/0001", "kampala-phone-clinic")).toBe("EAGLE-INFO-TECH-JOB-2026-12-0001");
  });

  it("gives nothing for a number that cannot go in an address as it is", () => {
    expect(shortNumber("JOB 12 #4", "eagle-info-tech")).toBeNull();
    expect(shortNumber("a?b=c", null)).toBeNull();
  });

  it("is the last eight characters of the id for records with no number", () => {
    expect(shortId("cmx62vwpz000do001k97lhuex")).toBe("k97lhuex");
    expect(shortId("org_eis_01")).toBe("org_eis_01");
  });

  it("can always be told apart from a database id, so old links still open", () => {
    expect(DATABASE_ID.test("cmx62vwpz000do001k97lhuex")).toBe(true);
    for (const ref of ["JOB-2026-12-0001", "EIS-5-2025-0003", "k97lhuex", "SKU-0012", "1000"]) {
      expect(DATABASE_ID.test(ref)).toBe(false);
      expect(SAFE.test(ref)).toBe(true);
    }
  });
});

it("a link carries the record's number when it has one, the id when it cannot", async () => {
  const { linkRef } = await import("@/lib/routing/short-ref");
  const id = "cmx822v37003g2la3my7clwec";
  expect(linkRef("EIS/JOB/2026/12/0001", id)).toBe("EIS-JOB-2026-12-0001");
  expect(linkRef("SKU-0002", id)).toBe("SKU-0002");
  expect(linkRef(null, id)).toBe(id);
  expect(linkRef("has space", id)).toBe(id);
  // A code spelled like a page name would open that page instead.
  expect(linkRef("new", id)).toBe(id);
  expect(linkRef("stock-counts", id)).toBe(id);
});
