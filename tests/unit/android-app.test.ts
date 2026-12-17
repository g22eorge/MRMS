import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { DUUKAR_ANDROID_PACKAGE, assetLinksFor } from "@/lib/android-app";

const PRINT = "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99";

describe("/.well-known/assetlinks.json", () => {
  test("Duukar's address lists the app once it has a fingerprint", () => {
    const links = assetLinksFor("duukar.com", [PRINT]);
    expect(links).toHaveLength(1);
    expect(links[0].relation).toEqual(["delegate_permission/common.handle_all_urls"]);
    expect(links[0].target).toEqual({
      namespace: "android_app",
      package_name: DUUKAR_ANDROID_PACKAGE,
      sha256_cert_fingerprints: [PRINT],
    });
  });

  test("care lists no app: Eagle Info's shop is not in the Duukar app", () => {
    expect(assetLinksFor("care.eagleinfosolutions.com", [PRINT])).toEqual([]);
  });

  test("no fingerprint yet, no app listed", () => {
    expect(assetLinksFor("duukar.com", [])).toEqual([]);
  });

  test("the proxy lets Android read it without signing in", () => {
    const proxy = readFileSync(join(import.meta.dir, "..", "..", "proxy.ts"), "utf8");
    expect(proxy).toContain('"/.well-known/assetlinks.json"');
  });
});
