import { describe, expect, it } from "bun:test";

import { pageAfterSignIn } from "@/lib/auth/safe-path";

describe("where signing in leads", () => {
  it("goes on to the page that was asked for", () => {
    expect(pageAfterSignIn("/intake/abc123")).toBe("/intake/abc123");
    expect(pageAfterSignIn("/jobs?status=RECEIVED")).toBe("/jobs?status=RECEIVED");
  });

  it("never leads to another site, however the address is written", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "/x/..//evil.example", "/.//evil.example", "javascript:alert(1)", " //evil.example"]) {
      expect(pageAfterSignIn(bad)).toBe("/dashboard");
    }
  });

  it("falls back to the dashboard for nothing, an API address or sign-in itself", () => {
    for (const none of [null, undefined, "", 7, "/api/auth/force-logout", "/login", "/login/verify"]) {
      expect(pageAfterSignIn(none)).toBe("/dashboard");
    }
  });
});
