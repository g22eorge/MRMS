/**
 * Issue #13: the outbox module owns every change to an OutboundMessage row.
 * Delivery receipts from the provider, discarding a message from the outbox
 * page and cancelling scheduled nudges go through it, not straight to the
 * table.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";

import {
  cancelScheduledMessages,
  discardMessage,
  recordProviderDeliveryStatus,
  sendMessage,
} from "@/lib/notifications/whatsapp-outbox";
import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let otherOrgId: string;
let jobId: string;
const LATER = () => new Date(Date.now() + 6 * 60 * 60 * 1000);

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `outbox-status-${Math.random().toString(36).slice(2, 8)}`)).id;
  otherOrgId = (await createOrg(db, `outbox-status-other-${Math.random().toString(36).slice(2, 8)}`)).id;
  const user = await createUser(db, orgId, { role: "ADMIN" });
  const job = await createTestJob(db, orgId, user.id);
  if (!job) throw new Error("could not create a test job");
  jobId = job.id;
});
afterAll(teardownTestDb);

async function queued(type: "READY_FOR_PICKUP_NUDGE_1" | "ADMIN_TEST", channel: "WHATSAPP" | "EMAIL" = "WHATSAPP") {
  const sent =
    channel === "EMAIL"
      ? await sendMessage({ channel, orgId, to: "a@example.invalid", subject: "s", body: "b", type, jobId, sendAt: LATER() })
      : await sendMessage({ channel, orgId, to: "+256700000901", body: "b", type, jobId, sendAt: LATER() });
  return sent.outboxId;
}

test("a provider delivery receipt is recorded on the message it names", async () => {
  const id = await queued("ADMIN_TEST");
  await db.outboundMessage.update({ where: { id }, data: { providerMessageId: `wamid.${id}` } });

  const updated = await recordProviderDeliveryStatus({
    providerMessageId: `wamid.${id}`,
    status: "delivered",
    at: new Date("2026-12-03T08:00:00Z"),
    errorCode: null,
    error: null,
  });

  expect(updated).toBe(1);
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id }, select: { providerDeliveryStatus: true, providerDeliveryAt: true, status: true } });
  expect(row.providerDeliveryStatus).toBe("delivered");
  expect(row.providerDeliveryAt?.toISOString()).toBe("2026-12-03T08:00:00.000Z");
  expect(row.status).toBe("PENDING");
});

test("discarding closes a message so it is never retried, only within its org", async () => {
  const id = await queued("ADMIN_TEST");
  expect(await discardMessage(otherOrgId, id)).toBe(false);
  expect((await db.outboundMessage.findUniqueOrThrow({ where: { id }, select: { status: true } })).status).toBe("PENDING");

  expect(await discardMessage(orgId, id)).toBe(true);
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id }, select: { status: true, lockedAt: true } });
  expect(row).toEqual({ status: "DEAD", lockedAt: null });
});

test("a sent message cannot be discarded", async () => {
  const id = await queued("ADMIN_TEST");
  await db.outboundMessage.update({ where: { id }, data: { status: "SENT" } });
  expect(await discardMessage(orgId, id)).toBe(false);
  expect((await db.outboundMessage.findUniqueOrThrow({ where: { id }, select: { status: true } })).status).toBe("SENT");
});

test("cancelling scheduled nudges closes only the matching unsent ones in the org", async () => {
  const nudge = await queued("READY_FOR_PICKUP_NUDGE_1");
  const emailNudge = await queued("READY_FOR_PICKUP_NUDGE_1", "EMAIL");
  const other = await queued("ADMIN_TEST");

  expect(await cancelScheduledMessages({ orgId: otherOrgId, jobId, types: ["READY_FOR_PICKUP_NUDGE_1"], channels: ["WHATSAPP", "EMAIL"] })).toBe(0);
  const cancelled = await cancelScheduledMessages({ orgId, jobId, types: ["READY_FOR_PICKUP_NUDGE_1"], channels: ["WHATSAPP"] });
  expect(cancelled).toBe(1);

  const status = async (id: string) => (await db.outboundMessage.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
  expect(await status(nudge)).toBe("DEAD");
  expect(await status(emailNudge)).toBe("PENDING");
  expect(await status(other)).toBe("PENDING");
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

test("only the outbox module writes OutboundMessage rows", () => {
  // The platform admin's test send records a closed row for the platform's own
  // WhatsApp account and may run with no organisation (commented there).
  const allowed = new Set(["lib/notifications/whatsapp-outbox.ts", "app/api/admin/whatsapp/send-test/route.ts"]);
  const offenders = [...files("app"), ...files("lib")]
    .filter((file) => !allowed.has(file))
    .filter((file) => /outboundMessage\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/.test(readFileSync(file, "utf8")));
  expect(offenders).toEqual([]);
});
