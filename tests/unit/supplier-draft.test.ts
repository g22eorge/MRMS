import { describe, expect, it } from "bun:test";

import { chooseSupplier } from "@/lib/inventory/supplier-draft";

const listed = [
  { id: "s1", name: "Sample IT" },
  { id: "s2", name: "Example Supplier" },
];

describe("chooseSupplier", () => {
  it("keeps the supplier picked from the list", () => {
    expect(chooseSupplier("s1", "", listed)).toEqual({ kind: "picked", id: "s1" });
  });

  it("is none when nothing is picked or typed", () => {
    expect(chooseSupplier("", "  ", listed)).toEqual({ kind: "none" });
  });

  it("adds a name typed but not yet added", () => {
    expect(chooseSupplier("", "  New  Shop ", listed)).toEqual({ kind: "create", name: "New Shop" });
  });

  it("uses a listed supplier of the same name rather than adding it twice", () => {
    expect(chooseSupplier("", "example  supplier", listed)).toEqual({ kind: "picked", id: "s2" });
  });

  it("prefers the typed name over an earlier pick", () => {
    expect(chooseSupplier("s1", "New Shop", listed)).toEqual({ kind: "create", name: "New Shop" });
  });

  it("ignores a single character, as the add button does", () => {
    expect(chooseSupplier("s1", "x", listed)).toEqual({ kind: "picked", id: "s1" });
  });
});
