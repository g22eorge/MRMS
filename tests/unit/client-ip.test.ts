import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { clientIpFrom } from "@/lib/client-ip";

function bag(values: Record<string, string>) {
  return { get: (name: string) => values[name.toLowerCase()] ?? null };
}

describe("clientIpFrom", () => {
  test("uses the address the proxy vouches for", () => {
    expect(clientIpFrom(bag({ "x-real-ip": "203.0.113.9", "x-forwarded-for": "1.2.3.4, 203.0.113.9" }))).toBe("203.0.113.9");
  });

  test("a caller-supplied forwarded entry never keys anything", () => {
    expect(clientIpFrom(bag({ "x-forwarded-for": "9.9.9.9, 8.8.8.8, 203.0.113.9" }))).toBe("203.0.113.9");
  });

  test("falls back to a sentinel", () => {
    expect(clientIpFrom(bag({}))).toBe("unknown");
  });
});

describe("one rule for the client address", () => {
  function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, out);
      else if (/\.(ts|tsx)$/.test(name)) out.push(path);
    }
    return out;
  }

  test("no file but lib/client-ip.ts reads the forwarding headers", () => {
    const root = join(import.meta.dir, "..", "..");
    const files = [...walk(join(root, "app")), ...walk(join(root, "lib")), join(root, "proxy.ts")];
    const offenders = files.filter(
      (file) => !file.endsWith("lib/client-ip.ts") && /["']x-(forwarded-for|real-ip)["']/i.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
