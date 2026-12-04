import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { twoStepRefusal } from "@/lib/auth/two-step-messages";

/**
 * Found on the running app: a wrong code at sign-in said "Your sign-in timed
 * out. Start again." although the sign-in was still good and the next code was
 * accepted. Both cases answer 401; the body's error code tells them apart.
 */
describe("what the sign-in code step says when a code is refused", () => {
  it("asks for another try on a wrong code", () => {
    expect(twoStepRefusal(401, "INVALID_CODE", "app")).toBe("That code isn't right. Codes change every 30 seconds.");
    expect(twoStepRefusal(401, "INVALID_BACKUP_CODE", "backup")).toBe("That backup code isn't right, or was already used.");
    expect(twoStepRefusal(401, undefined, "app")).toBe("That code isn't right. Codes change every 30 seconds.");
  });

  it("says to start again only when the sign-in has expired", () => {
    expect(twoStepRefusal(401, "INVALID_TWO_FACTOR_COOKIE", "app")).toBe("Your sign-in timed out. Start again.");
    expect(twoStepRefusal(401, "INVALID_TWO_FACTOR_COOKIE", "backup")).toBe("Your sign-in timed out. Start again.");
  });

  it("says to wait when there were too many attempts", () => {
    expect(twoStepRefusal(429, "INVALID_CODE", "app")).toBe("Too many attempts. Wait a few minutes.");
  });

  it("is what the form shows", () => {
    expect(readFileSync("app/(auth)/login/verify/verify-form.tsx", "utf8")).toContain("twoStepRefusal(res.status, body?.code, mode)");
  });
});
