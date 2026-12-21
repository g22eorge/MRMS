import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { isSealed, isSealedWithCurrentKey, lastFour, reseal, seal, unseal } from "@/lib/crypto/secret-box";

const AUTH = "test-only-auth-secret-for-sealing-0123456789";
const DEDICATED = Buffer.alloc(32, 7).toString("base64");

describe("a business's provider key", () => {
  let saved: { auth?: string; key?: string };
  beforeEach(() => {
    saved = { auth: process.env.BETTER_AUTH_SECRET, key: process.env.DATA_ENCRYPTION_KEY };
    process.env.BETTER_AUTH_SECRET = AUTH;
    delete process.env.DATA_ENCRYPTION_KEY;
  });
  afterEach(() => {
    if (saved.auth === undefined) delete process.env.BETTER_AUTH_SECRET; else process.env.BETTER_AUTH_SECRET = saved.auth;
    if (saved.key === undefined) delete process.env.DATA_ENCRYPTION_KEY; else process.env.DATA_ENCRYPTION_KEY = saved.key;
  });

  test("is stored sealed and opens back to the same key", () => {
    const stored = seal("EAAG-real-meta-token");
    expect(stored).not.toContain("EAAG");
    expect(isSealed(stored)).toBe(true);
    expect(unseal(stored)).toBe("EAAG-real-meta-token");
  });

  test("is sealed differently each time, so two equal keys do not look equal", () => {
    expect(seal("same")).not.toBe(seal("same"));
  });

  test("leaves empty and missing keys as they are", () => {
    expect(seal("")).toBe("");
    expect(seal(null)).toBeNull();
    expect(unseal("")).toBe("");
    expect(unseal(null)).toBeNull();
  });

  test("still reads a plain key saved before encryption", () => {
    expect(unseal("atsk_plain_old_key")).toBe("atsk_plain_old_key");
  });

  test("refuses a sealed key that was changed", () => {
    const stored = seal("secret-value");
    const parts = stored.split(":");
    parts[parts.length - 1] = Buffer.from("other-value!").toString("base64url");
    expect(() => unseal(parts.join(":"))).toThrow();
  });

  test("refuses a sealed key when the server's secret changed", () => {
    const stored = seal("secret-value");
    process.env.BETTER_AUTH_SECRET = "a-different-secret-entirely-0123456789";
    expect(() => unseal(stored)).toThrow();
  });

  test("moves to DATA_ENCRYPTION_KEY once it is set, and older keys still open", () => {
    const old = seal("token-1");
    process.env.DATA_ENCRYPTION_KEY = DEDICATED;
    expect(isSealedWithCurrentKey(old)).toBe(false);
    expect(unseal(old)).toBe("token-1");
    const moved = reseal(old)!;
    expect(isSealedWithCurrentKey(moved)).toBe(true);
    expect(unseal(moved)).toBe("token-1");
  });

  test("seals a plain key on reseal and leaves a current one alone", () => {
    const sealedOnce = reseal("plain")!;
    expect(isSealed(sealedOnce)).toBe(true);
    expect(reseal(sealedOnce)).toBe(sealedOnce);
  });

  test("refuses a DATA_ENCRYPTION_KEY of the wrong length", () => {
    process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(16).toString("base64");
    expect(() => seal("x")).toThrow();
  });

  test("shows only its last four characters", () => {
    expect(lastFour("abcdefgh")).toBe("••••efgh");
    expect(lastFour("abc")).toBe("••••");
    expect(lastFour(null)).toBe("");
  });
});
