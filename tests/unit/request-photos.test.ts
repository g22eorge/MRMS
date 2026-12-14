/**
 * Photos a client attaches to a repair request: who may add one, where they
 * go, and when they are deleted. The stores are stand-ins.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";

const deleted: string[] = [];
mock.module("server-only", () => ({}));
mock.module("uploadthing/server", () => ({
  UTApi: class {
    async uploadFiles(file: File) { return { data: { key: `up-${file.name}`, ufsUrl: `https://a.ufs.sh/f/up-${file.name}` }, error: null }; }
    async deleteFiles(keys: string | string[]) { deleted.push(...[keys].flat()); return { success: true, deletedCount: [keys].flat().length }; }
  },
}));
process.env.BETTER_AUTH_SECRET ??= "request-photo-tests-secret-not-for-production";

import { NextRequest } from "next/server";

import { createOrg, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

const { requestFromPhotoToken, requestPhotoToken } = await import("@/lib/repair-requests/photo-token");
const { pruneRequestPhotos } = await import("@/lib/repair-requests/photos");
const { convertRepairRequest } = await import("@/lib/repair-requests/convert");
const { deleteRepairRequest } = await import("@/lib/repair-requests/delete");
const { organisationFiles } = await import("@/lib/workspace/stored-files");
const { POST } = await import("@/app/api/repair-requests/photos/route");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
const saved = { ...process.env };
const DAY = 86_400_000;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "request-photos")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(async () => {
  process.env = { ...saved };
  // Other tests read every stored photo on record.
  await db.repairRequestPhoto.deleteMany({ where: { orgId } });
  await db.photo.deleteMany({ where: { orgId } });
  await teardownTestDb();
});
beforeEach(async () => {
  process.env.UPLOADTHING_TOKEN = "stand-in";
  deleted.length = 0;
  await db.rateLimit.deleteMany({ where: { key: { startsWith: "request-photo:" } } });
});

let count = 0;
async function newRequest(status: "PENDING_FRONT_DESK" | "REJECTED" = "PENDING_FRONT_DESK") {
  count += 1;
  return db.repairRequest.create({
    data: {
      orgId, branchId: await mainBranch(db, orgId), requestNumber: `RP-${Date.now()}-${count}`, requestStatus: status, customerName: "Photo Person",
      phone: `+25670000${String(1000 + count)}`, deviceType: "MAC", brand: "Apple", problemDescription: "x", handoverMethod: "SELF_DROPOFF",
    },
  });
}
const keep = (requestId: string, storageKey: string, uploadedAt = new Date()) =>
  db.repairRequestPhoto.create({ data: { requestId, orgId, storageKey, url: `https://a.ufs.sh/f/${storageKey}`, mimeType: "image/png", uploadedAt } });

function send(token: string, file = new File([PNG], "a.png", { type: "image/png" })) {
  const body = new FormData();
  body.set("file", file);
  return POST(new NextRequest("http://localhost/api/repair-requests/photos", { method: "POST", headers: { "x-photo-token": token }, body }));
}

describe("the token that lets a visitor add photos", () => {
  test("names its own request, for an hour, and cannot be altered", () => {
    const now = Date.now();
    const token = requestPhotoToken("req1", now);
    expect(requestFromPhotoToken(token, now + 59 * 60_000)).toBe("req1");
    expect(requestFromPhotoToken(token, now + 61 * 60_000)).toBeNull();
    expect(requestFromPhotoToken(token.replace("req1", "req2"), now)).toBeNull();
    const [id, until, signature] = token.split(".");
    expect(requestFromPhotoToken(`${id}.${Number(until) + DAY}.${signature}`, now)).toBeNull();
    for (const bad of ["", "req1", "a.b", `${token}.x`]) expect(requestFromPhotoToken(bad, now)).toBeNull();
  });
});

describe("adding photos", () => {
  test("keeps three and refuses a fourth, even when they arrive together", async () => {
    const request = await newRequest();
    const token = requestPhotoToken(request.id);
    const answers = await Promise.all([1, 2, 3, 4, 5].map(() => send(token)));
    expect(answers.map((a) => a.status).sort()).toEqual([200, 200, 200, 409, 409]);
    const photos = await db.repairRequestPhoto.findMany({ where: { requestId: request.id } });
    expect(photos).toHaveLength(3);
    expect(photos.every((p) => p.orgId === orgId)).toBe(true);
    // A refused photo that had been stored is taken away again.
    for (const key of deleted) expect(photos.map((p) => p.storageKey)).not.toContain(key);
  });

  test("refuses a stranger, a file that is not a photo, and a request that is already a job", async () => {
    const request = await newRequest();
    expect((await send("made.up.token")).status).toBe(403);
    const token = requestPhotoToken(request.id);
    expect((await send(token, new File(["<svg/>"], "a.svg", { type: "image/svg+xml" }))).status).toBe(400);
    expect((await send(token, new File(["not a picture"], "a.png", { type: "image/png" }))).status).toBe(400);
    await convertRepairRequest({ orgId, requestId: request.id, actorUserId: userId });
    expect((await send(token)).status).toBe(409);
    expect(await db.repairRequestPhoto.count({ where: { requestId: request.id } })).toBe(0);
  });
});

test("photos go to the job the request becomes", async () => {
  const request = await newRequest();
  await keep(request.id, "to-job-1");
  await keep(request.id, "to-job-2");
  const result = await convertRepairRequest({ orgId, requestId: request.id, actorUserId: userId });
  if (result.status !== "CONVERTED") throw new Error(result.status);
  const photos = await db.photo.findMany({ where: { jobId: result.jobId }, orderBy: { storageKey: "asc" } });
  expect(photos.map((p) => [p.storageKey, p.label, p.visibility, p.orgId])).toEqual([
    ["to-job-1", "before", "CLIENT", orgId], ["to-job-2", "before", "CLIENT", orgId],
  ]);
  expect(await db.repairRequestPhoto.count({ where: { requestId: request.id } })).toBe(0);
  const log = await db.auditLog.findFirst({ where: { orgId, jobId: result.jobId, action: "JOB_CREATED" } });
  expect(JSON.parse(log!.detail!).clientPhotos).toBe(2);
});

test("after 30 days, photos of a request that never became a job are deleted, and no others", async () => {
  const now = new Date();
  const rejected = await newRequest("REJECTED");
  const waiting = await newRequest();
  const became = await newRequest();
  await keep(rejected.id, "old-rejected", new Date(now.getTime() - 31 * DAY));
  await keep(rejected.id, "new-rejected", new Date(now.getTime() - 29 * DAY));
  await keep(waiting.id, "old-waiting", new Date(now.getTime() - 40 * DAY));
  await keep(became.id, "old-job", new Date(now.getTime() - 40 * DAY));
  await convertRepairRequest({ orgId, requestId: became.id, actorUserId: userId });

  expect(await pruneRequestPhotos(now)).toEqual({ deleted: 2, filesLeft: 0 });
  expect(deleted.sort()).toEqual(["old-rejected", "old-waiting"]);
  expect(await db.photo.count({ where: { storageKey: "old-job" } })).toBe(1);
  expect(await db.repairRequest.count({ where: { id: { in: [rejected.id, waiting.id] } } })).toBe(2);
});

test("deleting a business takes its requests' photos with it", async () => {
  const request = await newRequest();
  await keep(request.id, "in-a-business");
  expect(await organisationFiles(db, orgId)).toContain("in-a-business");
});

describe("deleting a request", () => {
  const message = (repairRequestId: string, body: string) =>
    db.outboundMessage.create({ data: { orgId, repairRequestId, channel: "WHATSAPP", type: "REPAIR_REQUEST_CONFIRMATION", to: "x", body, status: "FAILED" } });

  test("refuses while its job exists, whatever its status says", async () => {
    const request = await newRequest();
    const made = await convertRepairRequest({ orgId, requestId: request.id, actorUserId: userId });
    expect(await deleteRepairRequest(orgId, request.id)).toBe("HAS_JOB");
    await db.repairRequest.update({ where: { id: request.id }, data: { requestStatus: "APPROVED" } });
    expect(await deleteRepairRequest(orgId, request.id)).toBe("HAS_JOB");
    expect(await deleteRepairRequest("another-business", request.id)).toBe("NOT_FOUND");

    if (made.status !== "CONVERTED") throw new Error(made.status);
    await db.job.delete({ where: { id: made.jobId } });
    expect(await deleteRepairRequest(orgId, request.id)).toBe("DELETED");
  });

  test("its photos go, and its waiting messages stop, except one about another device too", async () => {
    const request = await newRequest();
    const other = await newRequest();
    await db.repairRequest.update({ where: { id: other.id }, data: { phone: request.phone } });
    await db.repairRequest.update({ where: { id: request.id }, data: { requestStatus: "CONVERTED_TO_JOB", linkedJobId: "a-deleted-job" } });
    await keep(request.id, "goes-with-request");
    const alone = await message(request.id, `Received ${request.requestNumber}`);
    const shared = await message(request.id, `Received ${request.requestNumber} and ${other.requestNumber}`);
    expect(await deleteRepairRequest(orgId, request.id)).toBe("DELETED");
    expect(deleted).toEqual(["goes-with-request"]);
    const status = async (id: string) => (await db.outboundMessage.findUniqueOrThrow({ where: { id } })).status;
    expect([await status(alone.id), await status(shared.id)]).toEqual(["DEAD", "FAILED"]);
  });
});
