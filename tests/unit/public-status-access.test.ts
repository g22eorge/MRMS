import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

process.env.BETTER_AUTH_SECRET ||= "test-secret-for-status-pass";
const { normalizeJobNumberInput, phoneTailMatches, statusPassIsValid, statusPassValue, statusPathFor } =
  await import("@/lib/public-status-access");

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

  test("unlocks through the shared check", () => {
    expect(source).toContain("unlockJobStatus(jobNumber, digits)");
  });
});

describe("the shared check", () => {
  const source = readFileSync(join(import.meta.dir, "..", "..", "lib/public-status-unlock.ts"), "utf8");

  test("limits guesses per address and per job before reading the job", () => {
    const limit = source.indexOf("status-unlock-job:");
    expect(source).toContain("status-unlock:");
    expect(limit).toBeGreaterThan(0);
    expect(source.indexOf("prisma.job.findUnique")).toBeGreaterThan(limit);
  });
});

describe("the Track your repair form", () => {
  const source = readFileSync(join(import.meta.dir, "..", "..", "app/status/page.tsx"), "utf8");

  test("asks for the same four digits through the same check", () => {
    expect(source).toContain("unlockJobStatus(jobNumber, digits)");
    expect(source).not.toContain("prisma.");
    expect(source).not.toContain("cookies()");
  });

  test("takes a job number however it is typed or pasted", () => {
    expect(normalizeJobNumberInput("  eis/job/2026/11/0005 ")).toBe("EIS/JOB/2026/11/0005");
    expect(normalizeJobNumberInput("EIS / JOB / 2026 / 11 / 0005")).toBe("EIS/JOB/2026/11/0005");
    expect(normalizeJobNumberInput("https://care.eagleinfosolutions.com/status/EIS/JOB/2026/11/0005"))
      .toBe("EIS/JOB/2026/11/0005");
    expect(normalizeJobNumberInput("https://care.eagleinfosolutions.com/status/EIS%2FJOB%2F2026%2F11%2F0005?locked=wrong"))
      .toBe("EIS/JOB/2026/11/0005");
    expect(normalizeJobNumberInput("")).toBe("");
  });

  test("sends the client to the job's own page", () => {
    expect(statusPathFor("EIS/JOB/2026/11/0005")).toBe("/status/EIS/JOB/2026/11/0005");
  });
});
