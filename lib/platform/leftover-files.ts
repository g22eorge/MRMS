import { deleteStoredFiles, listStoredFiles, storedFileId, type StoredFile } from "@/lib/blob-storage";
import { prisma } from "@/lib/prisma";

/** A file this new may belong to an upload whose record is still being written. */
const TOO_NEW_MS = 7 * 86_400_000;
/** As many as one press deletes, so it finishes while the page waits. */
export const LEFTOVER_BATCH = 500;

/**
 * Whether this is the live site. Any other copy of the app may hold an old copy
 * of the records, in which newer photos would all look unused.
 */
export function onLiveSite(env: Record<string, string | undefined> = process.env): boolean {
  if (env.NODE_ENV !== "production") return false;
  const address = env.NEXT_PUBLIC_APP_URL || env.BETTER_AUTH_URL || "";
  return /^https:\/\/([a-z0-9-]+\.)*(eagleinfosolutions|duukar)\.com(\/|$)/i.test(address);
}

export type Leftovers = {
  files: StoredFile[];
  bytes: number;
  /** Files a photo or logo still uses. */
  inUse: number;
  /** Unused, but left alone: uploaded in the last week, or not named by this app. */
  skipped: number;
  /** Stores that do not fit the records here, so none of their files is offered. */
  notOurs: StoredFile["store"][];
};

/** Every file that a photo or a logo points at, by any of its columns. */
async function usedFiles(): Promise<{ ids: Set<string>; newest: number }> {
  const which = { select: { storageKey: true, url: true, uploadedAt: true } } as const;
  const [jobPhotos, requestPhotos, logos] = await Promise.all([
    prisma.photo.findMany(which),
    prisma.repairRequestPhoto.findMany(which),
    prisma.documentBrandingSettings.findMany({ select: { companyLogoKey: true, companyLogoUrl: true } }),
  ]);
  const photos = [...jobPhotos, ...requestPhotos];
  const refs = [...photos.flatMap((p) => [p.storageKey, p.url]), ...logos.flatMap((l) => [l.companyLogoKey, l.companyLogoUrl])];
  return {
    ids: new Set(refs.filter((ref): ref is string => Boolean(ref)).map(storedFileId)),
    newest: Math.max(0, ...photos.map((p) => p.uploadedAt.getTime())),
  };
}

/**
 * Files in storage that no photo or logo points at: left by jobs and businesses
 * deleted before deletion took their files too.
 *
 * A store is skipped whole when none of its files match a record, or when it
 * holds an unused file newer than the newest photo on record. That is what a
 * wrong or old database looks like (a restored backup), where live photos would
 * appear to be unused.
 */
export async function findLeftoverFiles(now = new Date()): Promise<Leftovers> {
  if (!onLiveSite()) throw new Error("Leftover files are only looked for on the live site.");
  // Storage first: a photo added in between then has its record by the time records are read.
  const stored = await listStoredFiles();
  const { ids: used, newest } = await usedFiles();
  const offered = (f: StoredFile) => !used.has(f.id) && f.ours && now.getTime() - f.uploadedAt.getTime() > TOO_NEW_MS;
  const matched = new Set(stored.filter((f) => used.has(f.id)).map((f) => f.store));
  for (const f of stored) if (offered(f) && f.uploadedAt.getTime() > newest) matched.delete(f.store);
  const unused = stored.filter((f) => !used.has(f.id) && matched.has(f.store));
  const files = unused
    .filter(offered)
    .sort((a, b) => a.uploadedAt.getTime() - b.uploadedAt.getTime());
  return {
    files,
    bytes: files.reduce((sum, f) => sum + f.size, 0),
    inUse: stored.length - stored.filter((f) => !used.has(f.id)).length,
    skipped: unused.length - files.length,
    notOurs: [...new Set(stored.map((f) => f.store))].filter((store) => !matched.has(store)),
  };
}

/**
 * Delete the oldest {@link LEFTOVER_BATCH} leftover files. Works the list out
 * again first, and refuses if it is not the size the person agreed to.
 * `record` is given the files before any is touched, and must say it wrote them
 * down: a deletion that stops half way is then still accounted for.
 */
export async function deleteLeftoverFiles(agreed: number, record: (refs: string[]) => Promise<boolean>): Promise<{ deleted: number; left: string[]; unconfirmed: number }> {
  const { files } = await findLeftoverFiles();
  if (files.length !== agreed) throw new Error("The list has changed. Look again before deleting.");
  const refs = files.slice(0, LEFTOVER_BATCH).map((f) => f.ref);
  if (!(await record(refs))) throw new Error("The deletion could not be recorded, so nothing was deleted.");
  const { deleted, left } = await deleteStoredFiles(refs);
  return { deleted, left, unconfirmed: refs.length - deleted };
}
