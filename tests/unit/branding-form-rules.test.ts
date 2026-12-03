import { describe, expect, test } from "bun:test";

import { documentCodeRefusal, plainFieldProblem } from "@/lib/branding-form";

describe("the document code on the branding form", () => {
  test("the code a workspace already holds is accepted, however long, so the rest of the form can be saved", () => {
    expect(documentCodeRefusal("EAGLE-INFO-TECH", "eagle-info-tech")).toBeNull();
  });

  test("a new code is two to twelve characters", () => {
    expect(documentCodeRefusal("EIS", "EAGLE-INFO-TECH")).toBeNull();
    expect(documentCodeRefusal("ABCDEFGHIJKL", "EIS")).toBeNull();
    expect(documentCodeRefusal("ABCDEFGHIJKLM", "EIS")).toContain("12");
    expect(documentCodeRefusal("A", "EIS")).toContain("2");
    expect(documentCodeRefusal("  ", "EIS")).not.toBeNull();
  });
});

describe("a field problem is said in plain words", () => {
  test("too short and too long", () => {
    expect(plainFieldProblem("Too small: expected string to have >=3 characters")).toBe("needs at least 3 characters");
    expect(plainFieldProblem("Too big: expected string to have <=12 characters")).toBe("can be at most 12 characters");
  });

  test("numbers out of range", () => {
    expect(plainFieldProblem("Too small: expected number to be >=1")).toBe("must be at least 1");
    expect(plainFieldProblem("Too big: expected number to be <=30")).toBe("must be at most 30");
  });

  test("anything else is passed through", () => {
    expect(plainFieldProblem("Enter a valid email address")).toBe("Enter a valid email address");
  });
});
