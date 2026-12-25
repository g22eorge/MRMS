import { normalizeHost } from "@/lib/org";

/**
 * Where the commercial product (Duukar) is served.
 *
 * Care is Eagle Info's own shop and stays on care.eagleinfosolutions.com. The
 * commercial product can live on any domain: set COMMERCIAL_APP_URL to its
 * origin. COMMERCIAL_APP_ALIASES lists further origins that are still the
 * commercial product (comma-separated), so an old domain keeps working while
 * people move to the new one.
 *
 * The original app.eagleinfosolutions.com is always recognised, so moving
 * never breaks links that already point there.
 *
 * A commercial domain must not start with "care.": that prefix is how a host is
 * recognised as the single-tenant shop (lib/org.ts, isCareDomain).
 */
export const DEFAULT_COMMERCIAL_ORIGIN = "https://app.eagleinfosolutions.com";

function toOrigin(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (normalizeHost(url.host).startsWith("care.")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

type Env = Record<string, string | undefined>;

/** The commercial product's public origin, e.g. "https://app.eagleinfosolutions.com". */
export function commercialOrigin(env: Env = process.env): string {
  return toOrigin(env.COMMERCIAL_APP_URL) ?? DEFAULT_COMMERCIAL_ORIGIN;
}

/** Every origin that serves the commercial product, the primary one first. */
export function commercialOrigins(env: Env = process.env): string[] {
  const aliases = (env.COMMERCIAL_APP_ALIASES ?? "").split(",").map(toOrigin);
  return Array.from(
    new Set([commercialOrigin(env), ...aliases, DEFAULT_COMMERCIAL_ORIGIN].filter((o): o is string => Boolean(o))),
  );
}

/** The primary commercial host without the scheme, e.g. for link text. */
export function commercialHost(env: Env = process.env): string {
  return new URL(commercialOrigin(env)).host;
}

/** True when a request host is one of the commercial product's hosts. */
export function isCommercialHost(host: string | null | undefined, env: Env = process.env): boolean {
  const normalized = normalizeHost(host);
  if (!normalized) return false;
  return commercialOrigins(env).some((origin) => normalizeHost(new URL(origin).host) === normalized);
}

/**
 * Where a www. address of the primary commercial host should go instead, or
 * null. The same pages at two addresses are two sites to a search engine.
 * Calls to the API and Android's link check are answered where they were made.
 */
export function withoutWww(
  request: { host: string | null | undefined; method: string; path: string },
  env: Env = process.env,
): string | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (/^\/(api|\.well-known)(\/|$)/.test(request.path)) return null;
  const origin = commercialOrigin(env);
  return normalizeHost(request.host) === `www.${normalizeHost(new URL(origin).host)}` ? origin : null;
}
