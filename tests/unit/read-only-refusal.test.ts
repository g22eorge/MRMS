import { describe, expect, test } from "bun:test";

import { assertOrgCanMutate } from "@/lib/org-write";
import { readOnlyMessage } from "@/lib/read-only-refusal";

const digestOf = (run: () => void) => {
  try {
    run();
  } catch (e) {
    return (e as Error & { digest?: string }).digest;
  }
  return undefined;
};

describe("a refused write says why, on the error page too", () => {
  // In production the framework strips an error's message before it reaches
  // the browser and keeps only its digest, so the reason travels in the digest.
  test("a read-only person is told their account is read-only", () => {
    const digest = digestOf(() =>
      assertOrgCanMutate({ access: { isSuspended: false, reason: null }, userRole: "OPS", userAccessMode: "READ_ONLY", kind: "GENERAL" }),
    );
    expect(readOnlyMessage(digest)).toBe("Your account is read-only, so nothing was changed. Ask an administrator if you need to make changes.");
  });

  test("a read-only workspace is told what ended", () => {
    const digest = digestOf(() =>
      assertOrgCanMutate({ access: { isSuspended: true, reason: "TRIAL_EXPIRED" }, userRole: "OPS", userAccessMode: "FULL", kind: "GENERAL" }),
    );
    expect(readOnlyMessage(digest)).toBe("Your trial has ended, so this workspace is read-only. Choose a plan, or carry on free, in Settings, Billing.");
  });

  test("any other error has no such message", () => {
    expect(readOnlyMessage("1571160907")).toBeNull();
    expect(readOnlyMessage(undefined)).toBeNull();
    expect(readOnlyMessage("READ_ONLY:NOT_A_REASON")).toBeNull();
  });
});
