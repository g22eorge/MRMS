/**
 * Where the public /company and /address links go. The answer is the
 * organisation's own Branding settings (website, address lines); the
 * environment values are a fallback for a deployment that has not filled
 * Branding in. Pure: the pages load the branding row and ask here.
 */
export type PublicSiteBranding = {
  companyWebsite?: string | null;
  companyAddressLine1?: string | null;
  companyAddressLine2?: string | null;
} | null;

function webAddress(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (!url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function companySiteTarget(branding: PublicSiteBranding, envSiteUrl?: string | null): string {
  return webAddress(branding?.companyWebsite) ?? webAddress(envSiteUrl) ?? "/";
}

export function companyAddressTarget(branding: PublicSiteBranding, envAddress?: string | null): string {
  const lines = [branding?.companyAddressLine1, branding?.companyAddressLine2].map((line) => (line ?? "").trim()).filter(Boolean);
  const address = lines.length > 0 ? lines.join(", ") : (envAddress ?? "").trim();
  if (!address) return "/";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}
