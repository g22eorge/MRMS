import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { isKnownAddress, KNOWN_TOP_SEGMENTS } from "@/lib/nav/known-sections";

/**
 * A signed-out visitor who mistypes an address was asked to sign in, and only
 * then told the page does not exist. Unknown addresses now get the not-found
 * page straight away; every address the app does serve still asks for sign-in.
 */
function topSegments(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (!statSync(join(dir, name)).isDirectory()) continue;
    if (name.startsWith("(")) found.push(...topSegments(join(dir, name)));
    else if (!name.startsWith("_") && !name.startsWith("[")) found.push(name);
  }
  return found;
}

// A redirect's first word is a section. A file, like /favicon.ico, is not.
const SOURCE = /source:\s*"\/([a-z0-9-]+)(?=["/:])/g;

describe("which addresses the app serves", () => {
  it("knows every section folder under app/", () => {
    const missing = topSegments("app").filter((segment) => !KNOWN_TOP_SEGMENTS.has(segment));
    expect(missing).toEqual([]);
  });

  it("knows every redirect source in next.config", () => {
    const config = readFileSync(readdirSync(".").find((f) => f.startsWith("next.config."))!, "utf8");
    const sources = [...config.matchAll(SOURCE)].map((m) => m[1]);
    expect(sources.length).toBeGreaterThan(3);
    expect(sources.filter((segment) => !KNOWN_TOP_SEGMENTS.has(segment))).toEqual([]);
  });

  it("lists nothing the app does not serve", () => {
    const real = new Set(topSegments("app"));
    const config = readFileSync(readdirSync(".").find((f) => f.startsWith("next.config."))!, "utf8");
    for (const m of config.matchAll(SOURCE)) real.add(m[1]);
    expect([...KNOWN_TOP_SEGMENTS].filter((segment) => !real.has(segment))).toEqual([]);
  });

  it("tells a served address from a mistyped one", () => {
    for (const path of ["/", "/jobs", "/jobs/abc123", "/Settings/users", "/api/anything", "/documents/invoices"]) {
      expect(isKnownAddress(path)).toBe(true);
    }
    for (const path of ["/job", "/no-such-page", "/wp-admin", "/jobs2/1", "/.env"]) {
      expect(isKnownAddress(path)).toBe(false);
    }
  });

  it("is asked by the proxy only for a signed-out visitor, before the sign-in redirect", () => {
    const proxy = readFileSync("proxy.ts", "utf8");
    const gate = proxy.indexOf("if (!session) {");
    const check = proxy.indexOf("if (!isKnownAddress(pathname)) return NextResponse.next();");
    const redirect = proxy.indexOf('new URL("/login", req.url)');
    expect(gate).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(gate);
    expect(redirect).toBeGreaterThan(check);
  });
});
