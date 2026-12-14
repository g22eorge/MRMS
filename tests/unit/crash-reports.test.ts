/** A page that crashes in somebody's browser reaches the console, and nothing private does. */
import { beforeEach, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";

const recorded: Array<{ message: string; context: Record<string, unknown> }> = [];
const emails: string[][] = [];
const counts = new Map<string, number>();
const later: Array<() => Promise<void>> = [];
const real = await import("@/lib/error-events");
mock.module("@/lib/error-events", () => ({ ...real, recordErrorEvent: async (error: Error, context: Record<string, unknown>) => { recorded.push({ message: error.message, context }); } }));
mock.module("@/lib/email", () => ({ sendCrashAlert: async (...args: string[]) => { emails.push(args); return true; } }));
mock.module("@/lib/rate-limit", () => ({
  checkRateLimit: async (key: string, { limit }: { limit: number }) => {
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return { allowed: counts.get(key)! <= limit, retryAfterMs: 1000 };
  },
  rateLimitHeaders: () => ({}),
}));
const nextServer = await import("next/server");
mock.module("next/server", () => ({ ...nextServer, after: (work: () => Promise<void>) => { later.push(work); } }));

const { POST } = await import("@/app/api/crash/route");
const { readCrashReport, routeOf, withoutLinks } = await import("@/lib/crash-reports");
const { shouldReportCrash } = await import("@/lib/client-crash");

beforeEach(() => {
  recorded.length = emails.length = later.length = 0;
  counts.clear();
  process.env.REPAIR_REQUEST_ALERT_EMAIL = "owner@example.invalid";
});

async function report(body: unknown, headers: Record<string, string> = {}) {
  const answer = await POST(new NextRequest("http://localhost/api/crash", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }));
  for (const work of later.splice(0)) await work();
  return answer.status;
}

describe("what is kept", () => {
  test("no address, number, link or secret", () => {
    const crash = readCrashReport({
      message: "Failed for jane@example.com +256772000111, see https://evil.example/x",
      stack: "at x (jane@example.com)",
      path: "/invite/Ab3dEf6hIj9kLm2nOp5qRs8t?token=secret",
    })!;
    expect(crash.message).toBe("Failed for (address) (number), see (link)");
    expect(crash.stack).not.toContain("jane@example.com");
    expect(crash.path).toBe("/invite/[id]");
  });

  test("an iPhone's stack trace is still readable", () => {
    const stack = "render@https://care.example/_next/chunk.js:1:2345\nmap@[native code]";
    expect(readCrashReport({ message: "x", stack })!.stack).toBe(stack);
  });

  test("a stranger cannot put a link in the email", () => {
    for (const path of ["/https://evil.example/login", "//evil.example", "https://evil.example"]) expect(readCrashReport({ message: "x", path })!.path).toBeNull();
    expect(withoutLinks("go to evil.example/login")).toBe("go to evil . example/login");
  });

  test("two jobs' pages failing the same way are one crash", () => {
    const on = (path: string) => readCrashReport({ message: "Cannot read 'map'", path })!;
    expect(routeOf("/jobs/EIS-JOB-2026-12-0009")).toBe("/jobs/[id]");
    expect(on("/jobs/EIS-JOB-2026-12-0009").fingerprint).toBe(on("/jobs/EIS-JOB-2026-12-0010").fingerprint);
    expect(on("/jobs/EIS-JOB-2026-12-0009").fingerprint).not.toBe(on("/clients").fingerprint);
  });

  test("nothing that is not a report", () => {
    for (const body of [null, "x", {}, { message: " " }, { message: 5 }]) expect(readCrashReport(body)).toBeNull();
  });
});

describe("the route", () => {
  const crash = { message: "Cannot read 'map'", stack: "at History", path: "/jobs/EIS-1" };

  test("records every crash and emails the same one once", async () => {
    expect(await report(crash)).toBe(204);
    expect(await report({ ...crash, path: "/jobs/EIS-2" })).toBe(204);
    expect(recorded).toHaveLength(2);
    expect(recorded[0].context).toEqual({ route: "/jobs/[id]", path: "/jobs/EIS-1", kind: "browser" });
    expect(emails).toEqual([["owner@example.invalid", "/jobs/[id]", "Cannot read 'map'"]]);
  });

  test("emails at most five different crashes in a day", async () => {
    for (const word of ["a", "b", "c", "d", "e", "f", "g"]) await report({ ...crash, message: `broke ${word}` }, { "x-real-ip": `10.0.0.${word.charCodeAt(0)}` });
    expect(recorded).toHaveLength(7);
    expect(emails).toHaveLength(5);
  });

  test("one visitor cannot use up the day's emails", async () => {
    for (const word of ["a", "b", "c", "d"]) await report({ ...crash, message: `broke ${word}` });
    expect(emails).toHaveLength(2);
    await report({ ...crash, message: "broke e" }, { "x-real-ip": "10.0.0.9" });
    expect(emails).toHaveLength(3);
  });

  test("refuses another site, too much, and nonsense", async () => {
    expect(await report(crash, { "sec-fetch-site": "cross-site" })).toBe(403);
    expect(await report(JSON.stringify({ ...crash, extra: "x".repeat(20_000) }))).toBe(413);
    expect(await report("not json")).toBe(400);
    for (let i = 0; i < 25; i += 1) await report(crash);
    expect(await report(crash)).toBe(429);
    expect(recorded.length).toBeLessThanOrEqual(20);
  });
});

test("only the browser's own failures are reported", () => {
  expect(shouldReportCrash(new Error("boom"))).toBe(true);
  expect(shouldReportCrash(Object.assign(new Error("server"), { digest: "123" }))).toBe(false);
  expect(shouldReportCrash(new Error("Failed to find Server Action \"x\""))).toBe(false);
  expect(shouldReportCrash(null)).toBe(false);
});

test("every screen a crash can end on reports it", () => {
  for (const file of ["components/page-state/PageErrorState.tsx", "app/error.tsx", "app/global-error.tsx", "app/(auth)/error.tsx", "app/(platform)/error.tsx"]) {
    expect(readFileSync(file, "utf8"), file).toContain("useReportCrash(error)");
  }
});
