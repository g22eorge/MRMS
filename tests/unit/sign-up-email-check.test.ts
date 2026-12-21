import { beforeAll, describe, expect, test } from "bun:test";

import { compareCode, MAX_TRIES, newCode, parseStored, signUpEmailCheckOn, storedValue } from "@/lib/auth/sign-up-email-check";

beforeAll(() => {
  process.env.BETTER_AUTH_SECRET ??= "test-only-secret-for-sign-up-codes-0123456789";
});

const now = new Date("2026-12-21T10:00:00Z");
const later = new Date("2026-12-21T10:15:00Z");

describe("the email code a new sign-up must type", () => {
  test("is six digits", () => {
    for (let i = 0; i < 50; i += 1) expect(newCode()).toMatch(/^\d{6}$/);
  });

  test("is stored only as a hash, never as the code", () => {
    const value = storedValue("user_1", "123456");
    expect(value).not.toContain("123456");
    expect(parseStored(value)).toEqual({ hash: expect.any(String), tries: 0 });
  });

  test("opens the workspace when typed right, spaces allowed", () => {
    const stored = { value: storedValue("user_1", "123456"), expiresAt: later };
    expect(compareCode("user_1", "123456", stored, now)).toBe("ok");
    expect(compareCode("user_1", "123 456", stored, now)).toBe("ok");
  });

  test("is refused when wrong, short, or typed for another account", () => {
    const stored = { value: storedValue("user_1", "123456"), expiresAt: later };
    expect(compareCode("user_1", "654321", stored, now)).toBe("wrong");
    expect(compareCode("user_1", "12345", stored, now)).toBe("wrong");
    expect(compareCode("user_2", "123456", stored, now)).toBe("wrong");
  });

  test("stops working after 15 minutes", () => {
    const stored = { value: storedValue("user_1", "123456"), expiresAt: later };
    expect(compareCode("user_1", "123456", stored, new Date("2026-12-21T10:15:01Z"))).toBe("expired");
  });

  test("stops working after five wrong tries, even when then typed right", () => {
    const stored = { value: storedValue("user_1", "123456", MAX_TRIES), expiresAt: later };
    expect(compareCode("user_1", "123456", stored, now)).toBe("too_many");
  });

  test("with no code waiting, nothing opens", () => {
    expect(compareCode("user_1", "123456", null, now)).toBe("none");
    expect(compareCode("user_1", "123456", { value: "garbage", expiresAt: later }, now)).toBe("none");
  });
});

describe("whether the check runs", () => {
  test("runs when the server can send email", () => {
    expect(signUpEmailCheckOn({ RESEND_API_KEY: "re_x" } as NodeJS.ProcessEnv)).toBe(true);
  });
  test("is off with no mail key, since nobody could then sign up", () => {
    expect(signUpEmailCheckOn({} as NodeJS.ProcessEnv)).toBe(false);
  });
  test("can be switched off by the server's settings", () => {
    expect(signUpEmailCheckOn({ RESEND_API_KEY: "re_x", SIGNUP_EMAIL_CHECK: "off" } as NodeJS.ProcessEnv)).toBe(false);
  });
});
