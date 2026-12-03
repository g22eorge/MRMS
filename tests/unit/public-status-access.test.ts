import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

process.env.BETTER_AUTH_SECRET ||= "test-secret-for-status-pass";
const { phoneTailMatches, statusPassIsValid, statusPassValue } = await import("@/lib/public-status-access");

describe("the last four digits", () => {
  test("match the end of the number on file, however it is written", () => {
    expect(phoneTailMatches("+256 772 123-456", "3456")).toBe(true);
    expect(phoneTailMatches("0772123456", "3456")).toBe(true);
  });

  test("anything else is refused", () => {
    expect(phoneTailMatches("0772123456", "3457")).toBe(false);
    expect(phoneTailMatches("0772123456", "456")).toBe(false);
    expect(phoneTailMatches("0772123456", "23456")).toBe(false);
    expect(phoneTailMatches(null, "3456")).toBe(false);
    expect(phoneTailMatches("12", "0012")).toBe(false);
  });
});

describe("the pass a browser keeps", () => {
  test("opens the job it was issued for and no other", () => {
    const pass = statusPassValue("job_a");
    expect(statusPassIsValid("job_a", pass)).toBe(true);
    expect(statusPassIsValid("job_b", pass)).toBe(false);
    expect(statusPassIsValid("job_a", "")).toBe(false);
    expect(statusPassIsValid("job_a", undefined)).toBe(false);
  });
});

describe("the status page", () => {
  const source = readFileSync(join(import.meta.dir, "..", "..", "app/status/[...jobNumber]/page.tsx"), "utf8");

  test("reads the job's details only after the pass is checked", () => {
    const gate = source.indexOf("statusPassIsValid(gate.id, pass)");
    const details = source.indexOf("statusNote: true");
    expect(gate).toBeGreaterThan(0);
    expect(details).toBeGreaterThan(gate);
  });

  test("limits guesses per address and per job", () => {
    expect(source).toContain("status-unlock:");
    expect(source).toContain("status-unlock-job:");
  });
});
