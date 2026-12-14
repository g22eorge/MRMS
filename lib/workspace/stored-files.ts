import type { Prisma } from "@prisma/client";

import type { TxClient } from "@/lib/prisma";

type Reader = Pick<TxClient, "photo" | "repairRequestPhoto" | "documentBrandingSettings">;
const present = (ref: string | null): ref is string => Boolean(ref);

/** Where each of these photos is stored. */
export async function photoFiles(db: Reader, where: Prisma.PhotoWhereInput): Promise<string[]> {
  const photos = await db.photo.findMany({ where, select: { storageKey: true, url: true } });
  return photos.map((p) => p.storageKey || p.url).filter(present);
}

/** Where each of the organisation's photos, repair requests' included, and its logo is stored. */
export async function organisationFiles(db: Reader, orgId: string): Promise<string[]> {
  const logos = await db.documentBrandingSettings.findMany({ where: { orgId }, select: { companyLogoKey: true } });
  const requests = await db.repairRequestPhoto.findMany({ where: { orgId }, select: { storageKey: true, url: true } });
  return [...(await photoFiles(db, { OR: [{ orgId }, { job: { orgId } }] })), ...requests.map((p) => p.storageKey || p.url), ...logos.map((l) => l.companyLogoKey)].filter(present);
}

/** These files, less any that a remaining photo or logo still uses. */
export async function unusedFiles(db: Reader, refs: string[]): Promise<string[]> {
  if (refs.length === 0) return [];
  const using = { where: { OR: [{ storageKey: { in: refs } }, { url: { in: refs } }] }, select: { storageKey: true, url: true } };
  const photos = [...(await db.photo.findMany(using)), ...(await db.repairRequestPhoto.findMany(using))];
  const logos = await db.documentBrandingSettings.findMany({ where: { companyLogoKey: { in: refs } }, select: { companyLogoKey: true } });
  const used = new Set([...photos.flatMap((p) => [p.storageKey, p.url]), ...logos.map((l) => l.companyLogoKey)]);
  return refs.filter((ref) => !used.has(ref));
}
