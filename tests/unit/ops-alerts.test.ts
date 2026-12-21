/**
 * The owner hears of server errors and sign-in bursts, without a flood
 * (lib/ops-alerts.ts, owner 2026-12-21).
 */
import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";

const sent: Array<{ to: string; subject: string; lines: string[] }> = [];
mock.module("@/lib/email", () => ({
  sendOpsAlert: async (to: string, subject: string, lines: string[]) => {
    sent.push({ to, subject, lines });
    return true;
  },
}));

import { alertServerError, noteFailedSignIn, opsAlertTo, SIGN_IN_BURST } from "@/lib/ops-alerts";
import { setupTestDb, teardownTestDb } from "./helpers";

let db: Awaited<ReturnType<typeof setupTestDb>>;
beforeAll(async () => {
  db = await setupTestDb();
  process.env.OPS_ALERT_EMAIL = "owner@example.com";
});
afterAll(async () => {
  delete process.env.OPS_ALERT_EMAIL;
  await teardownTestDb();
});
beforeEach(async () => {
  sent.length = 0;
  await db.rateLimit.deleteMany({ where: { OR: [{ key: { startsWith: "ops-alert:" } }, { key: "signin-fail-all" }] } });
});

test("goes to OPS_ALERT_EMAIL, else the repair alert inbox, else nowhere", () => {
  expect(opsAlertTo({ OPS_ALERT_EMAIL: "a@x.ug", REPAIR_REQUEST_ALERT_EMAIL: "b@x.ug" } as NodeJS.ProcessEnv)).toBe("a@x.ug");
  expect(opsAlertTo({ REPAIR_REQUEST_ALERT_EMAIL: "b@x.ug" } as NodeJS.ProcessEnv)).toBe("b@x.ug");
  expect(opsAlertTo({} as NodeJS.ProcessEnv)).toBeNull();
});

test("a server error is emailed once a day, however often it happens", async () => {
  for (let i = 0; i < 3; i += 1) await alertServerError({ message: "boom", route: "/jobs", fingerprint: "fp-1" });
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toBe("owner@example.com");
  expect(sent[0].lines.join(" ")).toContain("/jobs");
  await alertServerError({ message: "other", route: "/sales", fingerprint: "fp-2" });
  expect(sent).toHaveLength(2);
});

test("no more than ten error emails a day in all", async () => {
  for (let i = 0; i < 15; i += 1) await alertServerError({ message: `e${i}`, route: "/x", fingerprint: `fp-many-${i}` });
  expect(sent).toHaveLength(10);
});

test("a burst of failed sign-ins is emailed once an hour", async () => {
  for (let i = 0; i < SIGN_IN_BURST.limit + 5; i += 1) await noteFailedSignIn(`someone${i}@example.com`, false);
  const bursts = sent.filter((m) => m.subject.includes("Many failed sign-ins"));
  expect(bursts).toHaveLength(1);
});

test("a paused account is emailed once an hour per account", async () => {
  await noteFailedSignIn("Staff@Example.com", true);
  await noteFailedSignIn("staff@example.com", true);
  const paused = sent.filter((m) => m.subject.includes("paused"));
  expect(paused).toHaveLength(1);
  expect(paused[0].lines[0]).toContain("staff@example.com");
});
