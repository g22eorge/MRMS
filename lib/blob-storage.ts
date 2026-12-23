import "server-only";

import { randomUUID } from "crypto";
import { rm } from "fs/promises";
import path from "path";

import { put, del, get, list } from "@vercel/blob";
import { UTApi } from "uploadthing/server";

import { getUploadsRoot } from "@/lib/storage";

/**
 * Repair-photo storage. New uploads go to UploadThing when UPLOADTHING_TOKEN is
 * set, otherwise to Vercel Blob. Blob objects are private; UploadThing objects
 * are public-read (its free tier refuses private files), so their URL is a
 * bearer capability the app never hands to a browser. Every read is streamed
 * through /api/photos/[id], which enforces authorisation either way.
 *
 * Both backends stay readable at once so photos uploaded before the switch keep
 * working without a migration; reads are routed per photo by its stored key.
 * Guarded so the app degrades cleanly when neither backend is configured.
 */

// HEIC/HEIF is what an iPhone produces by default, so it is accepted and
// converted to JPEG on the way in (see uploadJobImage) — browsers cannot decode
// HEIC, so storing it as-is would mean photos that upload but never display.
// Limits live in lib/upload-limits.ts (dependency-free) so tests can import them.
import { ALLOWED_TYPES, MAX_BYTES, LOGO_MAX_BYTES, hasValidImageSignature, isHeicType, BILL_FILE_MAX_BYTES, BILL_FILE_TYPES, hasValidBillFileSignature } from "./upload-limits";
export { ALLOWED_TYPES, MAX_BYTES, LOGO_MAX_BYTES, hasValidImageSignature };

export function blobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export function uploadthingConfigured(): boolean {
  return Boolean(process.env.UPLOADTHING_TOKEN);
}

/** True when photos can be stored at all (either backend). */
export function photoStorageConfigured(): boolean {
  return uploadthingConfigured() || blobConfigured();
}

let utapi: UTApi | null = null;
function ut(): UTApi {
  // Reads UPLOADTHING_TOKEN from the environment by default.
  utapi ??= new UTApi();
  return utapi;
}

/**
 * Public object URL for an UploadThing file key. The app id is read out of the
 * token (base64 JSON: { apiKey, appId, regions }) so serving a photo costs no
 * API round-trip. Returns null if the token is missing or malformed.
 */
function publicUploadThingUrl(key: string): string | null {
  const token = process.env.UPLOADTHING_TOKEN;
  if (!token) return null;
  try {
    const { appId } = JSON.parse(Buffer.from(token, "base64").toString("utf8")) as { appId?: string };
    return appId ? `https://${appId}.ufs.sh/f/${key}` : null;
  } catch {
    return null;
  }
}

/**
 * Which backend a stored photo belongs to. UploadThing file keys are opaque and
 * contain no "/", while Vercel Blob keys are paths ("jobs/<id>/<file>") and blob
 * URLs are absolute — so the presence of a slash separates them. Hosted
 * UploadThing URLs are matched explicitly for rows that only kept a url.
 */
export function isUploadThingRef(urlOrKey: string): boolean {
  if (/(^|\/\/)[^/]*\b(ufs\.sh|utfs\.io)/.test(urlOrKey)) return true;
  return !urlOrKey.includes("/");
}

/** Magic-byte check re-exported from upload-limits (dependency-free) for callers. */

/**
 * Decode HEIC/HEIF to JPEG. The library is pulled in on demand so the decoder is
 * only loaded when someone actually uploads a HEIC. Returns null on failure so
 * the caller can report a clean error instead of throwing.
 */
/**
 * One conversion at a time. The decoder is plain JavaScript and holds a whole
 * photo's pixels in memory, and care's app container has half a CPU and 512 MB:
 * two at once could restart it (owner, 2026-12-20). Phones now shrink photos
 * before sending, so this is the rare photo the browser could not read.
 */
let heicQueue: Promise<unknown> = Promise.resolve();

function heicToJpeg(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer> | null> {
  const run = heicQueue.then(() => convertHeic(bytes));
  heicQueue = run.catch(() => null);
  return run;
}

async function convertHeic(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const { default: convert } = await import("heic-convert");
    const out = await convert({ buffer: Buffer.from(bytes), format: "JPEG", quality: 0.85 });
    const copy = new Uint8Array(new ArrayBuffer(out.byteLength));
    copy.set(new Uint8Array(out));
    return copy;
  } catch {
    return null;
  }
}

/**
 * Transport-level failures worth one retry — a dropped socket or HTTP/2 GOAWAY
 * from the ingest endpoint, as opposed to a rejected token or an invalid file.
 */
function isTransientUploadError(err: { message?: string; code?: string } | null | undefined): boolean {
  const text = `${err?.code ?? ""} ${err?.message ?? ""}`.toLowerCase();
  return /transport|socket|goaway|econnreset|etimedout|fetch failed|network/.test(text);
}

export type UploadedImage = { url: string; key: string; mimeType: string; sizeBytes: number };

/**
 * Validate + upload a single image to Blob under a job. Returns a discriminated
 * result; the caller decides how to surface `error` (e.g. skip this file).
 */
export async function uploadJobImage(jobId: string, file: File): Promise<{ ok: true; image: UploadedImage } | { ok: false; error: string }> {
  if (!file || !file.size) return { ok: false, error: "Empty file." };
  if (!ALLOWED_TYPES.has(file.type)) {
    return { ok: false, error: `Only JPG, PNG, WebP or HEIC images are allowed${file.type ? ` (got ${file.type})` : ""}.` };
  }
  if (file.size > MAX_BYTES) return { ok: false, error: "Each image must be 15 MB or smaller." };

  let bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasValidImageSignature(file.type, bytes)) return { ok: false, error: "That file is not a valid image." };
  // Checked after the file itself, so a file that would be refused anyway is
  // told why, wherever it is sent.
  if (!photoStorageConfigured()) {
    return { ok: false, error: "Photo storage is not configured yet (UPLOADTHING_TOKEN or BLOB_READ_WRITE_TOKEN)." };
  }

  // iPhone photos arrive as HEIC, which no browser can display — convert to JPEG
  // so the job page and the customer portal can actually render them.
  let mimeType = file.type;
  if (isHeicType(mimeType)) {
    const jpeg = await heicToJpeg(bytes);
    if (!jpeg) return { ok: false, error: "That HEIC image could not be converted. Try exporting it as JPEG." };
    bytes = jpeg;
    mimeType = "image/jpeg";
  }

  const ext = mimeType === "image/jpeg" ? "jpg" : mimeType.split("/")[1] || "jpg";
  const key = `jobs/${jobId}/${Date.now()}-${randomUUID()}.${ext}`;

  let utError = "";
  if (uploadthingConfigured()) {
    try {
      // public-read, not private: UploadThing rejects private files on free apps
      // ("Private files are not allowed for free apps"). The object URL is
      // therefore a bearer capability — anyone holding it can read the file — so
      // the app never hands it to a browser; /api/photos/[id] proxies every read
      // and keeps enforcing the staff/portal and CLIENT/INTERNAL checks.
      // Switch this back to "private" if the app moves to a paid tier.
      const named = new File([bytes], `${jobId}-${Date.now()}-${randomUUID()}.${ext}`, { type: mimeType });
      // One retry: the ingest endpoint occasionally drops the connection
      // mid-upload (HTTP/2 GOAWAY / UND_ERR_SOCKET), which otherwise loses the
      // photo for a transient network hiccup. Config and validation errors are
      // not retried — they would just fail identically.
      let res = await ut().uploadFiles(named, { acl: "public-read" });
      if (res.error && isTransientUploadError(res.error)) {
        res = await ut().uploadFiles(named, { acl: "public-read" });
      }
      if (res.error || !res.data) {
        utError = String(res.error?.message ?? "unknown UploadThing error");
      } else {
        return { ok: true, image: { url: res.data.ufsUrl, key: res.data.key, mimeType, sizeBytes: bytes.length } };
      }
    } catch (e) {
      utError = e instanceof Error ? e.message : String(e);
    }

    // UploadThing is configured but did not accept the file — a bad token, a
    // rejected ACL, an outage. If Blob is also configured, store there rather
    // than losing the photo; a misconfigured new backend should not take down
    // photo upload on a shop that already had a working one.
    if (!blobConfigured()) {
      return { ok: false, error: `Upload failed: ${utError.slice(0, 140)}` };
    }
    console.error("[storage] UploadThing rejected the upload, falling back to Vercel Blob:", utError);
  }

  try {
    const res = await put(key, Buffer.from(bytes), {
      access: "private",
      contentType: mimeType,
      token: process.env.BLOB_READ_WRITE_TOKEN,
    });
    return { ok: true, image: { url: res.url, key, mimeType, sizeBytes: bytes.length } };
  } catch (e) {
    return { ok: false, error: `Upload failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 140)}` };
  }
}

export type UploadedFile = { url: string; key: string; mimeType: string; sizeBytes: number; fileName: string };

/**
 * Store a supplier's invoice (PDF or picture) for a bill, privately, on the
 * same backends as job photos and with the same rules: UploadThing first,
 * Vercel Blob when it is not configured or refuses. Read back only through
 * /api/procurement/bill-files/[id].
 */
export async function uploadBillFile(billId: string, file: File): Promise<{ ok: true; file: UploadedFile } | { ok: false; error: string }> {
  return uploadPaper({ folder: "bills", noun: "bill", ownerId: billId }, file);
}

/** A receipt or invoice kept with an expense, on the same rules as a bill's papers. Read back through /api/finance/expense-files/[id]. */
export async function uploadExpenseFile(expenseId: string, file: File): Promise<{ ok: true; file: UploadedFile } | { ok: false; error: string }> {
  return uploadPaper({ folder: "expenses", noun: "expense", ownerId: expenseId }, file);
}

async function uploadPaper(
  where: { folder: string; noun: string; ownerId: string },
  file: File,
): Promise<{ ok: true; file: UploadedFile } | { ok: false; error: string }> {
  const { folder, noun, ownerId: billId } = where;
  if (!file || !file.size) return { ok: false, error: "Empty file." };
  if (!BILL_FILE_TYPES.has(file.type)) return { ok: false, error: `Only a PDF or a JPG, PNG or WebP picture can be kept with ${noun === "expense" ? "an expense" : "a bill"}.` };
  if (file.size > BILL_FILE_MAX_BYTES) return { ok: false, error: "A file must be 10 MB or smaller." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasValidBillFileSignature(file.type, bytes)) return { ok: false, error: "That file is not a valid PDF or picture." };
  if (!photoStorageConfigured()) {
    return { ok: false, error: "File storage is not configured yet (UPLOADTHING_TOKEN or BLOB_READ_WRITE_TOKEN)." };
  }

  const mimeType = file.type;
  const ext = mimeType === "application/pdf" ? "pdf" : mimeType === "image/jpeg" ? "jpg" : mimeType.split("/")[1] || "bin";
  const fileName = (file.name || `${noun}.${ext}`).replace(/[^\w.\- ]+/g, "_").slice(0, 120);
  const key = `${folder}/${billId}/${Date.now()}-${randomUUID()}.${ext}`;

  let utError = "";
  if (uploadthingConfigured()) {
    try {
      // public-read for the same reason as job photos: the URL is never sent to a browser.
      const named = new File([bytes], `${noun}-${billId}-${Date.now()}-${randomUUID()}.${ext}`, { type: mimeType });
      let res = await ut().uploadFiles(named, { acl: "public-read" });
      if (res.error && isTransientUploadError(res.error)) res = await ut().uploadFiles(named, { acl: "public-read" });
      if (res.error || !res.data) {
        utError = String(res.error?.message ?? "unknown UploadThing error");
      } else {
        return { ok: true, file: { url: res.data.ufsUrl, key: res.data.key, mimeType, sizeBytes: bytes.length, fileName } };
      }
    } catch (e) {
      utError = e instanceof Error ? e.message : String(e);
    }
    if (!blobConfigured()) return { ok: false, error: `Upload failed: ${utError.slice(0, 140)}` };
    console.error(`[storage] UploadThing rejected the ${noun} file, falling back to Vercel Blob:`, utError);
  }

  try {
    const res = await put(key, Buffer.from(bytes), { access: "private", contentType: mimeType, token: process.env.BLOB_READ_WRITE_TOKEN });
    return { ok: true, file: { url: res.url, key, mimeType, sizeBytes: bytes.length, fileName } };
  } catch (e) {
    return { ok: false, error: `Upload failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 140)}` };
  }
}

/**
 * Upload an organisation's document logo.
 *
 * Separate from uploadJobImage because the constraints differ and because the
 * thing it replaces was dangerous: logo upload used to write every file to
 * public/eagle-info-logo.png — one shared path, hardcoded to one tenant's name.
 * On the multi-tenant deployment a tenant uploading their logo replaced it for
 * every other tenant, and on a read-only serverless filesystem the write failed
 * outright, so the feature was both broken and cross-tenant.
 *
 * Stored public-read on purpose: a logo is printed on documents the business
 * hands to its own customers, so it is not a secret, and the PDF renderer needs
 * to fetch it without carrying a credential. No HEIC — a logo comes from a
 * design tool, not a phone camera, and skipping the decoder keeps this path
 * small. No SVG either: it is a script-bearing format and this is rendered into
 * documents and served to browsers.
 */
const LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function uploadOrgLogo(
  orgId: string,
  file: File,
): Promise<{ ok: true; image: UploadedImage } | { ok: false; error: string }> {
  if (!file || !file.size) return { ok: false, error: "Select a logo file." };
  if (!LOGO_TYPES.has(file.type)) {
    return { ok: false, error: `Use a PNG, JPEG or WebP image${file.type ? ` (got ${file.type})` : ""}.` };
  }
  if (file.size > LOGO_MAX_BYTES) return { ok: false, error: "The logo must be 2 MB or smaller." };

  const bytes = new Uint8Array(await file.arrayBuffer());
  // Magic bytes, not the declared type: a renamed file would otherwise pass.
  if (!hasValidImageSignature(file.type, bytes)) return { ok: false, error: "That file is not a valid image." };
  if (!photoStorageConfigured()) {
    return { ok: false, error: "File storage is not configured yet (UPLOADTHING_TOKEN or BLOB_READ_WRITE_TOKEN)." };
  }

  const ext = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1] || "png";
  const key = `org-logos/${orgId}/${Date.now()}-${randomUUID()}.${ext}`;

  if (uploadthingConfigured()) {
    try {
      const named = new File([bytes], `${orgId}-${Date.now()}.${ext}`, { type: file.type });
      let res = await ut().uploadFiles(named, { acl: "public-read" });
      if (res.error && isTransientUploadError(res.error)) {
        res = await ut().uploadFiles(named, { acl: "public-read" });
      }
      if (!res.error && res.data) {
        return { ok: true, image: { url: res.data.ufsUrl, key: res.data.key, mimeType: file.type, sizeBytes: bytes.length } };
      }
      if (!blobConfigured()) {
        return { ok: false, error: `Upload failed: ${String(res.error?.message ?? "unknown error").slice(0, 140)}` };
      }
    } catch (e) {
      if (!blobConfigured()) {
        return { ok: false, error: `Upload failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 140)}` };
      }
    }
  }

  try {
    // Public here too, unlike job photos: the renderer fetches this by URL.
    const res = await put(key, Buffer.from(bytes), {
      access: "public",
      contentType: file.type,
      token: process.env.BLOB_READ_WRITE_TOKEN,
    });
    return { ok: true, image: { url: res.url, key, mimeType: file.type, sizeBytes: bytes.length } };
  } catch (e) {
    return { ok: false, error: `Upload failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 140)}` };
  }
}

/** Best-effort deletion (by URL or key) from whichever backend holds it; never throws. */
export async function deleteBlobObject(urlOrKey: string | null | undefined): Promise<void> {
  if (!urlOrKey) return;
  if (isUploadThingRef(urlOrKey)) {
    if (!uploadthingConfigured()) return;
    await ut().deleteFiles(urlOrKey).catch(() => {});
    return;
  }
  if (!blobConfigured()) return;
  await del(urlOrKey, { token: process.env.BLOB_READ_WRITE_TOKEN }).catch(() => {});
}

export type StoredFile = {
  /** What deletes it: an UploadThing key, or a Vercel Blob address. */
  ref: string;
  /** The same for a file and for any record that points at it, however it does. */
  id: string;
  store: "UploadThing" | "Vercel Blob";
  size: number;
  uploadedAt: Date;
  /** Named the way this app names its uploads. */
  ours: boolean;
};

const OUR_UPLOAD_NAME = /^[a-z0-9_-]+-\d{13}(-[0-9a-f-]{36})?\.(jpg|png|webp)$/i;

/** One identity for a stored file, from the key or address a record keeps. */
export function storedFileId(ref: string): string {
  if (isUploadThingRef(ref)) return `ut:${uploadThingKey(ref)}`;
  return `blob:${ref.startsWith("http") ? decodeURIComponent(new URL(ref).pathname.slice(1)) : ref}`;
}

/** Every file in the connected stores. Throws if a store does not answer in time: half a list would mislead. */
export function listStoredFiles(): Promise<StoredFile[]> {
  return withinDeadline(listAll);
}

async function listAll(signal: AbortSignal): Promise<StoredFile[]> {
  const files: StoredFile[] = [];
  if (uploadthingConfigured()) {
    const limit = 500;
    for (let offset = 0, more = true; more; offset += limit) {
      signal.throwIfAborted();
      const page = await ut().listFiles({ limit, offset });
      for (const f of page.files) {
        if (f.status !== "Uploaded") continue;
        files.push({ ref: f.key, id: `ut:${f.key}`, store: "UploadThing", size: f.size, uploadedAt: new Date(f.uploadedAt), ours: OUR_UPLOAD_NAME.test(f.name) });
      }
      more = page.hasMore && page.files.length > 0;
    }
  }
  if (blobConfigured()) {
    let cursor: string | undefined;
    do {
      const page = await list({ cursor, token: process.env.BLOB_READ_WRITE_TOKEN, abortSignal: signal });
      for (const b of page.blobs) {
        files.push({ ref: b.url, id: `blob:${b.pathname}`, store: "Vercel Blob", size: b.size, uploadedAt: new Date(b.uploadedAt), ours: /^(jobs|org-logos)\/[^/]+\/[^/]+$/.test(b.pathname) });
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }
  return files;
}

/** The UploadThing key of a stored reference, which may be the key or the file's address. */
function uploadThingKey(ref: string): string {
  if (!ref.startsWith("http")) return ref;
  return decodeURIComponent(new URL(ref).pathname.split("/f/")[1] ?? "");
}

const isBlobRef = (ref: string) =>
  ref.startsWith("http") ? /^https:\/\/[^/]+\.blob\.vercel-storage\.com\//.test(ref) : /^(jobs|org-logos)\//.test(ref);

/** Photos from before file storage, kept on this server's disk. */
const DISK_PREFIX = "/api/uploads/";

async function deleteDiskFile(ref: string): Promise<boolean> {
  const root = path.resolve(getUploadsRoot());
  const file = path.resolve(root, ref.slice(DISK_PREFIX.length));
  if (!file.startsWith(root + path.sep)) return false;
  await rm(file, { force: true });
  return true;
}

/** With the minute a purge allows its records, inside the proxy's 120 seconds. */
const STORAGE_DEADLINE_MS = 45_000;

/**
 * Delete many files for good, and say so if it did not work, unlike
 * {@link deleteBlobObject}. Throws when a store refuses or takes too long, so
 * the caller can stop and be run again; a file already gone is not an error.
 * `left` is the references it could not act on (their store is not connected,
 * or they are not in one) and those the store did not confirm.
 */
export function deleteStoredFiles(refs: string[]): Promise<{ deleted: number; left: string[] }> {
  return withinDeadline((signal) => deleteAll(refs, signal));
}

async function withinDeadline<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("File storage took too long to answer."));
    }, STORAGE_DEADLINE_MS);
  });
  try {
    return await Promise.race([work(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function deleteAll(refs: string[], signal: AbortSignal): Promise<{ deleted: number; left: string[] }> {
  const left: string[] = [];
  const keys = new Set<string>();
  const blobs: string[] = [];
  let deleted = 0;
  for (const ref of new Set(refs)) {
    if (ref.startsWith(DISK_PREFIX)) {
      if (await deleteDiskFile(ref)) deleted += 1;
      else left.push(ref);
    } else if (isUploadThingRef(ref)) {
      const key = uploadThingKey(ref);
      if (key && uploadthingConfigured()) keys.add(key);
      else left.push(ref);
    } else if (isBlobRef(ref) && blobConfigured()) blobs.push(ref);
    else left.push(ref);
  }
  const BATCH = 100;
  const keyList = [...keys];
  for (let i = 0; i < keyList.length; i += BATCH) {
    signal.throwIfAborted();
    const batch = keyList.slice(i, i + BATCH);
    const { success, deletedCount } = await ut().deleteFiles(batch);
    if (!success) throw new Error("UploadThing refused to delete the files.");
    deleted += deletedCount;
    // It says how many, not which: name the batch, so none is lost sight of.
    if (deletedCount < batch.length) left.push(...batch);
  }
  for (let i = 0; i < blobs.length; i += BATCH) {
    const batch = blobs.slice(i, i + BATCH);
    await del(batch, { token: process.env.BLOB_READ_WRITE_TOKEN, abortSignal: signal });
    deleted += batch.length;
  }
  return { deleted, left };
}

/**
 * Read a private blob server-side (authenticated with the RW token). Returns a
 * stream + content type for the caller's own authorised route to relay, or null
 * if unavailable. The blob is never exposed to the browser directly.
 */
export async function streamPrivateBlob(
  urlOrKey: string,
): Promise<{ stream: ReadableStream<Uint8Array>; contentType: string } | null> {
  if (isUploadThingRef(urlOrKey)) {
    if (!uploadthingConfigured()) return null;
    // Files are public-read (see uploadJobImage), so the object is fetched
    // directly by URL — no API round-trip. If the app is later moved to a paid
    // tier and uploads switch to private, that direct read 403s and the signed
    // URL below takes over, so both tiers keep working.
    const direct = urlOrKey.startsWith("http") ? urlOrKey : publicUploadThingUrl(urlOrKey);
    if (direct) {
      const res = await fetch(direct).catch(() => null);
      if (res?.ok && res.body) {
        return { stream: res.body, contentType: res.headers.get("content-type") || "application/octet-stream" };
      }
    }
    try {
      // No expiresIn: that option requires an override enabled on the
      // UploadThing dashboard, so the app default is used instead. The signed
      // URL is fetched server-side and relayed; the browser never receives it.
      const { ufsUrl } = await ut().generateSignedURL(urlOrKey);
      const res = await fetch(ufsUrl);
      if (!res.ok || !res.body) return null;
      return { stream: res.body, contentType: res.headers.get("content-type") || "application/octet-stream" };
    } catch {
      return null;
    }
  }
  if (!blobConfigured()) return null;
  try {
    const res = await get(urlOrKey, { access: "private", token: process.env.BLOB_READ_WRITE_TOKEN });
    if (!res || res.statusCode !== 200 || !res.stream) return null;
    return { stream: res.stream, contentType: res.blob.contentType || "application/octet-stream" };
  } catch {
    return null;
  }
}
