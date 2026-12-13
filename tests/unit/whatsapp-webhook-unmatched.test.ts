/**
 * Issue #16: an inbound WhatsApp on a business number that matches no
 * organisation is not stored. It used to be written with orgId null, where
 * no org's staff could ever see it, holding a client's number and text.
 */
import crypto from "node:crypto";

import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";

import * as realOrgConfig from "@/lib/org-whatsapp-config";

let ownedOrgId = "";
mock.module("@/lib/org-whatsapp-config", () => ({
  ...realOrgConfig,
  findOrgIdByWhatsAppPhoneNumberId: async (phoneNumberId: string) => (phoneNumberId === "PNID-OWNED" ? ownedOrgId : null),
}));

const { POST } = await import("@/app/api/webhooks/whatsapp/route");
const { setupTestDb, teardownTestDb, createOrg, createUser } = await import("./helpers");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
const run = Math.random().toString(36).slice(2, 10);

beforeAll(async () => {
  db = await setupTestDb();
  ownedOrgId = (await createOrg(db, `wa-inbound-${run}`)).id;
});
afterAll(teardownTestDb);

function inbound(phoneNumberId: string, wamid: string) {
  return {
    metadata: { phone_number_id: phoneNumberId },
    messages: [{ id: wamid, from: "256772000123", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "Is my laptop ready?" } }],
  };
}

test("a message on an owned number is stored under that org; one on an unknown number is not", async () => {
  const owned = `wamid.owned.${run}`;
  const unknown = `wamid.unknown.${run}`;
  const payload = { entry: [{ changes: [{ value: inbound("PNID-OWNED", owned) }, { value: inbound("PNID-NOBODY", unknown) }] }] };

  // Signed the way Meta signs it, so the route's signature check passes
  // whether or not this environment sets an app secret.
  const body = JSON.stringify(payload);
  const secret = "test-webhook-secret";
  process.env.WHATSAPP_WEBHOOK_APP_SECRET = secret;
  const signature = "sha256=" + crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");
  const res = await POST(
    new NextRequest("http://localhost/api/webhooks/whatsapp", { method: "POST", body, headers: { "x-hub-signature-256": signature } }),
  );
  const json = await res.json();

  expect(res.status).toBe(200);
  expect(json.inboundStored).toBe(1);
  expect(json.inboundUnmatched).toBe(1);

  const stored = await db.inboundMessage.findUnique({ where: { wamid: owned }, select: { orgId: true, body: true } });
  expect(stored).toEqual({ orgId: ownedOrgId, body: "Is my laptop ready?" });
  expect(await db.inboundMessage.findUnique({ where: { wamid: unknown } })).toBeNull();
});

test("every reply reaches someone, and never an outside technician", async () => {
  const org = ownedOrgId;
  const id: Record<string, string> = {};
  for (const role of ["ADMIN", "MANAGER", "FRONT_DESK", "SALES", "TECHNICIAN_INTERNAL", "TECHNICIAN_EXTERNAL"]) {
    id[role] = (await createUser(db, org, { role })).id;
  }
  const name = Object.fromEntries(Object.entries(id).map(([role, userId]) => [userId, role]));
  const branch = await db.branch.findFirst({ where: { orgId: org } })
    ?? await db.branch.create({ data: { orgId: org, name: "Main" } as never });

  async function alerted(phone: string, withJob: boolean, assignedToId: string | null) {
    const client = await db.client.create({ data: { orgId: org, fullName: "Amina Yusuf", phone } as never });
    if (withJob) {
      await db.job.create({ data: { orgId: org, branchId: branch.id, clientId: client.id, jobNumber: `TEST-WA-${run}-${phone}`, deviceType: "PHONE_ANDROID", brand: "HP", model: "x", issueDescription: "x", createdById: id.ADMIN, ...(assignedToId ? { assignedToId } : {}) } as never });
    }
    const value = inbound("PNID-OWNED", `wamid.${phone}.${run}`);
    value.messages[0]!.from = phone;
    const body = JSON.stringify({ entry: [{ changes: [{ value }] }] });
    const signature = "sha256=" + crypto.createHmac("sha256", "test-webhook-secret").update(body, "utf8").digest("hex");
    await db.notification.deleteMany({ where: { orgId: org } });
    await POST(new NextRequest("http://localhost/api/webhooks/whatsapp", { method: "POST", body, headers: { "x-hub-signature-256": signature } }));
    const rows = await db.notification.findMany({ where: { orgId: org }, select: { userId: true } });
    return rows.map((r) => name[r.userId]).sort();
  }

  expect(await alerted("256772000201", true, id.TECHNICIAN_INTERNAL!)).toEqual(["FRONT_DESK", "TECHNICIAN_INTERNAL"]);
  expect(await alerted("256772000202", true, id.TECHNICIAN_EXTERNAL!)).toEqual(["ADMIN", "FRONT_DESK", "MANAGER"]);
  expect(await alerted("256772000203", true, null)).toEqual(["ADMIN", "FRONT_DESK", "MANAGER"]);
  expect(await alerted("256772000204", false, null)).toEqual(["ADMIN", "FRONT_DESK", "MANAGER"]);
  // The front desk works at another branch, so it cannot be the one to answer.
  const other = await db.branch.create({ data: { orgId: org, name: "Other" } as never });
  await db.user.update({ where: { id: id.FRONT_DESK }, data: { branchId: other.id } });
  expect(await alerted("256772000205", true, id.TECHNICIAN_INTERNAL!)).toEqual(["ADMIN", "MANAGER", "TECHNICIAN_INTERNAL"]);
  // The front desk's old role name.
  await db.user.update({ where: { id: id.FRONT_DESK }, data: { branchId: null, role: "INTAKE" } });
  expect(await alerted("256772000206", true, id.TECHNICIAN_INTERNAL!)).toEqual(["FRONT_DESK", "TECHNICIAN_INTERNAL"]);
  await db.user.update({ where: { id: id.TECHNICIAN_INTERNAL }, data: { isActive: false } });
  expect(await alerted("256772000207", true, id.TECHNICIAN_INTERNAL!)).toEqual(["ADMIN", "FRONT_DESK", "MANAGER"]);
});
