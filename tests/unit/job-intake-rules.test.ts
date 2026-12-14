import { describe, expect, it } from "bun:test";

import { FUTURE_DATE, WRONG_DATE, clientProblems, issueTooShort, receivedDateProblem, repeatsSerial, wouldRename } from "@/lib/jobs/intake-rules";

const client = { fullName: "Jane Original", phone: "0754006344", email: "" };

describe("what the intake form refuses", () => {
  it("asks for a name and a number that can be dialled, and an email only if it is right", () => {
    expect(clientProblems(client, false)).toEqual({});
    expect(Object.keys(clientProblems({ fullName: "J", phone: " ", email: "x" }, false))).toEqual(["fullName", "phone", "email"]);
    expect(clientProblems({ ...client, phone: "call me" }, false).phone).toBeDefined();
  });

  it("takes an old client's number as it is", () => {
    expect(clientProblems({ ...client, phone: "07000" }, true)).toEqual({});
  });

  it("refuses a word or two for the problem, and a day still to come", () => {
    expect(issueTooShort(" Bad ")).toBe(true);
    expect(issueTooShort("No power")).toBe(false);
    const now = new Date("2026-12-14T10:00:00").getTime();
    expect(receivedDateProblem("2026-12-14T10:05", now)).toBeUndefined();
    expect(receivedDateProblem("2026-12-15T10:00", now)).toBe(FUTURE_DATE);
    expect(receivedDateProblem("20266-12-14T10:00", now)).toBe(WRONG_DATE);
    expect(receivedDateProblem("", now)).toBeUndefined();
  });
});

describe("one serial number on two devices", () => {
  it("is noticed on the second, whatever the capitals; blanks never match", () => {
    expect([0, 1, 2, 3].map((i) => repeatsSerial(["SN1", "", " sn1 ", null], i))).toEqual([false, false, true, false]);
  });
});

describe("whether a client would be renamed", () => {
  it("ignores capitals and spaces, and a company not given", () => {
    expect(wouldRename({ fullName: "Jane Original", organization: "Acme Ltd" }, { fullName: " jane  original", organization: "" })).toBe(false);
  });

  it("notices another person or another company", () => {
    expect(wouldRename({ fullName: "Jane Original" }, { fullName: "Peter Different" })).toBe(true);
    expect(wouldRename({ fullName: "Jane", organization: "Acme" }, { fullName: "Jane", organization: "Other" })).toBe(true);
  });
});
