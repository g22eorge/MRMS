import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { DUUKAR_ANDROID_FINGERPRINTS, DUUKAR_ANDROID_PACKAGE, assetLinksFor } from "@/lib/android-app";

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

  test("the saved fingerprints are SHA-256 in the form Android reads", () => {
    expect(DUUKAR_ANDROID_FINGERPRINTS.length).toBeGreaterThan(0);
    for (const print of DUUKAR_ANDROID_FINGERPRINTS) expect(print).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    expect(assetLinksFor("duukar.com")[0].target.sha256_cert_fingerprints).toEqual([...DUUKAR_ANDROID_FINGERPRINTS]);
  });

  test("inside the installed app, pull-to-refresh and the end-of-page stretch are off", () => {
    const css = readFileSync("app/globals.css", "utf8");
    expect(css).toMatch(/@media \(display-mode: standalone\) \{\s*html,\s*body \{\s*overscroll-behavior-y: none;/);
  });

  test("the proxy lets Android read it without signing in", () => {
    const proxy = readFileSync(join(import.meta.dir, "..", "..", "proxy.ts"), "utf8");
    expect(proxy).toContain('"/.well-known/assetlinks.json"');
  });
});
