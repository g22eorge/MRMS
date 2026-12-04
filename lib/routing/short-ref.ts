/**
 * The readable part of a record address. Pure rules; the lookups that use
 * them are in record-ref.ts.
 */

/** What may appear in an address without escaping. */
export const SAFE = /^[A-Za-z0-9._-]+$/;
/** A database id as this app generates them. */
export const DATABASE_ID = /^c[a-z0-9]{20,}$/;
export const SHORT_LENGTH = 8;

/** EAGLE-INFO-TECH/JOB/2026/12/0001 -> JOB-2026-12-0001. Null if it cannot go in an address. */
export function shortNumber(number: string, orgSlug: string | null): string | null {
  let value = number.trim();
  const prefix = orgSlug ? `${orgSlug.toUpperCase()}/` : null;
  if (prefix && value.toUpperCase().startsWith(prefix)) value = value.slice(prefix.length);
  value = value.replace(/\//g, "-");
  return SAFE.test(value) ? value : null;
}

/** The last characters of an id; the whole id when it is too short to cut. */
export function shortId(id: string): string {
  return id.length > SHORT_LENGTH + 4 ? id.slice(-SHORT_LENGTH) : id;
}
