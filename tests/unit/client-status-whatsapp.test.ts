/**
 * ADR-007: the org decides whether clients get WhatsApp status and approval
 * updates. Staff notification preferences used to: the update went out only
 * if some ADMIN or OPS user had "WhatsApp Alerts" on for themselves.
 */
import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";

const sent: Array<{ to: string; type: string; jobId?: string }> = [];
mock.module("@/lib/notifications/whatsapp-outbox", () => ({
  cancelScheduledMessages: async () => 0,
  sendMessage: async (input: { to: string; type: string; jobId?: string }) => {
    sent.push({ to: input.to, type: input.type, jobId: input.jobId });
    return { outboxId: "ob_test", status: "SENT" };
  },
}));

const { notifyStatusChange, notifyApprovalNeeded } = await import("@/lib/notifications");
const { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob } = await import("./helpers");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let jobId: string;
let clientPhone: string;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "client-status-wa")).id;
  const admin = await createUser(db, orgId, { role: "ADMIN" });
  // Staff preferences have no WhatsApp switch any more (ADR-007): saved
  // preferences of any shape do not affect what clients receive.
  await db.notificationPreferences.create({ data: { userId: admin.id, notifyStatusChange: false } });
  const job = await createTestJob(db, orgId, admin.id);
  if (!job) throw new Error("could not create a test job");
  jobId = job.id;
  const row = await db.job.findUniqueOrThrow({ where: { id: jobId }, select: { client: { select: { phone: true } } } });
  clientPhone = row.client.phone!;
});
afterAll(teardownTestDb);
beforeEach(() => {
  sent.length = 0;
});

async function setOrgSwitch(on: boolean) {
  await db.organization.update({ where: { id: orgId }, data: { clientStatusWhatsApp: on } });
}

test("with the org switch on, the client gets a status update whatever staff preferences say", async () => {
  await setOrgSwitch(true);
  await notifyStatusChange(orgId, jobId, "IN_REPAIR", "READY_FOR_PICKUP", "TEST-1", "Client");
  expect(sent.filter((m) => m.to === clientPhone && m.jobId === jobId)).toHaveLength(1);
});

test("with the org switch off, the client gets no status update", async () => {
  await setOrgSwitch(false);
  await notifyStatusChange(orgId, jobId, "IN_REPAIR", "READY_FOR_PICKUP", "TEST-1", "Client");
  expect(sent).toHaveLength(0);
});

test("the approval request follows the same switch", async () => {
  await setOrgSwitch(true);
  await notifyApprovalNeeded(orgId, jobId, "TEST-1", "Client", 120_000);
  expect(sent.filter((m) => m.to === clientPhone)).toHaveLength(1);

  sent.length = 0;
  await setOrgSwitch(false);
  await notifyApprovalNeeded(orgId, jobId, "TEST-1", "Client", 120_000);
  expect(sent).toHaveLength(0);
});

test("a new org has the switch on", async () => {
  const fresh = await createOrg(db, "client-status-wa-new");
  const row = await db.organization.findUniqueOrThrow({ where: { id: fresh.id }, select: { clientStatusWhatsApp: true } });
  expect(row.clientStatusWhatsApp).toBe(true);
});
