import { describe, it, expect } from "bun:test";

import { DEFAULT_COA } from "@/lib/default-coa";
import { CORE_ACCOUNTS } from "@/lib/accounting/post";

// The optional seed list and the accounts the app posts to automatically
// used to give the same code two meanings (1010 was "Till" to the postings
// and "Bank Account" to the seed list). Whichever was created first won.
describe("default chart of accounts", () => {
  it("gives every automatic account the same name and type", () => {
    for (const core of CORE_ACCOUNTS) {
      const seeded = DEFAULT_COA.find((a) => a.code === core.code);
      expect(seeded, `seed list is missing ${core.code}`).toBeDefined();
      expect(seeded?.name).toBe(core.name);
      expect(seeded?.type).toBe(core.type);
    }
  });

  it("uses each code once", () => {
    const codes = DEFAULT_COA.map((a) => a.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("does not repeat an automatic account under another code", () => {
    const coreNames = new Set(CORE_ACCOUNTS.map((a) => a.name.toLowerCase()));
    const coreCodes = new Set(CORE_ACCOUNTS.map((a) => a.code as string));
    const dupes = DEFAULT_COA.filter((a) => !coreCodes.has(a.code) && coreNames.has(a.name.toLowerCase()));
    expect(dupes).toEqual([]);
  });
});
