import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { tidyCompanyName, tidyLeadNames, tidyPersonName } from "@/lib/leads/tidy";

describe("a person's name", () => {
  test("starts each word with a capital, however it was typed", () => {
    expect(tidyPersonName("ROBERT")).toBe("Robert");
    expect(tidyPersonName("sabati")).toBe("Sabati");
    expect(tidyPersonName("Hope muhozi")).toBe("Hope Muhozi");
    expect(tidyPersonName("  mohammed   edres abdalwahid ")).toBe("Mohammed Edres Abdalwahid");
    expect(tidyPersonName("mr denis")).toBe("Mr Denis");
    expect(tidyPersonName("DR AISHA")).toBe("Dr Aisha");
  });

  test("keeps capitals typed on purpose", () => {
    expect(tidyPersonName("mary-jane o'brien")).toBe("Mary-Jane O'Brien");
    expect(tidyPersonName("Peter McDonald")).toBe("Peter McDonald");
    expect(tidyPersonName("QA Test Lead")).toBe("QA Test Lead");
  });
});

describe("a company's name", () => {
  test("tidies a line typed in capitals but keeps the initials", () => {
    expect(tidyCompanyName("SAVE THE CHILDREN UGANDA")).toBe("Save the Children Uganda");
    expect(tidyCompanyName("UNDP UGANDA")).toBe("UNDP Uganda");
    expect(tidyCompanyName("PROEDGE IT LTD")).toBe("Proedge IT Ltd");
    expect(tidyCompanyName("H.TUBMAN SOLUTIONS")).toBe("H.Tubman Solutions");
    expect(tidyCompanyName("AVSI")).toBe("AVSI");
    expect(tidyCompanyName("UHRC")).toBe("UHRC");
  });

  test("tidies lower case, and leaves capitals in mixed text alone", () => {
    expect(tidyCompanyName("sms construction company ltd")).toBe("SMS Construction Company Ltd");
    expect(tidyCompanyName("Bio 7 information centre")).toBe("Bio 7 Information Centre");
    expect(tidyCompanyName("Kampala ICT hub")).toBe("Kampala ICT Hub");
  });

  test("an empty company is no company", () => {
    expect(tidyCompanyName("   ")).toBeNull();
    expect(tidyCompanyName(null)).toBeNull();
  });
});

describe("a lead's two names together", () => {
  test("drop a company that only repeats the name, keeping its spelling", () => {
    expect(tidyLeadNames({ fullName: "Tami", organization: "Tami" })).toEqual({ fullName: "Tami", organization: null });
    expect(tidyLeadNames({ fullName: "Gmt consults", organization: "GMT CONSULTS" })).toEqual({
      fullName: "GMT Consults",
      organization: null,
    });
  });

  test("a tidy lead is left as it is", () => {
    const lead = { fullName: "Rukundo Robert", organization: "Windle International" };
    expect(tidyLeadNames(lead)).toEqual(lead);
  });
});

describe("every way a lead is saved", () => {
  const read = (path: string) => readFileSync(join(import.meta.dir, "..", "..", path), "utf8");

  test("tidies the names first", () => {
    expect(read("app/(app)/sales/actions.ts").match(/tidyLeadNames\(/g)?.length).toBeGreaterThanOrEqual(2);
    expect(read("lib/import/leads.ts")).toContain("tidyLeadNames(");
  });
});
