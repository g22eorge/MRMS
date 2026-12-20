/**
 * A page read that falls back still says so in the error log (owner,
 * 2026-12-20): staff were shown zeros with nobody told.
 */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { readFailed } from "@/lib/read-failed";

test("gives the fallback back", async () => {
  const value = await Promise.reject(new Error("connection lost")).catch(readFailed("test/page", 0));
  expect(value).toBe(0);
});

test("the busiest money and work reads no longer fall back to empty", () => {
  expect(readFileSync("lib/commercial/payables-digest.ts", "utf8")).not.toContain(".catch(() => [])");
  const technicians = readFileSync("app/(app)/technicians/page.tsx", "utf8");
  const openJobs = technicians.slice(technicians.indexOf("const openJobs = await prisma.job.findMany("), technicians.indexOf("const isReady"));
  expect(openJobs).not.toContain(".catch(");
});
