/**
 * Finding and deleting stored files that nothing uses. The stores are
 * stand-ins: nothing here can reach a real one.
 */
import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";

const DAY = 86_400_000;
const uuid = "0b8f8a52-1f0e-4c7e-9a55-0d3a6b2f4c11";
type UtFile = { key: string; name: string; size: number; status: string; uploadedAt: number };
let utFiles: UtFile[] = [];
let blobs: Array<{ url: string; pathname: string; size: number; uploadedAt: Date }> = [];
const deletedKeys: string[] = [];
const deletedBlobs: string[] = [];
let broken = false;
mock.module("server-only", () => ({}));
mock.module("uploadthing/server", () => ({
  UTApi: class {
    async listFiles({ limit, offset }: { limit: number; offset: number }) {
      if (broken && offset > 0) throw new Error("no answer");
      return { files: utFiles.slice(offset, offset + limit), hasMore: offset + limit < utFiles.length };
    }
    async deleteFiles(keys: string[]) {
      deletedKeys.push(...keys);
      return { success: true, deletedCount: keys.length };
    }
  },
}));
mock.module("@vercel/blob", () => ({
  put: async () => ({}), get: async () => null,
  del: async (refs: string[]) => { deletedBlobs.push(...refs); },
  list: async ({ cursor }: { cursor?: string }) => {
    const at = Number(cursor ?? 0);
    return { blobs: blobs.slice(at, at + 1), hasMore: at + 1 < blobs.length, cursor: String(at + 1) };
  },
}));

import { createOrg, createTestJob, createUser, setupTestDb, teardownTestDb } from "./helpers";

const { deleteLeftoverFiles, findLeftoverFiles, onLiveSite } = await import("@/lib/platform/leftover-files");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
const saved = { ...process.env };
const recorded: string[] = [];
const record = async (refs: string[]) => { recorded.push(...refs); return true; };
const old = Date.now() - 30 * DAY;
const ut = (key: string, over: Partial<UtFile> = {}): UtFile => ({ key, name: `job1-1760000000000-${uuid}.jpg`, size: 10, status: "Uploaded", uploadedAt: old, ...over });
const blob = (pathname: string) => ({ url: `https://x.private.blob.vercel-storage.com/${pathname}`, pathname, size: 5, uploadedAt: new Date(old) });

beforeAll(async () => {
  db = await setupTestDb();
  const orgId = (await createOrg(db, "leftover-files")).id;
  const admin = await createUser(db, orgId, { role: "ADMIN" });
  const job = await createTestJob(db, orgId, admin.id);
  if (!job) throw new Error("no job");
  await db.photo.createMany({
    data: [
      { orgId, jobId: job.id, storageKey: "used-key", url: "https://a.ufs.sh/f/used-key" },
      { orgId, jobId: job.id, storageKey: null, url: "https://a.ufs.sh/f/used-address" },
      { orgId, jobId: job.id, storageKey: "jobs/j1/used.jpg", url: "https://x.private.blob.vercel-storage.com/jobs/j1/used.jpg" },
    ],
  });
  await db.documentBrandingSettings.upsert({ where: { orgId }, create: { orgId, companyLogoUrl: "https://a.ufs.sh/f/used-logo" }, update: { companyLogoUrl: "https://a.ufs.sh/f/used-logo" } });
});
afterAll(async () => { process.env = { ...saved }; await teardownTestDb(); });
beforeEach(() => {
  process.env.UPLOADTHING_TOKEN = "stand-in";
  process.env.BLOB_READ_WRITE_TOKEN = "stand-in";
  Object.assign(process.env, { NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "https://care.eagleinfosolutions.com" });
  broken = false;
  recorded.length = 0;
  deletedKeys.length = 0;
  deletedBlobs.length = 0;
  utFiles = [ut("used-key"), ut("used-address"), ut("used-logo"), ut("gone1"), ut("new", { uploadedAt: Date.now() - DAY }), ut("foreign", { name: "holiday.jpg" })];
  blobs = [blob("jobs/j1/used.jpg"), blob("jobs/j9/gone.jpg"), blob("backups/db.dump")];
});

test("only old files named by this app that nothing uses are offered", async () => {
  const found = await findLeftoverFiles();
  expect(found.files.map((f) => f.id).sort()).toEqual(["blob:jobs/j9/gone.jpg", "ut:gone1"]);
  expect(found).toMatchObject({ inUse: 4, skipped: 3, bytes: 15, notOurs: [] });
});

test("deletes exactly those, and refuses when the list is no longer the one agreed to", async () => {
  await expect(deleteLeftoverFiles(1, record)).rejects.toThrow("The list has changed");
  expect([...deletedKeys, ...deletedBlobs]).toEqual([]);
  await expect(deleteLeftoverFiles(2, async () => false)).rejects.toThrow("nothing was deleted");
  expect([...deletedKeys, ...deletedBlobs]).toEqual([]);
  expect(await deleteLeftoverFiles(2, record)).toMatchObject({ deleted: 2, left: [], unconfirmed: 0 });
  expect(recorded).toHaveLength(2);
  expect(deletedKeys).toEqual(["gone1"]);
  expect(deletedBlobs).toEqual(["https://x.private.blob.vercel-storage.com/jobs/j9/gone.jpg"]);
});

test("a store with no file matching a record is left alone: it is another database's", async () => {
  utFiles = [ut("live1"), ut("live2")];
  const found = await findLeftoverFiles();
  expect(found.notOurs).toEqual(["UploadThing"]);
  expect(found.files.map((f) => f.store)).toEqual(["Vercel Blob"]);
});

test("a store that stops answering part way gives no list at all", async () => {
  utFiles = [...utFiles, ...Array.from({ length: 600 }, (_, i) => ut(`x${i}`))];
  broken = true;
  await expect(findLeftoverFiles()).rejects.toThrow("no answer");
});

test("an old copy of the records offers nothing: storage has newer files than it knows", async () => {
  const dates = await db.photo.findMany({ select: { id: true, uploadedAt: true } });
  await db.photo.updateMany({ data: { uploadedAt: new Date(old - 10 * DAY) } });
  try {
    expect(await findLeftoverFiles()).toMatchObject({ files: [], notOurs: ["UploadThing", "Vercel Blob"] });
  } finally {
    for (const { id, uploadedAt } of dates) await db.photo.update({ where: { id }, data: { uploadedAt } });
  }
});

test("only the live site looks or deletes", async () => {
  const live = { NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "https://app.eagleinfosolutions.com" };
  expect(onLiveSite(live)).toBe(true);
  expect(onLiveSite({ ...live, NODE_ENV: "development" })).toBe(false);
  for (const url of ["http://localhost:3000", "https://eagleinfosolutions.com.evil.test", "https://noteagleinfosolutions.com", ""]) {
    expect(onLiveSite({ ...live, NEXT_PUBLIC_APP_URL: url })).toBe(false);
  }
  Object.assign(process.env, { NEXT_PUBLIC_APP_URL: "http://localhost:3000" });
  await expect(deleteLeftoverFiles(2, record)).rejects.toThrow("live site");
  expect([...deletedKeys, ...deletedBlobs, ...recorded]).toEqual([]);
});
