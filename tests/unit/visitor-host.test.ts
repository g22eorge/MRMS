import { describe, expect, it, mock } from "bun:test";

let sent: Record<string, string> = {};
mock.module("next/headers", () => ({ headers: async () => new Headers(sent) }));
const { visitorHost } = await import("../../lib/site-url");

describe("visitorHost", () => {
  it("is the visitor's address after a form redirects, not the server's own", async () => {
    sent = { host: "localhost:3000", "x-forwarded-host": "care.eagleinfosolutions.com" };
    expect(await visitorHost()).toBe("care.eagleinfosolutions.com");
  });

  it("falls back to the host when there is no proxy", async () => {
    sent = { host: "localhost:3000" };
    expect(await visitorHost()).toBe("localhost:3000");
  });
});
