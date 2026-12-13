/**
 * Deleting a workspace also deletes its photo and logo files. The stores are
 * stand-ins: nothing here can reach a real one.
 */
import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

let refuse = false;
let confirms = true;
const uploadThing: string[] = [];
const blob: string[] = [];
mock.module("server-only", () => ({}));
mock.module("uploadthing/server", () => ({
  UTApi: class {
    async deleteFiles(keys: string[]) {
      if (refuse) return { success: false, deletedCount: 0 };
      if (!confirms) return { success: true, deletedCount: 0 };
      uploadThing.push(...keys);
      return { success: true, deletedCount: keys.length };
    }
  },
}));
mock.module("@vercel/blob", () => ({ put: async () => ({}), get: async () => null, list: async () => ({ blobs: [], hasMore: false }), del: async (refs: string[]) => { blob.push(...refs); } }));

import { purgeOrganisation } from "@/lib/workspace/purge";

import { createOrg, createTestJob, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
const saved = { ...process.env };

beforeAll(async () => {
  db = await setupTestDb();
  // A run that failed leaves its businesses behind, still "using" the same files.
  const stale = (await db.organization.findMany({ where: { name: { contains: "purge-files" } }, select: { id: true } })).map((o) => o.id);
  await db.photo.deleteMany({ where: { orgId: { in: stale } } });
  await db.documentBrandingSettings.deleteMany({ where: { orgId: { in: stale } } });
});
afterAll(async () => { process.env = { ...saved }; await teardownTestDb(); });
beforeEach(() => {
  refuse = false;
  confirms = true;
  uploadThing.length = 0;
  blob.length = 0;
  process.env.UPLOADTHING_TOKEN = "stand-in";
  process.env.BLOB_READ_WRITE_TOKEN = "stand-in";
});

async function shop(name: string, photos: Array<{ storageKey: string | null; url: string }>, logo?: string) {
  const orgId = (await createOrg(db, name)).id;
  const admin = await createUser(db, orgId, { role: "ADMIN" });
  const job = await createTestJob(db, orgId, admin.id);
  if (!job) throw new Error("no job");
  await db.photo.createMany({ data: photos.map((p) => ({ ...p, orgId, jobId: job.id })) });
  if (logo) await db.documentBrandingSettings.upsert({ where: { orgId }, create: { orgId, companyLogoKey: logo }, update: { companyLogoKey: logo } });
  await db.organization.update({ where: { id: orgId }, data: { isActive: false, deletionRequestedAt: new Date() } });
  return orgId;
}
const ut = (key: string) => ({ storageKey: key, url: `https://app.ufs.sh/f/${key}` });

test("photos and the logo go from both stores, and another business's file stays", async () => {
  const other = await shop("purge-files-other", [ut("theirs"), ut("shared")]);
  const orgId = await shop("purge-files", [
    ut("photo1"),
    ut("shared"),
    { storageKey: null, url: "https://app.ufs.sh/f/only-address" },
    { storageKey: "jobs/j1/a.jpg", url: "https://x.private.blob.vercel-storage.com/jobs/j1/a.jpg" },
  ], "logo1");

  expect(await purgeOrganisation(orgId)).toMatchObject({ filesDeleted: 4, filesLeft: [] });

  expect(uploadThing.sort()).toEqual(["logo1", "only-address", "photo1"]);
  expect(blob).toEqual(["jobs/j1/a.jpg"]);
  expect(await db.organization.findUnique({ where: { id: orgId } })).toBeNull();
  expect(await db.photo.count({ where: { orgId: other } })).toBe(2);
});

test("when storage refuses, the business is kept and deleting again works", async () => {
  const orgId = await shop("purge-files-refused", [ut("again")]);
  refuse = true;
  await expect(purgeOrganisation(orgId)).rejects.toThrow("the business was kept");
  expect(await db.photo.count({ where: { orgId } })).toBe(1);
  refuse = false;
  await purgeOrganisation(orgId);
  expect(uploadThing).toEqual(["again"]);
  expect(await db.organization.findUnique({ where: { id: orgId } })).toBeNull();
});

test("a file whose store is not connected is named, and does not hold up the deletion", async () => {
  delete process.env.BLOB_READ_WRITE_TOKEN;
  const orgId = await shop("purge-files-left", [ut("gone"), { storageKey: "jobs/j2/b.jpg", url: "https://x.private.blob.vercel-storage.com/jobs/j2/b.jpg" }]);
  expect(await purgeOrganisation(orgId)).toMatchObject({ filesDeleted: 1, filesLeft: ["jobs/j2/b.jpg"] });
  expect(await db.organization.findUnique({ where: { id: orgId } })).toBeNull();
});

test("files the store does not confirm are named", async () => {
  confirms = false;
  const orgId = await shop("purge-files-unconfirmed", [ut("unsure")]);
  expect(await purgeOrganisation(orgId)).toMatchObject({ filesDeleted: 0, filesLeft: ["unsure"] });
});

test("an old photo on the server's disk goes, and nothing outside the uploads folder can", async () => {
  const base = mkdtempSync(path.join(tmpdir(), "purge-files-"));
  process.env.UPLOADS_DIR = path.join(base, "uploads");
  mkdirSync(path.join(base, "uploads/jobs/j3"), { recursive: true });
  writeFileSync(path.join(base, "uploads/jobs/j3/c.jpg"), "x");
  writeFileSync(path.join(base, "outside.jpg"), "x");
  const disk = (url: string) => ({ storageKey: null, url });
  const orgId = await shop("purge-files-disk", [disk("/api/uploads/jobs/j3/c.jpg"), disk("/api/uploads/../outside.jpg")]);
  expect(await purgeOrganisation(orgId)).toMatchObject({ filesDeleted: 1, filesLeft: ["/api/uploads/../outside.jpg"] });
  expect(existsSync(path.join(base, "uploads/jobs/j3/c.jpg"))).toBe(false);
  expect(existsSync(path.join(base, "outside.jpg"))).toBe(true);
});

test("a business that was reactivated is not deleted, nor are its files", async () => {
  const orgId = await shop("purge-files-reactivated", [ut("keep")]);
  await db.organization.update({ where: { id: orgId }, data: { isActive: true, deletionRequestedAt: null } });
  await expect(purgeOrganisation(orgId)).rejects.toThrow("Only a deactivated workspace");
  expect(uploadThing).toEqual([]);
  expect(await db.photo.count({ where: { orgId } })).toBe(1);
});
